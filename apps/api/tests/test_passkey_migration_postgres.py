"""Check legacy SCIM event replay separately from new API lifecycle events."""

import asyncio
import os
from urllib.parse import urlsplit
from uuid import uuid4

import asyncpg
import pytest
from alembic import command
from alembic.config import Config
from pydantic import SecretStr

from pocket.platform import config


def test_revoke_legacy_keys(monkeypatch):
    dsn = os.environ.get("POCKET_TEST_DATABASE_URL")
    if not dsn:
        pytest.skip("Set POCKET_TEST_DATABASE_URL to a disposable local PostgreSQL database")
    assert urlsplit(dsn).hostname in ("127.0.0.1", "::1", "localhost")
    schema = "history_" + uuid4().hex
    scoped = dsn + ("&" if "?" in dsn else "?") + "search_path=" + schema
    settings = config.Settings(database_url=SecretStr(scoped), demo_mode=False)
    monkeypatch.setattr(config, "settings", settings)
    migration = Config()
    migration.set_main_option("script_location", str(config.BACKEND_DIR / "migrations"))

    async def sql(statement):
        conn = await asyncpg.connect(scoped)
        try:
            return await conn.fetch(statement)
        finally:
            await conn.close()

    asyncio.run(sql(f"create schema {schema}"))
    try:
        command.upgrade(migration, "0002_apns")
        asyncio.run(sql("""
            insert into users (id, name, email, directory_active, suspended, scim_deleted_at)
            select x, x, x || '@example.test', x <> 'inactive', x = 'manual',
                   case when x = 'deleted' then now() end
            from unnest(array['active','inactive','deleted','manual','restored','rehired']) x
        """))
        asyncio.run(sql("""
            insert into audit_events (action,entity_type,entity_id,metadata,created_at) values
              ('scim.user.patch','user','restored','{"directoryActive":false}', now() - interval '1 day'),
              ('scim.user.delete','user','rehired','{}', now() - interval '1 day'),
              ('scim.user.replace','user','active','{"directoryActive":true}', now())
        """))
        asyncio.run(sql("""
            insert into pocket_passkeys (id,user_id,public_key,counter,created_at)
            select id, id, 'old'::bytea, 0, now() - interval '2 days' from users
            union all select 'fresh', 'rehired', 'new'::bytea, 0, now()
        """))
        asyncio.run(sql("""
            insert into pocket_sessions (token_hash,user_id,expires_at)
            select id,id,now() + interval '1 hour' from users where directory_active and not suspended
        """))
        command.upgrade(migration, "head")
        command.upgrade(migration, "head")
        keys = asyncio.run(sql("""
            select id, revoked_at is not null and public_key is null as retired from pocket_passkeys
        """))
        assert {k["id"] for k in keys if k["retired"]} == {"inactive", "deleted", "restored", "rehired"}
        assert {k["id"] for k in keys if not k["retired"]} == {"active", "manual", "fresh"}
        sessions = asyncio.run(sql("select user_id from pocket_sessions"))
        assert [s["user_id"] for s in sessions] == ["active"]
    finally:
        asyncio.run(sql(f"drop schema {schema} cascade"))
