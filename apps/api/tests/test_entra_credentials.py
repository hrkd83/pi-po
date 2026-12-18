"""Offline verification of Entra client authentication and browser failure redirects."""

import asyncio
import base64
import hashlib
from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock, MagicMock
from uuid import uuid4

import httpx
import jwt
import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from pydantic import SecretStr, ValidationError

from pocket.main import app
from pocket.modules.identity import auth
from pocket.platform.config import Settings
from pocket.platform.errors import HttpError

TENANT = str(uuid4())
CLIENT = str(uuid4())
TOKEN_ENDPOINT = f"https://login.microsoftonline.com/{TENANT}/oauth2/v2.0/token"


@pytest.fixture(scope="module")
def certificate():
    # Generate a fixture only. No access to the Mac's keychain or Pocket credentials.
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    subject = x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, "Pocket local test")])
    now = datetime.now(UTC)
    cert = (
        x509.CertificateBuilder()
        .issuer_name(subject)
        .subject_name(subject)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - timedelta(minutes=1))
        .not_valid_after(now + timedelta(hours=1))
        .sign(key, hashes.SHA256())
    )
    return cert, key


def pem_key(key: rsa.RSAPrivateKey) -> bytes:
    return key.private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()
    )


def configured(**overrides):
    return Settings(
        public_origin="https://pocket.test",
        demo_mode=False,
        entra_tenant_id=TENANT,
        entra_client_id=CLIENT,
        **overrides,
    )


def test_managed_identity_requires_one_distinct_guid(monkeypatch, tmp_path):
    identity_id = str(uuid4())
    monkeypatch.setenv("ENTRA_MANAGED_IDENTITY_CLIENT_ID", identity_id.upper())
    settings = configured(entra_client_secret=None, entra_client_pem_file=None)
    assert settings.entra_enabled
    assert settings.entra_managed_identity_client_id == identity_id
    with pytest.raises(ValidationError, match="Select just one"):
        configured(entra_client_secret=SecretStr("fixture"))
    with pytest.raises(ValidationError, match="Select just one"):
        configured(entra_client_pem_file=tmp_path / "test.pem")
    with pytest.raises(ValidationError, match="must be a GUID"):
        configured(entra_managed_identity_client_id="invalid")
    with pytest.raises(ValidationError, match="different"):
        configured(entra_managed_identity_client_id=CLIENT.upper())
    with pytest.raises(ValidationError, match="Entra login requires"):
        Settings(entra_tenant_id=TENANT, entra_client_id=None)


@pytest.mark.parametrize("failure", [auth.AzureError("private detail"), TimeoutError("private detail")])
def test_managed_identity_unavailable(monkeypatch, failure):
    monkeypatch.setattr(auth, "settings", configured(entra_managed_identity_client_id=str(uuid4())))
    identity = MagicMock()
    identity.return_value.__aenter__.return_value.get_token = AsyncMock(side_effect=failure)
    monkeypatch.setattr(auth, "ManagedIdentityCredential", identity)
    with pytest.raises(HttpError) as caught:
        asyncio.run(auth._client_proof(TOKEN_ENDPOINT))
    assert caught.value.status == 503
    assert "private detail" not in caught.value.message
    identity.return_value.__aexit__.assert_awaited_once()


@pytest.mark.parametrize("cert_first", [True, False])
def test_entra_client_assertion_accepts_combined_pem_in_either_order(
    monkeypatch, tmp_path, certificate, cert_first
):
    cert, key = certificate
    cert_block = cert.public_bytes(serialization.Encoding.PEM)
    key_block = pem_key(key)
    path = tmp_path / "test-combined.pem"
    path.write_bytes(cert_block + key_block if cert_first else key_block + cert_block)
    settings = configured(entra_client_pem_file=path, entra_client_secret=None)
    assert settings.entra_enabled
    monkeypatch.setattr(auth, "settings", settings)
    proof = asyncio.run(auth._client_proof(TOKEN_ENDPOINT))
    assert set(proof) == {"client_assertion_type", "client_assertion"}
    assert proof["client_assertion_type"] == "urn:ietf:params:oauth:client-assertion-type:jwt-bearer"
    assertion = proof["client_assertion"]
    header = jwt.get_unverified_header(assertion)
    assert header["alg"] == "PS256"
    digest = hashlib.sha256(cert.public_bytes(serialization.Encoding.DER)).digest()
    assert header["x5t#S256"] == base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")

    def decode_assertion(token):
        return jwt.decode(
            token,
            key.public_key(),
            algorithms=["PS256"],
            audience=TOKEN_ENDPOINT,
            issuer=CLIENT,
            options={"require": ["sub", "iss", "aud", "jti", "nbf", "iat", "exp"]},
        )

    claims = decode_assertion(assertion)
    assert claims["sub"] == CLIENT and claims["aud"] == TOKEN_ENDPOINT
    assert claims["iat"] - claims["nbf"] == 30
    assert claims["exp"] - claims["iat"] == 300
    second = asyncio.run(auth._client_proof(TOKEN_ENDPOINT))
    assert claims["jti"] != decode_assertion(second["client_assertion"])["jti"]


def test_entra_mismatched_key_rejected_without_secret_fallback(monkeypatch, tmp_path, certificate):
    cert, _ = certificate
    other_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    path = tmp_path / "mismatch.pem"
    path.write_bytes(cert.public_bytes(serialization.Encoding.PEM) + pem_key(other_key))
    monkeypatch.setattr(auth, "settings", configured(entra_client_pem_file=path, entra_client_secret=None))
    with pytest.raises(ValueError, match="Invalid Entra signing key"):
        asyncio.run(auth._client_proof(TOKEN_ENDPOINT))
    with pytest.raises(ValidationError, match="Select just one Entra client credential"):
        configured(entra_client_pem_file=path, entra_client_secret=SecretStr("fixture"))
    monkeypatch.setattr(
        auth, "settings", configured(entra_client_pem_file=None, entra_client_secret=SecretStr("fixture"))
    )
    assert asyncio.run(auth._client_proof(TOKEN_ENDPOINT)) == {"client_secret": "fixture"}


@pytest.mark.parametrize(
    "path,status,reason",
    [
        ("start", 503, "unavailable"),
        ("callback", 400, "identity"),
        ("callback", 403, "employee"),
    ],
)
def test_entra_redirects_only_browser_errors(monkeypatch, path, status, reason):
    monkeypatch.setattr(
        auth, "settings", configured(entra_client_secret=SecretStr("fixture"), entra_client_pem_file=None)
    )
    if path == "start":
        monkeypatch.setattr(
            auth, "_discover", AsyncMock(side_effect=httpx.ConnectError("private failure detail"))
        )
    elif status == 403:
        monkeypatch.setattr(
            auth, "_finish_entra", AsyncMock(side_effect=HttpError(403, "社員台帳に一致しません。"))
        )

    # 400 uses the actual missing OIDC cookie path.
    async def verify():
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="https://pocket.test"
        ) as client:
            for accept in ["application/json", "*/*", "Text/HTML,application/xhtml+xml"]:
                request = await client.get(
                    "/api/entra/" + path,
                    params={"code": "private-code", "state": "private-state"},
                    headers={"accept": accept},
                )
                assert request.headers["cache-control"] == "no-store"
                assert request.headers["referrer-policy"] == "no-referrer"
                assert "private" not in request.text
                cookies = request.headers.get_list("set-cookie")
                cleared = {cookie.split("=", 1)[0] for cookie in cookies if "Max-Age=0" in cookie}
                expected = {"pocket_oidc"} if path == "callback" else set()
                if "text/html" in accept.lower():
                    expected.add("pocket_pc")
                    assert request.status_code == 303
                    assert request.headers["location"] == "/setup/?error=" + reason
                    assert request.content == b""
                else:
                    assert request.status_code == status
                    assert request.json()["requestId"] == request.headers["X-Request-ID"]
                    assert "location" not in request.headers
                assert cleared == expected

    asyncio.run(verify())
