"""Postgres integration needs a disposable, loopback-only pocket_pilot_test cluster."""

import asyncio
import os
import secrets
from urllib.parse import urlsplit
from uuid import uuid4

import asyncpg
import pytest
from pydantic import SecretStr

from pocket import migrate, pilot
from pocket.modules.identity import scim
from pocket.platform import config, db

OPERATOR = "POCKET_PILOT_OPERATOR_ID"
PASSWORD = "POCKET_PILOT_RUNTIME_PASSWORD"


def test_pilot_requires_explicit_valid_ids_and_no_demo(monkeypatch):
    tenant, operator = str(uuid4()), str(uuid4())
    settings = config.Settings(entra_tenant_id=tenant, demo_mode=False)
    monkeypatch.setattr(config, "settings", settings)
    monkeypatch.delenv(OPERATOR, raising=False)
    monkeypatch.delenv(PASSWORD, raising=False)
    monkeypatch.setenv("ENTRA_TENANT_ID", tenant)
    assert pilot.requested_pilot() is None
    monkeypatch.setenv(PASSWORD, secrets.token_urlsafe(36))
    with pytest.raises(ValueError):
        pilot.requested_pilot()
    for value in ("invalid", tenant, "00000000-0000-0000-0000-000000000000", operator + "," + str(uuid4())):
        monkeypatch.setenv(OPERATOR, value)
        with pytest.raises(ValueError):
            pilot.requested_pilot()
    monkeypatch.setenv(OPERATOR, operator.upper())
    selected = pilot.requested_pilot()
    assert selected and selected.operator == operator
    assert os.environ[PASSWORD] not in repr(selected)
    monkeypatch.setenv(PASSWORD, "bad-password")
    with pytest.raises(ValueError, match="URL-safe"):
        pilot.requested_pilot()
    monkeypatch.delenv(PASSWORD)
    monkeypatch.delenv("ENTRA_TENANT_ID")
    with pytest.raises(ValueError):
        pilot.requested_pilot()
    monkeypatch.setenv("ENTRA_TENANT_ID", tenant)
    monkeypatch.setattr(config, "settings", settings.model_copy(update={"demo_mode": True}))
    with pytest.raises(ValueError, match="demo"):
        pilot.requested_pilot()


def test_disposable_pilot_postgres(monkeypatch, capsys):
    dsn = os.environ.get("POCKET_PILOT_TEST_DATABASE_URL")
    if not dsn:
        pytest.skip("Set POCKET_PILOT_TEST_DATABASE_URL to a fresh loopback-only test cluster")
    assert urlsplit(dsn).hostname == "127.0.0.1" and urlsplit(dsn).path == "/pocket_pilot_test"
    tenant, operator = str(uuid4()), str(uuid4())
    password = secrets.token_urlsafe(36)
    settings = config.Settings(database_url=SecretStr(dsn), demo_mode=False, entra_tenant_id=tenant)
    for module in (config, db, scim):
        monkeypatch.setattr(module, "settings", settings)
    monkeypatch.setenv("ENTRA_TENANT_ID", tenant)
    monkeypatch.delenv(OPERATOR, raising=False)
    monkeypatch.delenv(PASSWORD, raising=False)

    async def query(sql):
        conn = await asyncpg.connect(dsn)
        try:
            return await conn.fetchval(sql)
        finally:
            await conn.close()

    def sql(statement):
        return asyncio.run(query(statement))

    assert sql("select to_regclass('users')") is None
    assert not sql("select exists(select from pg_roles where rolname='pocket_runtime')")
    migrate.migrate()
    assert sql("select count(*) from users") == 0
    monkeypatch.setenv(OPERATOR, operator)
    monkeypatch.setenv(PASSWORD, password)
    sql("create role pocket_runtime nologin")
    with pytest.raises(RuntimeError, match="unrelated"):
        migrate.migrate()
    assert sql("select count(*) from users") == 0
    assert sql("select count(*) from audit_events") == 0
    sql("drop role pocket_runtime")

    monkeypatch.delenv(PASSWORD)
    migrate.migrate()
    assert not sql("select exists(select from pg_roles where rolname='pocket_runtime')")
    monkeypatch.setenv(PASSWORD, password)
    migrate.migrate()
    migrate.migrate()
    assert sql("select count(*) from users") == 1
    assert sql("select count(*) from audit_events") == 2
    assert sql("select external_id from users") == operator
    assert sql("select tenant_id from users") == tenant
    assert sql("select scim_user_name from users") == "operator@pocket.invalid"
    assert sql("select name from users") == "IT担当者"
    assert sql("select role from users") == "employee"
    assert password not in sql("select string_agg(metadata::text, '') from audit_events")
    assert sql("select rolpassword like 'SCRAM-SHA-256$%' from pg_authid where rolname='pocket_runtime'")

    async def check_runtime():
        conn = await asyncpg.connect(dsn, user="pocket_runtime", password=password)
        try:
            assert await conn.fetchval("select current_user") == "pocket_runtime"
            await conn.execute("select * from pocket_pc_tickets for share")
            await conn.execute("select * from pocket_sessions for share")
            await conn.execute("select * from notification_outbox for update skip locked")
            await conn.execute(
                "insert into audit_events(action, entity_type, entity_id) values ('a','b','c')"
            )
            for statement in (
                "select * from audit_events",
                "update audit_events set action = 'changed'",
                "select * from alembic_version",
                "delete from users",
                "create table unrelated(id integer)",
                "drop table pocket_sessions",
            ):
                with pytest.raises(asyncpg.InsufficientPrivilegeError):
                    await conn.execute(statement)
        finally:
            await conn.close()

    asyncio.run(check_runtime())
    monkeypatch.setenv(OPERATOR, str(uuid4()))
    with pytest.raises(RuntimeError, match="empty directory"):
        migrate.migrate()
    monkeypatch.setenv(OPERATOR, operator)
    sql("update users set suspended=true")
    with pytest.raises(RuntimeError, match="empty directory"):
        migrate.migrate()
    assert sql("select suspended from users")
    sql("update users set suspended=false")
    sql("insert into users(id,name,email) values ('other','other','other@pocket.invalid')")
    with pytest.raises(RuntimeError, match="empty directory"):
        migrate.migrate()
    assert sql("select count(*) from users") == 2
    logs = capsys.readouterr()
    assert password not in logs.out + logs.err and operator not in logs.out + logs.err
