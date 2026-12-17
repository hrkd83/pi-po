"""Exercise real WebAuthn verification with an in-memory authenticator and local PostgreSQL."""

import asyncio
import hashlib
import json
import os
import secrets
from unittest.mock import patch
from urllib.parse import urlsplit
from uuid import uuid4

import asyncpg
import httpx
import pytest
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from pydantic import SecretStr
from webauthn.helpers import bytes_to_base64url, encode_cbor

from pocket import main
from pocket.migrate import migrate
from pocket.modules.identity import auth, scim
from pocket.platform import config, db

ORIGIN = "https://pocket.test"
USERS = "/scim/v2/Users"
SCIM_HEADERS = {"Authorization": "Bearer fixture", "Content-Type": "application/scim+json"}


class VirtualPasskey:
    """Single ES256 credential. Use a zero counter like a synced passkey."""

    def __init__(self, options: dict):
        self.key = ec.generate_private_key(ec.SECP256R1())
        self.credential_id = secrets.token_bytes(32)
        self.handle = options["user"]["id"]
        self.rp_hash = hashlib.sha256(options["rp"]["id"].encode()).digest()

    def credential(self, challenge: str, *, register: bool) -> dict:
        client_data = json.dumps(
            {
                "type": "webauthn.create" if register else "webauthn.get",
                "challenge": challenge,
                "origin": ORIGIN,
            }
        ).encode()
        response = {"clientDataJSON": bytes_to_base64url(client_data)}
        # User presence and verification, plus attested credential data on registration.
        data = self.rp_hash + bytes([0x45 if register else 0x05]) + bytes(4)
        if register:
            public = self.key.public_key().public_numbers()
            cose = encode_cbor(
                {1: 2, 3: -7, -1: 1, -2: public.x.to_bytes(32, "big"), -3: public.y.to_bytes(32, "big")}
            )
            data += bytes(16) + len(self.credential_id).to_bytes(2, "big") + self.credential_id + cose
            attestation = encode_cbor({"fmt": "none", "attStmt": {}, "authData": data})
            response["attestationObject"] = bytes_to_base64url(attestation)
        else:
            signature = self.key.sign(data + hashlib.sha256(client_data).digest(), ec.ECDSA(hashes.SHA256()))
            response.update(
                authenticatorData=bytes_to_base64url(data),
                signature=bytes_to_base64url(signature),
                userHandle=self.handle,
            )
        cid = bytes_to_base64url(self.credential_id)
        return {"type": "public-key", "id": cid, "rawId": cid, "response": response}


@pytest.mark.parametrize("deprovision", ["PATCH", "PUT", "DELETE"])
def test_passkey_lifecycle(monkeypatch, deprovision):
    run_scenario(monkeypatch, lambda client: check_lifecycle(client, deprovision))


def test_enrollment_reissue(monkeypatch):
    run_scenario(monkeypatch, check_reissue)


def run_scenario(monkeypatch, check):
    dsn = os.environ.get("POCKET_TEST_DATABASE_URL")
    if not dsn:
        pytest.skip("Set POCKET_TEST_DATABASE_URL to a disposable local PostgreSQL database")
    assert urlsplit(dsn).hostname in ("127.0.0.1", "::1", "localhost")
    schema = "passkey_test_" + uuid4().hex
    scoped = dsn + ("&" if "?" in dsn else "?") + "search_path=" + schema
    settings = config.Settings(
        public_origin=ORIGIN,
        demo_mode=False,
        database_url=SecretStr(scoped),
        entra_tenant_id=str(uuid4()),
        scim_token=SecretStr("fixture"),
    )
    for module in (main, config, db, auth, scim):
        monkeypatch.setattr(module, "settings", settings)
    monkeypatch.delenv("POCKET_PILOT_OPERATOR_ID", raising=False)
    monkeypatch.delenv("POCKET_PILOT_RUNTIME_PASSWORD", raising=False)

    async def execute(sql):
        connection = await asyncpg.connect(dsn)
        try:
            await connection.execute(sql)
        finally:
            await connection.close()

    async def scenario():
        await db.open_pool()
        try:
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=main.app), base_url=ORIGIN, headers={"Origin": ORIGIN}
            ) as client:
                await check(client)
        finally:
            await db.close_pool()

    asyncio.run(execute(f"create schema {schema}"))
    try:
        migrate()
        asyncio.run(scenario())
    finally:
        asyncio.run(execute(f"drop schema {schema} cascade"))


async def check_lifecycle(client: httpx.AsyncClient, deprovision: str):
    async def provision(name: str, external_id: str) -> str:
        profile = {"schemas": [scim.CORE], "userName": name + "@example.test", "externalId": external_id}
        r = await client.post(USERS, headers=SCIM_HEADERS, json={**profile, "active": True})
        assert r.status_code == 201, r.text
        return r.json()["id"]

    async def authenticate(key: VirtualPasskey) -> httpx.Response:
        request = (await client.post("/api/auth/passkey/options")).raise_for_status().json()
        data = {
            "transactionId": request["transactionId"],
            "response": key.credential(request["options"]["challenge"], register=False),
            "client": "app",
        }
        return await client.post("/api/auth/passkey/verify", json=data)

    async def login(key: VirtualPasskey, uid: str) -> dict[str, str]:
        result = (await authenticate(key)).raise_for_status().json()
        assert result["user"]["id"] == uid
        return {"Authorization": "Bearer " + result["token"]}

    async def enroll(uid: str, *, revoked: VirtualPasskey | None = None) -> VirtualPasskey:
        # Start at the PC ticket issued after a successful OIDC callback.
        async with db.transaction() as conn:
            ticket = await auth._issue_enrollment_ticket(conn, uid)
        client.cookies.set(auth.ENROLLMENT_COOKIE, ticket)
        start = (await client.post("/api/enrollment/start")).raise_for_status().json()
        code = {"code": start["code"]}
        request = (await client.post("/api/enrollment/options", json=code)).raise_for_status().json()
        assert request["options"]["rp"] == {"name": "pi-po", "id": "pocket.test"}
        key = revoked or VirtualPasskey(request["options"])
        data = {
            "transactionId": request["transactionId"],
            "response": key.credential(request["options"]["challenge"], register=True),
        }
        registered = (await client.post("/api/enrollment/register", json=data)).raise_for_status().json()
        assert registered["confirmationCode"] == start["confirmationCode"]
        assert (await authenticate(key)).status_code == 401
        result = await client.post("/api/enrollment/confirm", json={**code, **registered})
        assert result.status_code == (409 if revoked else 200), result.text
        return key

    admin_id = await provision("admin", str(uuid4()))
    await db.get_pool().execute("update users set role = 'admin' where id = $1", admin_id)
    key_admin = await enroll(admin_id)
    admin = await login(key_admin, admin_id)
    external_id = str(uuid4())
    uid = await provision("employee", external_id)
    path = f"{USERS}/{uid}"
    key = await enroll(uid)

    async def sync(active: bool):
        operation = {"op": "replace", "path": "active", "value": active}
        body = {"schemas": [scim.PATCH], "Operations": [operation]}
        (await client.patch(path, json=body, headers=SCIM_HEADERS)).raise_for_status()

    async def suspend(value: bool):
        r = await client.patch(f"/api/admin/users/{uid}", headers=admin, json={"suspended": value})
        r.raise_for_status()

    async def check_denied(session: dict[str, str]):
        assert (await authenticate(key)).status_code == 401
        assert (await client.get("/api/alerts", headers=session)).status_code == 401

    # SCIM sync cannot lift a manual suspension. An explicit resume permits a fresh signed login.
    original = await login(key, uid)
    assert (await client.get("/api/alerts", headers=original)).status_code == 200
    await suspend(True)
    await sync(True)
    await check_denied(original)
    await suspend(False)
    assert (await client.get("/api/alerts", headers=original)).status_code == 401
    first = await login(key, uid)

    # Deprovisioning must revoke every key, even when SCIM later reuses the same externalId.
    second_key = await enroll(uid)
    second = await login(second_key, uid)
    if deprovision == "DELETE":
        assert (await client.delete(path, headers=SCIM_HEADERS)).status_code == 204
    elif deprovision == "PUT":
        body = {
            "schemas": [scim.CORE],
            "userName": "employee@example.test",
            "externalId": external_id,
            "active": False,
        }
        (await client.put(path, headers=SCIM_HEADERS, json=body)).raise_for_status()
    else:
        await sync(False)
    await check_denied(first)
    assert (
        await db.get_pool().fetchval(
            """select count(*) from pocket_passkeys
        where user_id = $1 and revoked_at is not null and public_key is null""",
            uid,
        )
        == 2
    )
    if deprovision == "DELETE":
        assert await provision("employee", external_id) == uid
    else:
        await sync(True)

    await check_denied(first)
    assert (await authenticate(second_key)).status_code == 401
    assert (await client.get("/api/alerts", headers=second)).status_code == 401
    assert (await client.post("/api/enrollment/start")).status_code == 403

    await enroll(uid, revoked=key)
    new_key = await enroll(uid)
    replacement = await login(new_key, uid)
    assert (await client.get("/api/alerts", headers=replacement)).status_code == 200
    await check_denied(first)
    assert (await authenticate(second_key)).status_code == 401
    assert (await authenticate(key_admin)).is_success

    # Deterministically interleave a full deactivation/reactivation after signature verification.
    # The account is active again by the time the application tries to issue a session.
    start_session = auth._start_session

    async def change_status_before_issue(body, user_id, *, verified_key):
        assert user_id == uid and verified_key.credential_id == bytes_to_base64url(new_key.credential_id)
        await sync(False)
        await sync(True)
        return await start_session(body, user_id, verified_key=verified_key)

    with patch.object(auth, "_start_session", side_effect=change_status_before_issue) as issue:
        assert (await authenticate(new_key)).status_code == 401
        issue.assert_awaited_once()
    assert not await db.get_pool().fetchval("select count(*) from pocket_sessions where user_id = $1", uid)


async def check_reissue(client: httpx.AsyncClient):
    profile = {
        "schemas": [scim.CORE],
        "userName": "again@example.test",
        "externalId": str(uuid4()),
        "active": True,
    }
    uid = (await client.post(USERS, headers=SCIM_HEADERS, json=profile)).raise_for_status().json()["id"]
    async with db.transaction() as conn:
        pc = await auth._issue_enrollment_ticket(conn, uid)
        other_pc = await auth._issue_enrollment_ticket(conn, uid)

    async def start():
        return (await client.post("/api/enrollment/start")).raise_for_status().json()["code"]

    async def status(code):
        result = await client.get("/api/enrollment/status", params={"code": code})
        return result.raise_for_status().json()["status"]

    async def options(code):
        return await client.post("/api/enrollment/options", json={"code": code})

    def credential(challenge):
        data = challenge["options"]
        key = VirtualPasskey(data)
        return {
            "transactionId": challenge["transactionId"],
            "response": key.credential(data["challenge"], register=True),
        }

    async def ready(code):
        challenge = (await options(code)).raise_for_status().json()
        body = credential(challenge)
        result = (await client.post("/api/enrollment/register", json=body)).raise_for_status().json()
        assert await status(code) == "ready"
        return {"code": code, **result}

    client.cookies.set(auth.ENROLLMENT_COOKIE, other_pc)
    independent = await start()
    client.cookies.set(auth.ENROLLMENT_COOKIE, pc)
    assert (await client.get("/api/enrollment/status", params={"code": independent})).status_code == 404

    # Concurrent claims produce a single challenge. A phone that cancels creation
    # cannot claim that QR again even when the original challenge remains unsubmitted.
    old = await start()
    assert await status(old) == "pending"
    results = await asyncio.gather(options(old), options(old))
    success, duplicate = sorted(results, key=lambda response: response.status_code)
    assert (success.status_code, duplicate.status_code) == (200, 409)
    assert "使用済み" in duplicate.json()["error"]
    assert "新しいQR" in duplicate.json()["error"]
    assert await status(old) == "started"
    assert (await options(old)).status_code == 409
    old_response = credential(success.json())

    # Replacement removes an outstanding challenge and its status. A signed
    # response from the previous phone must not be able to complete it.
    new = await start()
    assert await status(new) == "pending"
    assert (await client.get("/api/enrollment/status", params={"code": old})).status_code == 404
    assert (await client.post("/api/enrollment/register", json=old_response)).status_code == 400
    invalid = await options(old)
    assert invalid.status_code == 400 and "新しいQR" in invalid.json()["error"]

    # Reissue also discards an unconfirmed credential. Confirmed keys survive.
    superseded = await ready(new)
    replacement = await start()
    assert (await client.post("/api/enrollment/confirm", json=superseded)).status_code == 400
    approved = await ready(replacement)
    (await client.post("/api/enrollment/confirm", json=approved)).raise_for_status()
    assert await status(replacement) == "confirmed"

    # Parallel starts on one PC leave exactly one pending QR. Neither another
    # ticket for the same employee nor a confirmed registration is superseded.
    first, second = await asyncio.gather(start(), start())
    results = await asyncio.gather(options(first), options(second))
    assert sorted(result.status_code for result in results) == [200, 400]
    assert await status(replacement) == "confirmed"
    assert await db.get_pool().fetchval("select count(*) from pocket_passkeys where user_id = $1", uid) == 1
    client.cookies.set(auth.ENROLLMENT_COOKIE, other_pc)
    assert await status(independent) == "pending"
    (await options(independent)).raise_for_status()

    # Never disclose that a code was claimed if the account or code is no longer valid.
    await db.get_pool().execute("update users set suspended = true where id = $1", uid)
    blocked = await options(independent)
    assert blocked.status_code == 400 and blocked.json()["error"] == invalid.json()["error"]
    await db.get_pool().execute("update users set suspended = false where id = $1", uid)
    await db.get_pool().execute("update pocket_enrollments set expires_at = now() where user_id = $1", uid)
    expired = await options(independent)
    assert expired.status_code == 400 and expired.json()["error"] == invalid.json()["error"]
