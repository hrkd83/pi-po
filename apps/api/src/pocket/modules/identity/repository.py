from collections.abc import Mapping
from typing import Any

from asyncpg import Connection, Record

from ...platform.errors import HttpError
from ..notifications import repository as outbox

Row = Mapping[str, Any] | Record


def public_user(row: Row) -> dict:
    return {
        "id": row["id"],
        "name": row["name"],
        "email": row["email"],
        "role": row["role"],
        "department": row["department"] or "",
        "title": row["job_title"] or "",
        "directoryActive": row["directory_active"],
        "suspended": row["suspended"],
        "active": row["directory_active"] and not row["suspended"] and not row["scim_deleted_at"],
    }


async def audit(
    conn: Connection,
    actor_id: str | None,
    action: str,
    entity_type: str,
    entity_id: str,
    metadata: dict | None = None,
) -> None:
    await conn.execute(
        """insert into audit_events (actor_id, action, entity_type, entity_id, metadata)
        values ($1, $2, $3, $4, $5::jsonb)""",
        actor_id,
        action,
        entity_type,
        entity_id,
        metadata or {},
    )


async def revoke_user_access(conn: Connection, user_id: str, *, revoke_passkeys: bool) -> None:
    """Called with the employee row locked, in the same transaction as the status change."""
    if revoke_passkeys:
        # Keep the credential ID reserved. Reprovisioning the same employee must
        # never turn a retired authenticator back into a valid login method.
        await conn.execute(
            """update pocket_passkeys set revoked_at = clock_timestamp(), public_key = null
            where user_id = $1 and revoked_at is null""",
            user_id,
        )
    for table, suffix in (
        ("pocket_sessions", ""),
        ("pocket_pc_tickets", ""),
        ("pocket_enrollments", " and confirmed_at is null"),
    ):
        if await conn.fetchval("select to_regclass($1::text)", table):
            await conn.execute(f"delete from {table} where user_id = $1{suffix}", user_id)
    await outbox.cancel_employee_notifications(conn, user_id)
    await conn.execute(
        """update alert_recipients set notification_status = 'cancelled'
        where user_id = $1 and notification_status in ('queued', 'not_configured', 'failed')""",
        user_id,
    )


async def ensure_members_active(conn: Connection, ids: list[str]) -> None:
    if not ids:
        return
    rows = await conn.fetch(
        """select id, directory_active, suspended, scim_deleted_at from users
        where id = any($1::text[]) order by id for share""",
        ids,
    )
    if len(rows) != len(ids) or any(
        not row["directory_active"] or row["suspended"] or row["scim_deleted_at"] for row in rows
    ):
        raise HttpError(400, "利用できない社員が含まれています。参加者を選び直してください。")
