"""One-shot bootstrap for the isolated pilot migration job. No HTTP entry point."""

import hashlib
import hmac
import os
import re
import secrets
from base64 import b64encode
from dataclasses import dataclass
from uuid import UUID

from asyncpg import Connection
from pydantic import SecretStr

from .modules.identity import scim
from .modules.identity.repository import audit
from .platform import config, db

USER_ID = "scim-pilot-operator"
USER_NAME = "operator@pocket.invalid"


@dataclass(frozen=True)
class Pilot:
    operator: str
    password: SecretStr | None


def requested_pilot() -> Pilot | None:
    # Read these only in the migration process, never from a development .env.
    operator = os.getenv("POCKET_PILOT_OPERATOR_ID", "").strip().lower()
    password = os.getenv("POCKET_PILOT_RUNTIME_PASSWORD")
    if not operator and not password:
        return None
    tenant = os.getenv("ENTRA_TENANT_ID", "").strip().lower()
    if config.settings.demo_mode:
        raise ValueError("Pilot bootstrap cannot run in demo mode")
    if (
        not config.GUID.fullmatch(operator)
        or not config.GUID.fullmatch(tenant)
        or tenant != config.settings.entra_tenant_id
        or not UUID(operator).int
        or not UUID(tenant).int
        or operator == tenant
    ):
        raise ValueError("Pilot bootstrap requires distinct Entra tenant and operator GUIDs")
    if password is not None and not re.fullmatch(r"[A-Za-z0-9_-]{32,256}", password):
        raise ValueError("Use a generated URL-safe pilot runtime password (32–256 characters)")
    return Pilot(operator, SecretStr(password) if password else None)


async def seed_operator(conn: Connection, tenant: str, operator: str) -> None:
    # Lock inserts as well as SCIM changes. A retry must never reactivate an account.
    await conn.execute("lock table users in share row exclusive mode")
    rows = await conn.fetch("select * from users limit 2")
    if rows:
        row = rows[0]
        if (
            len(rows) == 1
            and row["id"] == USER_ID
            and row["tenant_id"] == tenant
            and row["external_id"] == operator
            and row["scim_user_name"] == USER_NAME
            and row["directory_active"]
            and not row["suspended"]
            and row["scim_deleted_at"] is None
        ):
            return
        raise RuntimeError("Pilot bootstrap requires an empty directory or the same active pilot operator")
    item = scim.profile(
        {"userName": USER_NAME, "displayName": "IT担当者", "externalId": operator, "active": True}
    )
    await scim.insert_profile(conn, USER_ID, tenant, item)
    await audit(conn, None, "pilot.operator.create", "user", USER_ID)


def scram_verifier(password: SecretStr) -> str:
    # PostgreSQL's CREATE ROLE doesn't accept bind parameters. Keep the clear
    # password out of statements and server logs. The input is restricted to ASCII.
    iterations = 32768
    salt = secrets.token_bytes(16)
    key = hashlib.pbkdf2_hmac("sha256", password.get_secret_value().encode("ascii"), salt, iterations)
    stored = hashlib.sha256(hmac.digest(key, b"Client Key", "sha256")).digest()
    server = hmac.digest(key, b"Server Key", "sha256")
    return (
        f"SCRAM-SHA-256${iterations}:{b64encode(salt).decode()}"
        f"${b64encode(stored).decode()}:{b64encode(server).decode()}"
    )


async def prepare_runtime(conn: Connection, password: SecretStr) -> None:
    # Roles are server-wide. Never reuse, alter, or rotate an unrelated login.
    existing = await conn.fetchval(
        """select rolcanlogin and not (rolsuper or rolcreatedb or rolcreaterole or rolreplication or rolbypassrls)
           and not exists (select from pg_auth_members where member = r.oid)
           and exists (select from audit_events where action = 'pilot.runtime.create'
                       and entity_type = 'role' and entity_id = r.oid::text)
           from pg_roles r where rolname = 'pocket_runtime'"""
    )
    if existing is False:
        raise RuntimeError("Refusing to reuse an unrelated or privileged pocket_runtime role")
    if existing is None:
        await conn.execute("select set_config('pocket.pilot_verifier', $1, true)", scram_verifier(password))
        await conn.execute("""
            do $$ begin
                execute format('create role pocket_runtime login noinherit password %L',
                               current_setting('pocket.pilot_verifier'));
            end $$;
        """)
        oid = await conn.fetchval("select oid::text from pg_roles where rolname = 'pocket_runtime'")
        if not oid:
            raise RuntimeError("Pilot runtime role was not created")
        await audit(conn, None, "pilot.runtime.create", "role", oid)

    # Explicit allowlist. Identity columns use GENERATED ALWAYS and need no sequence grants.
    # SELECT FOR SHARE needs an UPDATE grant on at least one column of each ticket table.
    await conn.execute("""
        do $$ begin
            execute format('grant connect on database %I to pocket_runtime', current_database());
            execute format('grant usage on schema %I to pocket_runtime', current_schema());
        end $$;
        grant select, insert, update on users, emergency_alerts, alert_recipients, alert_answers,
            chat_groups, chat_members, notification_outbox, pocket_passkeys to pocket_runtime;
        grant select, insert on incident_updates, chat_messages, pocket_user_handles to pocket_runtime;
        grant select, insert, delete on pocket_sessions, pocket_pc_tickets, pocket_oidc_requests,
            pocket_auth_challenges to pocket_runtime;
        grant update (expires_at) on pocket_sessions, pocket_pc_tickets to pocket_runtime;
        grant select, insert, update, delete on pocket_enrollments, pocket_push_devices to pocket_runtime;
        grant insert on audit_events to pocket_runtime;
    """)


async def bootstrap(pilot: Pilot) -> None:
    await db.open_pool()
    try:
        async with scim.directory_transaction(write=True) as (conn, tenant):
            await seed_operator(conn, tenant, pilot.operator)
            if pilot.password:
                await prepare_runtime(conn, pilot.password)
    finally:
        await db.close_pool()
