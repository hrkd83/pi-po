"""Optional integration test against a disposable PostgreSQL database and fake APNs.

Set POCKET_TEST_DATABASE_URL to run. The test migrates and removes its own random schema.
"""

import asyncio
import os
from unittest.mock import AsyncMock, Mock
from uuid import UUID, uuid4

import asyncpg
import httpx
import pytest
from pydantic import SecretStr

from pocket.main import app
from pocket.migrate import migrate
from pocket.modules.identity import auth, scim
from pocket.modules.notifications import api, delivery, repository
from pocket.modules.notifications.apns import Delivery
from pocket.platform import config, db

REGISTER = "/api/notifications/device"
FIRST = "ac" * 32
SECOND = "bc" * 32


def test_iphone_notification_workflow(monkeypatch):
    dsn = os.environ.get("POCKET_TEST_DATABASE_URL")
    if not dsn:
        pytest.skip("Set POCKET_TEST_DATABASE_URL for PostgreSQL integration")
    schema = "push_test_" + uuid4().hex
    tenant = str(uuid4())

    async def execute(sql):
        conn = await asyncpg.connect(dsn)
        try:
            await conn.execute(sql)
        finally:
            await conn.close()

    scoped = dsn + ("&" if "?" in dsn else "?") + "search_path=" + schema
    test_settings = config.Settings(
        demo_mode=False,
        apns_enabled=True,
        apns_bundle_id="org.example.pocket",
        database_url=SecretStr(scoped),
        entra_tenant_id=tenant,
        scim_token=SecretStr("test"),
    )
    for module in (config, db, scim, api, delivery, repository):
        monkeypatch.setattr(module, "settings", test_settings)

    async def scenario():
        await db.open_pool()
        try:
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app), base_url="https://pocket.test"
            ) as client:
                await check_delivery(client, tenant)
        finally:
            await db.close_pool()

    asyncio.run(execute(f"create schema {schema}"))
    try:
        migrate()
        migrate()
        asyncio.run(scenario())
    finally:
        asyncio.run(execute(f"drop schema {schema} cascade"))


async def check_delivery(client: httpx.AsyncClient, tenant: str):
    pool = db.get_pool()

    async def login(who: str):
        token = auth._token()
        await pool.execute(
            """insert into pocket_sessions (token_hash, user_id, expires_at)
               values ($1,$2,now()+interval '1 hour')""",
            auth._digest(token),
            who,
        )
        return {"authorization": "Bearer " + token}

    for who in ["admin", "a", "b"]:
        await pool.execute(
            """insert into users (id, name, role, email, scim_user_name, tenant_id, external_id)
               values ($1,$1,$2,$3,$3,$4,$5)""",
            who,
            "admin" if who == "admin" else "employee",
            who + "@example.org",
            tenant,
            str(uuid4()),
        )
    admin, first, other = await login("admin"), await login("a"), await login("b")
    assert (await client.get("/api/admin/users", headers=admin)).json()["activeCount"] == 3

    async def register(headers, token):
        r = await client.post(REGISTER, json={"token": token, "platform": "ios"}, headers=headers)
        assert r.status_code == 200 and r.json() == {"ok": True, "configured": True}, r.text

    async def publish():
        r = await client.post(
            "/api/alerts",
            headers=admin,
            json={"kind": "incident", "title": "Title", "body": "Private incident"},
        )
        assert r.status_code == 200 and r.json()["notificationStatus"] == "queued", r.text
        return "/api/alerts/" + r.json()["alert"]["id"]

    await register(first, FIRST)
    await register(first, FIRST)
    assert await pool.fetchval("select count(*) from pocket_push_devices") == 1
    alert = await publish()

    async def status_of_a():
        status = (await client.get(alert + "/status", headers=admin)).json()
        return next(r["notificationStatus"] for r in status["recipients"] if r["userId"] == "a")

    assert await status_of_a() == "queued"
    fake = Mock(send=AsyncMock(return_value=Delivery()))

    async def send():
        return await delivery.deliver_one(fake)

    assert sorted(await asyncio.gather(send(), send())) == [False, True]
    assert fake.send.await_count == 1 and await status_of_a() == "sent"
    assert fake.send.await_args.args[0] == FIRST
    assert fake.send.await_args.args[2:] == ("alert", UUID(alert.split("/")[-1]))
    assert (await client.post(alert + "/read", headers=first)).is_success
    res = (await client.post(alert + "/remind", headers=admin)).json()
    assert res["targetCount"] == res["noDestination"] == 2 and res["queued"] == 0
    assert not await send()
    assert (await client.post(alert + "/updates", headers=admin, json={"body": "Latest"})).is_success
    assert await send()
    reminder = (await client.post(alert + "/remind", headers=admin)).json()
    assert reminder["targetCount"] == 3 and reminder["queued"] == 1 and reminder["noDestination"] == 2
    assert (await client.post(alert + "/read", headers=first)).is_success
    assert not await send() and await status_of_a() == "cancelled"

    # Failed delivery is delayed and retried under the same delivery ID.
    alert = await publish()
    fake.send.return_value = Delivery("HTTP503", retry_after=900)
    assert await send() and not await send() and await status_of_a() == "queued"
    previous = fake.send.await_args
    await pool.execute("update notification_outbox set next_attempt_at=now() where status='queued'")
    fake.send.return_value = Delivery("HTTP410", invalid_device=True)
    assert await send() and previous == fake.send.await_args and await status_of_a() == "failed"
    assert await pool.fetchval("select count(*) from pocket_push_devices") == 0
    fake.send.return_value = Delivery()

    # Old notifications never go to a different user of a shared phone.
    await register(first, FIRST)
    alert = await publish()
    await register(other, FIRST)
    count = fake.send.await_count
    assert not await send() and fake.send.await_count == count and await status_of_a() == "cancelled"
    assert (await client.delete(REGISTER, headers=other)).is_success
    assert not await pool.fetchval("select count(*) from pocket_push_devices")
    await register(first, FIRST)
    await register(first, SECOND)
    # Explicit logout on a stale session must not discard the current device.
    old, first = first, await login("a")
    await register(first, SECOND)
    assert (await client.post("/api/logout", headers=old)).is_success
    assert await pool.fetchval("select device_token from pocket_push_devices") == SECOND

    group = (
        await client.post("/api/groups", headers=other, json={"name": "Group", "memberIds": ["a"]})
    ).json()["group"]
    group_path = "/api/groups/" + group["id"]

    async def chat(identifier):
        r = await client.post(
            group_path + "/messages",
            headers=other,
            json={"body": "Private message", "clientMessageId": identifier},
        )
        assert r.status_code == 200, r.text

    await chat("one")
    await chat("one")
    assert await send() and not await send()
    assert fake.send.await_args.args[2:] == ("chat", UUID(group["id"]))
    await chat("two")
    assert (await client.post(group_path + "/leave", headers=first)).is_success
    assert not await send()
    assert (await client.post("/api/logout", headers=first)).is_success
    assert not await pool.fetchval("select count(*) from pocket_push_devices")
    assert (await client.delete(REGISTER, headers=first)).status_code == 401

    # An expired login still receives a generic alert, until permission is revoked.
    await register(await login("a"), FIRST)
    await pool.execute("delete from pocket_sessions where user_id='a'")
    await publish()
    assert await send()
    alert = await publish()
    assert (await client.delete(REGISTER, headers=await login("a"))).is_success
    assert not await send() and await status_of_a() == "cancelled"

    # Manual suspension and SCIM deprovisioning each revoke pending jobs and registrations.
    await register(await login("a"), FIRST)
    await register(other, SECOND)
    await publish()
    assert (await client.patch("/api/admin/users/a", headers=admin, json={"suspended": True})).is_success
    assert (await client.delete("/scim/v2/Users/b", headers={"authorization": "Bearer test"})).is_success
    assert not await pool.fetchval("select count(*) from pocket_push_devices")
    assert not await send()
