import asyncio
import base64
import hashlib
import io
import json
import re
import secrets
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Annotated, Literal
from urllib.parse import urlencode, urlsplit
from uuid import uuid4

import httpx
import jwt
import qrcode
from asyncpg import Connection
from azure.core.exceptions import AzureError
from azure.identity.aio import ManagedIdentityCredential
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi import APIRouter, Depends, Query, Request
from qrcode.image.pure import PyPNGImage
from starlette.responses import RedirectResponse, Response
from webauthn import (
    base64url_to_bytes,
    generate_authentication_options,
    generate_registration_options,
    options_to_json,
    verify_authentication_response,
    verify_registration_response,
)
from webauthn.helpers import bytes_to_base64url, parse_registration_credential_json
from webauthn.helpers.exceptions import WebAuthnException
from webauthn.helpers.structs import (
    AttestationConveyancePreference,
    AuthenticatorSelectionCriteria,
    ResidentKeyRequirement,
    UserVerificationRequirement,
)

from ... import PRODUCT_NAME
from ...platform.config import GUID, settings
from ...platform.db import get_pool, transaction
from ...platform.errors import HttpError, error_response, json_response
from ...platform.schemas import Success
from ..notifications.repository import unregister_device
from .schemas import (
    DemoLogin,
    DemoUsers,
    DemoUserSelection,
    EnrollmentCode,
    EnrollmentConfirm,
    EnrollmentOptions,
    EnrollmentRegistered,
    EnrollmentStart,
    EnrollmentStatus,
    PasskeyOptions,
    PasskeyResponse,
    SessionStart,
    SessionState,
)

router = APIRouter(tags=["identity"])
SESSION_COOKIE = "pocket_session"
ENROLLMENT_COOKIE = "pocket_pc"
OIDC_COOKIE = "pocket_oidc"
SESSION_MINUTES = 8 * 60
ENROLLMENT_MINUTES = 15
DEMO_USER_IDS = ["admin", "aoi", "ren"]
USER_COLUMNS = "u.id, u.name, u.role"
TOKEN_PATTERN = re.compile(r"[A-Za-z0-9_-]{43}")
IdentityType = Literal["session", "enrollment"]


@dataclass(frozen=True)
class ActiveIdentity:
    user: dict[str, str]
    token_hash: str
    kind: IdentityType


@dataclass(frozen=True)
class VerifiedPasskey:
    credential_id: str
    counter: int
    new_counter: int


def _token() -> str:
    return secrets.token_urlsafe(32)


def _digest(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def _cookie_options() -> dict:
    return {"httponly": True, "samesite": "lax", "secure": settings.cookie_secure, "path": "/"}


def _set_cookie(response: Response, name: str, value: str, minutes: int) -> None:
    response.set_cookie(name, value, max_age=minutes * 60, **_cookie_options())


def _clear_cookie(response: Response, name: str) -> None:
    response.delete_cookie(name, **_cookie_options())


def _cookie(request: Request, name: str) -> str | None:
    value = request.cookies.get(name)
    return value if value and TOKEN_PATTERN.fullmatch(value) else None


def _session_token(request: Request) -> str | None:
    authorization = request.headers.get("authorization")
    if authorization is None:
        return _cookie(request, SESSION_COOKIE)
    match = re.fullmatch(r"Bearer ([A-Za-z0-9_-]{43})", authorization, re.IGNORECASE)
    return match[1] if match else None


def _required_string(value: object) -> str:
    if not isinstance(value, str) or not value or len(value) > 256:
        raise HttpError(400, "入力値が正しくありません。")
    return value


async def _active_identity(request: Request, kind: IdentityType) -> ActiveIdentity | None:
    value = _session_token(request) if kind == "session" else _cookie(request, ENROLLMENT_COOKIE)
    if not value:
        return None
    token_hash = _digest(value)
    table = "pocket_sessions" if kind == "session" else "pocket_pc_tickets"
    user = await get_pool().fetchrow(
        f"""
        select {USER_COLUMNS} from {table} s join users u on u.id = s.user_id
        where s.token_hash = $1 and s.expires_at > now() and u.directory_active and not u.suspended
        and u.scim_deleted_at is null
    """,
        token_hash,
    )
    return ActiveIdentity(dict(user), token_hash, kind) if user else None


async def _pc_identity(request: Request) -> ActiveIdentity:
    enrollment = await _active_identity(request, "enrollment")
    if enrollment:
        return enrollment
    if settings.demo_mode:
        session = await _active_identity(request, "session")
        if session:
            return session
    raise HttpError(403, "PCで本人確認を完了してください。")


async def _issue_enrollment_ticket(conn: Connection, user_id: str) -> str:
    raw = _token()
    await conn.execute(
        """
        insert into pocket_pc_tickets (token_hash, user_id, expires_at)
        values ($1, $2, now() + make_interval(mins => $3))
    """,
        _digest(raw),
        user_id,
        ENROLLMENT_MINUTES,
    )
    return raw


async def _start_session(
    body: dict,
    user_id: str,
    *,
    verified_key: VerifiedPasskey | None = None,
    unavailable: str = "このアカウントは利用できません。",
) -> Response:
    raw = _token()
    async with transaction() as conn:
        # Lock the account for the same suspension ordering as SCIM.
        user = await conn.fetchrow(
            """
            select id, name, role from users where id = $1 and directory_active and not suspended
            and scim_deleted_at is null for update
        """,
            user_id,
        )
        if not user:
            raise HttpError(403, unavailable)
        if verified_key is not None:
            # SCIM may have deactivated and re-provisioned this user during
            # signature verification. Recheck the key under the same user lock.
            updated = await conn.fetchval(
                """
                update pocket_passkeys set counter = $4
                where id = $1 and user_id = $2 and counter = $3 and revoked_at is null
                returning true
                """,
                verified_key.credential_id,
                user_id,
                verified_key.counter,
                verified_key.new_counter,
            )
            if not updated:
                raise HttpError(401, f"有効な{PRODUCT_NAME}のパスキーが見つかりません。")
        await conn.execute(
            """
            insert into pocket_sessions (token_hash, user_id, expires_at)
            values ($1, $2, now() + make_interval(mins => $3))
        """,
            _digest(raw),
            user_id,
            SESSION_MINUTES,
        )
    if body.get("client") == "app":
        return json_response(
            SessionStart.model_validate({"user": dict(user), "token": raw}).model_dump(exclude_none=True)
        )
    response = json_response(SessionStart.model_validate({"user": dict(user)}).model_dump(exclude_none=True))
    _set_cookie(response, SESSION_COOKIE, raw, SESSION_MINUTES)
    return response


async def require_auth(request: Request) -> dict[str, str]:
    session = await _active_identity(request, "session")
    if not session:
        raise HttpError(401, f"{PRODUCT_NAME}にログインしてください。")
    return session.user


ActorSession = Annotated[dict[str, str], Depends(require_auth)]


async def require_app_session(request: Request) -> ActiveIdentity:
    """Device registration accepts only a mobile bearer token, never a PC or setup cookie."""
    session = await _active_identity(request, "session") if "authorization" in request.headers else None
    if not session:
        raise HttpError(401, f"{PRODUCT_NAME}アプリにログインしてください。")
    return session


@router.get("/session", response_model=SessionState)
async def session(request: Request):
    session, enrollment = await asyncio.gather(
        _active_identity(request, "session"),
        _active_identity(request, "enrollment"),
    )
    return {
        "user": session.user if session else None,
        "demoMode": settings.demo_mode,
        "entraEnabled": settings.entra_enabled,
        "enrollmentUser": enrollment.user if enrollment else None,
    }


@router.get("/demo/users", response_model=DemoUsers)
async def demo_users():
    if not settings.demo_mode:
        raise HttpError(404, "デモは無効です。")
    users = await get_pool().fetch(
        f"""
        select {USER_COLUMNS} from users u where u.id = any($1::text[]) and u.directory_active
        and not u.suspended and u.scim_deleted_at is null order by u.id
    """,
        DEMO_USER_IDS,
    )
    return {"users": [dict(user) for user in users]}


@router.post("/demo/login", response_model=SessionStart)
async def demo_login(payload: DemoLogin):
    if not settings.demo_mode:
        raise HttpError(404, "デモは無効です。")
    body = payload.model_dump(by_alias=True, exclude_unset=True)
    user_id = _required_string(body.get("userId"))
    if user_id not in DEMO_USER_IDS:
        raise HttpError(404, "デモ利用者が見つかりません。")
    return await _start_session(body, user_id, unavailable="このデモ利用者は停止されています。")


@router.post("/demo/enrollment", response_model=Success)
async def demo_enrollment(payload: DemoUserSelection):
    if not settings.demo_mode:
        raise HttpError(404, "デモは無効です。")
    if payload.user_id not in DEMO_USER_IDS:
        raise HttpError(404, "デモ利用者が見つかりません。")
    async with transaction() as conn:
        user_id = await conn.fetchval(
            """
            select id from users where id = $1 and directory_active and not suspended
            and scim_deleted_at is null for share
        """,
            payload.user_id,
        )
        if not user_id:
            raise HttpError(403, "このデモ利用者は停止されています。")
        raw = await _issue_enrollment_ticket(conn, user_id)
    response = json_response({"ok": True})
    _set_cookie(response, ENROLLMENT_COOKIE, raw, ENROLLMENT_MINUTES)
    return response


@router.post("/logout", response_model=Success)
async def logout(request: Request):
    token = _session_token(request)
    registration = _cookie(request, ENROLLMENT_COOKIE) if "authorization" not in request.headers else None
    if token:
        token_hash = _digest(token)
        async with transaction() as conn:
            await conn.execute("delete from pocket_sessions where token_hash = $1", token_hash)
            await unregister_device(conn, token_hash)
    if registration:
        await get_pool().execute("delete from pocket_pc_tickets where token_hash = $1", _digest(registration))
    response = json_response({"ok": True})
    _clear_cookie(response, SESSION_COOKIE)
    _clear_cookie(response, ENROLLMENT_COOKIE)
    return response


def _authority() -> str:
    if not settings.entra_enabled:
        raise HttpError(503, "Entra ID連携は未設定です。")
    return f"https://login.microsoftonline.com/{settings.entra_tenant_id}"


def _callback_url() -> str:
    return settings.public_origin + "/api/entra/callback"


def _identity_endpoint(endpoint: str) -> str:
    parsed = urlsplit(endpoint)
    if (parsed.scheme, parsed.netloc) != ("https", "login.microsoftonline.com") or parsed.fragment:
        raise ValueError("Unexpected identity provider endpoint")
    return endpoint


async def _identity_json(client: httpx.AsyncClient, url: str, data: dict | None = None) -> dict:
    endpoint = _identity_endpoint(url)
    response = await client.get(endpoint) if data is None else await client.post(endpoint, data=data)
    response.raise_for_status()
    payload = response.json()
    if not isinstance(payload, dict):
        raise TypeError("Expected an identity provider JSON object")
    return payload


async def _discover(client: httpx.AsyncClient, authority: str) -> dict:
    metadata = await _identity_json(client, authority + "/v2.0/.well-known/openid-configuration")
    if metadata.get("issuer") != authority + "/v2.0":
        raise ValueError("Unexpected identity issuer")
    return metadata


def _read_id_token(value: str, keys: list[dict], issuer: str, nonce: str) -> dict:
    header = jwt.get_unverified_header(value)
    key_id = header.get("kid")
    if header.get("alg") != "RS256" or not isinstance(key_id, str) or not key_id:
        raise ValueError("Unexpected identity token header")

    tenant_id = settings.entra_tenant_id or ""

    def matches_key(key: dict) -> bool:
        scope = key.get("issuer", issuer)
        return (
            key.get("kid") == key_id
            and key.get("kty") == "RSA"
            and key.get("use", "sig") == "sig"
            and key.get("alg", "RS256") == "RS256"
            and isinstance(scope, str)
            and scope.replace("{tenantid}", tenant_id) == issuer
        )

    signer = next((key for key in keys if isinstance(key, dict) and matches_key(key)), None)
    if signer is None:
        raise ValueError("Unknown identity token signing key")
    claims = jwt.decode(
        value,
        jwt.PyJWK.from_dict(signer, algorithm="RS256").key,
        algorithms=["RS256"],
        audience=settings.entra_client_id,
        issuer=issuer,
        leeway=30,
        options={"require": ["iss", "aud", "exp", "iat", "sub", "nonce"], "strict_aud": True},
    )
    received_nonce = claims.get("nonce")
    if (
        not isinstance(received_nonce, str)
        or not received_nonce.isascii()
        or not secrets.compare_digest(received_nonce, nonce)
    ):
        raise ValueError("Unexpected identity token nonce")
    return claims


@router.get("/entra/start")
async def entra_start():
    authority = _authority()
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            metadata = await _discover(client, authority)
        endpoint = _identity_endpoint(metadata["authorization_endpoint"])
    except (httpx.HTTPError, ValueError, KeyError, TypeError) as error:
        raise HttpError(503, "Entra IDに接続できませんでした。時間をおいてお試しください。") from error

    verifier, state, nonce, browser_token = (_token() for _ in range(4))
    await get_pool().execute(
        """
        insert into pocket_oidc_requests (token_hash, verifier, state, nonce, expires_at)
        values ($1, $2, $3, $4, now() + interval '10 minutes')
    """,
        _digest(browser_token),
        verifier,
        state,
        nonce,
    )
    challenge = bytes_to_base64url(hashlib.sha256(verifier.encode()).digest())
    query = urlencode(
        {
            "client_id": settings.entra_client_id,
            "redirect_uri": _callback_url(),
            "response_type": "code",
            "response_mode": "query",
            "scope": "openid profile",
            "code_challenge_method": "S256",
            "code_challenge": challenge,
            "state": state,
            "nonce": nonce,
        }
    )
    response = RedirectResponse(f"{endpoint}?{query}", status_code=302)
    _set_cookie(response, OIDC_COOKIE, browser_token, 10)
    return response


def _certificate_assertion(endpoint: str, pem_file: Path) -> str:
    pem = pem_file.read_bytes()
    certificate = x509.load_pem_x509_certificate(pem)
    key = serialization.load_pem_private_key(pem, password=None)
    if not isinstance(key, rsa.RSAPrivateKey) or key.public_key() != certificate.public_key():
        raise ValueError("Invalid Entra signing key")
    now = int(time.time())
    return jwt.encode(
        {
            "aud": endpoint,
            "iss": settings.entra_client_id,
            "sub": settings.entra_client_id,
            "jti": str(uuid4()),
            "nbf": now - 30,
            "iat": now,
            "exp": now + 300,
        },
        key,
        algorithm="PS256",
        headers={"x5t#S256": bytes_to_base64url(certificate.fingerprint(hashes.SHA256()))},
    )


async def _managed_identity_assertion(identity_id: str) -> str:
    try:
        async with asyncio.timeout(10), ManagedIdentityCredential(client_id=identity_id) as credential:
            token = await credential.get_token("api://AzureADTokenExchange/.default")
            if not token.token:
                raise ValueError("Missing managed identity assertion")
            return token.token
    except (AzureError, OSError, ValueError):
        raise HttpError(503, "Entra IDに接続できませんでした。時間をおいてお試しください。") from None


async def _client_proof(endpoint: str) -> dict[str, str]:
    """Only OIDC needs this credential. Passkey sign-in stays independent."""
    if settings.entra_managed_identity_client_id:
        assertion = await _managed_identity_assertion(settings.entra_managed_identity_client_id)
    elif settings.entra_client_pem_file:
        assertion = await asyncio.to_thread(_certificate_assertion, endpoint, settings.entra_client_pem_file)
    elif settings.entra_client_secret:
        return {"client_secret": settings.entra_client_secret.get_secret_value()}
    else:
        raise ValueError("Missing Entra client credential")
    return {
        "client_assertion_type": "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
        "client_assertion": assertion,
    }


async def _finish_entra(request: Request, authority: str) -> Response:
    browser_token = _cookie(request, OIDC_COOKIE)
    if not browser_token:
        raise HttpError(400, "Entra IDの登録操作をやり直してください。")
    attempt = await get_pool().fetchrow(
        """
        delete from pocket_oidc_requests where token_hash = $1 and expires_at > now()
        returning verifier, state, nonce
    """,
        _digest(browser_token),
    )
    if not attempt:
        raise HttpError(400, "Entra IDの登録操作の有効期限が切れました。")

    states = request.query_params.getlist("state")
    codes = request.query_params.getlist("code")
    error_message = "Entra IDでの本人確認が完了しませんでした。登録をやり直してください。"
    if (
        len(states) != 1
        or not TOKEN_PATTERN.fullmatch(states[0])
        or not secrets.compare_digest(states[0], attempt["state"])
        or len(codes) != 1
        or not codes[0]
    ):
        raise HttpError(400, error_message)
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            metadata = await _discover(client, authority)
            proof = await _client_proof(metadata["token_endpoint"])
            tokens = await _identity_json(
                client,
                metadata["token_endpoint"],
                {
                    "client_id": settings.entra_client_id,
                    **proof,
                    "code": codes[0],
                    "redirect_uri": _callback_url(),
                    "grant_type": "authorization_code",
                    "code_verifier": attempt["verifier"],
                },
            )
            jwks = await _identity_json(client, metadata["jwks_uri"])
        claims = _read_id_token(tokens["id_token"], jwks["keys"], metadata["issuer"], attempt["nonce"])
    except (OSError, httpx.HTTPError, jwt.PyJWTError, ValueError, KeyError, TypeError) as error:
        raise HttpError(400, error_message) from error

    tenant_id, object_id = claims.get("tid"), claims.get("oid")
    if (
        not isinstance(tenant_id, str)
        or tenant_id.lower() != settings.entra_tenant_id
        or not isinstance(object_id, str)
        or not GUID.fullmatch(object_id)
    ):
        raise HttpError(403, "指定のEntraテナントで本人確認してください。")
    object_id = object_id.lower()
    async with transaction() as conn:
        user_id = await conn.fetchval(
            """
            select id from users where tenant_id = $1 and external_id = $2 and directory_active
            and not suspended and scim_deleted_at is null for update
        """,
            settings.entra_tenant_id,
            object_id,
        )
        if not user_id:
            raise HttpError(403, "有効な社員台帳に一致しません。先にEntraのSCIM同期を確認してください。")
        raw = await _issue_enrollment_ticket(conn, user_id)
        role = "admin" if object_id in settings.entra_admin_object_ids else "employee"
        await conn.execute(
            "update users set role = $2 where id = $1 and role is distinct from $2", user_id, role
        )
    response = RedirectResponse("/setup/", status_code=302)
    _set_cookie(response, ENROLLMENT_COOKIE, raw, ENROLLMENT_MINUTES)
    return response


@router.get("/entra/callback")
async def entra_callback(request: Request):
    try:
        response = await _finish_entra(request, _authority())
    except HttpError as error:
        response = enrollment_failure(request, error)
    _clear_cookie(response, OIDC_COOKIE)
    return response


def enrollment_failure(request: Request, error: HttpError) -> Response:
    if "text/html" not in request.headers.get("accept", "").lower():
        return error_response(request.url.path, error.status, error.message)
    reason = "unavailable" if error.status >= 500 else "employee" if error.status == 403 else "identity"
    response = RedirectResponse("/setup/?error=" + reason, status_code=303)
    _clear_cookie(response, ENROLLMENT_COOKIE)
    return response


def _qr_data_url(value: str) -> str:
    png = io.BytesIO()
    qrcode.make(value, image_factory=PyPNGImage, box_size=7, border=4).save(png)
    return "data:image/png;base64," + base64.b64encode(png.getvalue()).decode("ascii")


async def _lock_enrollment_pc(conn: Connection, pc: ActiveIdentity) -> None:
    # Lock the account before the PC ticket and enrollment, as in access revocation.
    user_id = pc.user["id"]
    user = await conn.fetchval(
        """
        select id from users where id = $1 and directory_active and not suspended
        and scim_deleted_at is null for update
    """,
        user_id,
    )
    if not user:
        raise HttpError(403, "このアカウントは利用できません。")
    table = "pocket_sessions" if pc.kind == "session" else "pocket_pc_tickets"
    ticket = await conn.fetchval(
        f"""
        select user_id from {table} where token_hash = $1 and user_id = $2 and expires_at > clock_timestamp() for share
    """,
        pc.token_hash,
        user_id,
    )
    if not ticket:
        raise HttpError(403, "PCの本人確認の有効期限が切れました。")


@router.post("/enrollment/start", response_model=EnrollmentStart)
async def enrollment_start(request: Request):
    pc = await _pc_identity(request)
    code = _token()
    confirmation_code = f"{secrets.randbelow(1_000_000):06d}"
    # Keep the single-use token out of request and referrer logs.
    enrollment_url = settings.public_origin + "/#" + urlencode({"code": code})
    qr_data_url = await asyncio.to_thread(_qr_data_url, enrollment_url)
    async with transaction() as conn:
        await _lock_enrollment_pc(conn, pc)
        # A second start waits for the first to commit, then sees its enrollment.
        # A replacement invalidates both a pending challenge and any unconfirmed credential.
        await conn.execute(
            """
            delete from pocket_enrollments where user_id = $1 and pc_hash = $2 and confirmed_at is null
            """,
            pc.user["id"],
            pc.token_hash,
        )
        expires_at = await conn.fetchval(
            """
            insert into pocket_enrollments (code_hash, user_id, pc_hash, confirmation_code, expires_at)
            values ($1, $2, $3, $4, clock_timestamp() + interval '5 minutes') returning expires_at
            """,
            _digest(code),
            pc.user["id"],
            pc.token_hash,
            confirmation_code,
        )
    return {
        "code": code,
        "confirmationCode": confirmation_code,
        "expiresAt": expires_at,
        "enrollmentUrl": enrollment_url,
        "qrDataUrl": qr_data_url,
    }


@router.get("/enrollment/status", response_model=EnrollmentStatus)
async def enrollment_status(request: Request, code: Annotated[str, Query(min_length=1, max_length=256)]):
    pc = await _pc_identity(request)
    row = await get_pool().fetchrow(
        """
        select expires_at, case when confirmed_at is not null then 'confirmed'
            when credential is not null then 'ready'
            when transaction_id is not null then 'started' else 'pending' end as status
        from pocket_enrollments where code_hash = $1 and pc_hash = $2 and expires_at > now()
    """,
        _digest(code),
        pc.token_hash,
    )
    if not row:
        raise HttpError(404, "登録コードの有効期限が切れたか、開始したPCと一致しません。")
    return {"status": row["status"], "expiresAt": row["expires_at"]}


@router.post("/enrollment/options", response_model=EnrollmentOptions)
async def enrollment_options(payload: EnrollmentCode):
    code_hash = _digest(payload.code)
    invalid = "このQRは無効か、有効期限が切れています。PCで新しいQRを発行して、もう一度読み取ってください。"
    async with transaction() as conn:
        # Hold the same account lock as reissue/confirmation (shared here), then
        # re-read the enrollment in case a replacement committed while we waited.
        user = await conn.fetchrow(
            """
            select u.id, u.name from users u join pocket_enrollments e on u.id = e.user_id
            where e.code_hash = $1 and u.directory_active and not u.suspended
            and u.scim_deleted_at is null for share of u
            """,
            code_hash,
        )
        if not user:
            raise HttpError(400, invalid)
        registration = await conn.fetchrow(
            """
            select confirmation_code, transaction_id is not null as used from pocket_enrollments
            where code_hash = $1 and user_id = $2 and expires_at > clock_timestamp() for update
            """,
            code_hash,
            user["id"],
        )
        if not registration:
            raise HttpError(400, invalid)
        if registration["used"]:
            raise HttpError(409, "このQRは使用済みです。PCで新しいQRを発行して、もう一度読み取ってください。")
        await conn.execute(
            """
            insert into pocket_user_handles (user_id, handle) values ($1, $2) on conflict (user_id) do nothing
        """,
            user["id"],
            _token(),
        )
        handle = await conn.fetchval("select handle from pocket_user_handles where user_id = $1", user["id"])
        if handle is None:
            raise RuntimeError("Passkey user handle was not assigned")
        options = generate_registration_options(
            rp_id=settings.rp_id,
            rp_name=PRODUCT_NAME,
            user_id=base64url_to_bytes(handle),
            user_name=user["name"],
            user_display_name=user["name"],
            attestation=AttestationConveyancePreference.NONE,
            authenticator_selection=AuthenticatorSelectionCriteria(
                resident_key=ResidentKeyRequirement.REQUIRED,
                require_resident_key=True,
                user_verification=UserVerificationRequirement.REQUIRED,
            ),
            timeout=60_000,
        )
        transaction_id = _token()
        taken = await conn.fetchval(
            """
            update pocket_enrollments set transaction_id = $1, challenge = $2
            where code_hash = $3 and transaction_id is null and expires_at > clock_timestamp() returning true
        """,
            transaction_id,
            bytes_to_base64url(options.challenge),
            code_hash,
        )
        if not taken:
            raise HttpError(400, invalid)
    return {
        "options": json.loads(options_to_json(options)),
        "transactionId": transaction_id,
        "confirmationCode": registration["confirmation_code"],
    }


@router.post("/enrollment/register", response_model=EnrollmentRegistered)
async def enrollment_register(payload: PasskeyResponse):
    body = payload.model_dump(by_alias=True, exclude_unset=True)
    transaction_id = _required_string(body.get("transactionId"))
    response = body.get("response")
    if not isinstance(response, dict):
        raise HttpError(400, "パスキーの応答を受け取れませんでした。")
    attempt = await get_pool().fetchrow(
        """
        select challenge, confirmation_code from pocket_enrollments
        where transaction_id = $1 and credential is null and expires_at > now()
    """,
        transaction_id,
    )
    if not attempt or not attempt["challenge"]:
        raise HttpError(400, "この登録は終了しています。PCで新しいQRを発行して、もう一度読み取ってください。")
    try:
        credential = parse_registration_credential_json(response)
        check = verify_registration_response(
            credential=credential,
            expected_challenge=base64url_to_bytes(attempt["challenge"]),
            expected_origin=list(settings.expected_origins),
            expected_rp_id=settings.rp_id,
            require_user_verification=True,
        )
    except (WebAuthnException, ValueError, TypeError) as error:
        raise HttpError(400, "パスキーを検証できませんでした。PCで登録をやり直してください。") from error
    provisional = {
        "id": bytes_to_base64url(check.credential_id),
        "publicKey": bytes_to_base64url(check.credential_public_key),
        "counter": check.sign_count,
        "transports": [transport.value for transport in credential.response.transports or []],
    }
    written = await get_pool().fetchval(
        """
        update pocket_enrollments set credential = $2, challenge = null
        where transaction_id = $1 and credential is null and expires_at > now() returning true
    """,
        transaction_id,
        provisional,
    )
    if not written:
        raise HttpError(409, "この登録は終了しています。PCで新しいQRを発行して、もう一度読み取ってください。")
    return {"confirmationCode": attempt["confirmation_code"]}


@router.post("/enrollment/confirm", response_model=Success)
async def enrollment_confirm(request: Request, payload: EnrollmentConfirm):
    pc = await _pc_identity(request)
    code_hash = _digest(payload.code)
    confirmation_code = payload.confirmation_code
    user_id = pc.user["id"]
    async with transaction() as conn:
        await _lock_enrollment_pc(conn, pc)
        credential = await conn.fetchval(
            """
            select credential from pocket_enrollments where code_hash = $1 and pc_hash = $2 and user_id = $3
            and confirmation_code = $4 and confirmed_at is null and expires_at > now() and credential is not null
            for update
        """,
            code_hash,
            pc.token_hash,
            user_id,
            confirmation_code,
        )
        if not credential:
            raise HttpError(400, "スマホ側の登録、照合コード、有効期限を確認してください。")
        inserted = await conn.fetchval(
            """
            insert into pocket_passkeys (id, user_id, public_key, counter, transports) values ($1, $2, $3, $4, $5)
            on conflict (id) do nothing returning true
        """,
            credential["id"],
            user_id,
            base64url_to_bytes(credential["publicKey"]),
            credential["counter"],
            credential["transports"],
        )
        if not inserted:
            raise HttpError(409, "登録済みか失効したパスキーです。新しいパスキーを作成してください。")
        await conn.execute(
            """
            update pocket_enrollments set confirmed_at = now(), credential = null where code_hash = $1
        """,
            code_hash,
        )
    return {"ok": True}


@router.post("/auth/passkey/options", response_model=PasskeyOptions)
async def passkey_options():
    options = generate_authentication_options(
        rp_id=settings.rp_id,
        user_verification=UserVerificationRequirement.REQUIRED,
        timeout=60_000,
    )
    transaction_id = _token()
    await get_pool().execute(
        """
        insert into pocket_auth_challenges (id, challenge, expires_at) values ($1, $2, now() + interval '2 minutes')
    """,
        transaction_id,
        bytes_to_base64url(options.challenge),
    )
    return {"options": json.loads(options_to_json(options)), "transactionId": transaction_id}


@router.post("/auth/passkey/verify", response_model=SessionStart)
async def passkey_verify(payload: PasskeyResponse):
    body = payload.model_dump(by_alias=True, exclude_unset=True)
    transaction_id = payload.transaction_id
    response = payload.response
    credential_id = response.get("id")
    if not isinstance(credential_id, str) or not credential_id or len(credential_id) > 1600:
        raise HttpError(400, "パスキーの応答が正しくありません。")
    challenge = await get_pool().fetchval(
        """
        delete from pocket_auth_challenges where id = $1 and expires_at > now() returning challenge
    """,
        transaction_id,
    )
    if not challenge:
        raise HttpError(400, "ログインの有効期限が切れました。もう一度お試しください。")
    key = await get_pool().fetchrow(
        """
        select u.id, p.id as key_id, p.public_key, p.counter, h.handle
        from pocket_passkeys p join users u on u.id = p.user_id join pocket_user_handles h on h.user_id = u.id
        where p.id = $1 and p.revoked_at is null
        and u.directory_active and not u.suspended and u.scim_deleted_at is null
    """,
        credential_id,
    )
    inner = response.get("response")
    user_handle = inner.get("userHandle") if isinstance(inner, dict) else None
    if not key or (user_handle and user_handle != key["handle"]):
        raise HttpError(401, f"有効な{PRODUCT_NAME}のパスキーが見つかりません。")
    try:
        check = verify_authentication_response(
            credential=response,
            expected_challenge=base64url_to_bytes(challenge),
            expected_origin=list(settings.expected_origins),
            expected_rp_id=settings.rp_id,
            credential_public_key=key["public_key"],
            credential_current_sign_count=key["counter"],
            require_user_verification=True,
        )
    except (WebAuthnException, ValueError, TypeError) as error:
        raise HttpError(401, "パスキーでログインできませんでした。") from error
    return await _start_session(
        body,
        key["id"],
        verified_key=VerifiedPasskey(key["key_id"], key["counter"], check.new_sign_count),
    )


async def sync_entra_roles() -> None:
    if settings.entra_enabled:
        await get_pool().execute(
            """
            update users set role = case when external_id = any($2::text[]) then 'admin' else 'employee' end
            where tenant_id = $1 and role is distinct from
                case when external_id = any($2::text[]) then 'admin' else 'employee' end
        """,
            settings.entra_tenant_id,
            list(settings.entra_admin_object_ids),
        )


async def prune_expired() -> None:
    await get_pool().execute("""
        delete from pocket_auth_challenges where expires_at <= now();
        delete from pocket_enrollments where expires_at <= now();
        delete from pocket_oidc_requests where expires_at <= now();
        delete from pocket_pc_tickets where expires_at <= now();
        delete from pocket_sessions where expires_at <= now();
    """)
