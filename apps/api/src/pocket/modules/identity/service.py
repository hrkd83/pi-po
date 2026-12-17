from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

from asyncpg import Connection, Record

from ...platform.db import transaction
from ...platform.errors import HttpError
from .repository import audit, public_user, revoke_user_access


@asynccontextmanager
async def authorized(
    identity: dict[str, str], *, admin: bool = False, lifecycle: bool = False
) -> AsyncIterator[tuple[Connection, Record]]:
    async with transaction() as conn:
        # Keep suspension and revocation atomic relative to other business writes.
        if lifecycle:
            await conn.execute("select pg_advisory_xact_lock(184803, 1)")
        else:
            await conn.execute("select pg_advisory_xact_lock_shared(184803, 1)")
        actor = await conn.fetchrow("select * from users where id = $1 for share", identity["id"])
        if not actor or not actor["directory_active"] or actor["suspended"] or actor["scim_deleted_at"]:
            raise HttpError(403, "このアカウントは利用できません。")
        if admin and actor["role"] != "admin":
            raise HttpError(403, "担当者の権限が必要です。")
        yield conn, actor


async def directory(identity: dict[str, str], searches: list[str]) -> dict[str, Any]:
    async with authorized(identity) as (conn, _actor):
        q = searches[0].strip()[:100] if len(searches) == 1 else ""
        rows = await conn.fetch(
            """select * from users where directory_active and not suspended and scim_deleted_at is null
            and ($1 = '' or name ilike '%' || $1 || '%' or department ilike '%' || $1 || '%')
            order by name, id limit 500""",
            q,
        )
        return {"users": [public_user(row) for row in rows]}


async def admin_users(identity: dict[str, str]) -> dict[str, Any]:
    async with authorized(identity, admin=True) as (conn, _actor):
        rows = await conn.fetch(
            """select *, count(*) filter (where directory_active and not suspended and scim_deleted_at is null)
            over () as active_count from users order by name, id limit 1000"""
        )
        return {
            "users": [public_user(row) for row in rows],
            "activeCount": rows[0]["active_count"] if rows else 0,
        }


async def set_user_suspension(
    identity: dict[str, str], id: str, payload: dict[str, Any] | None = None
) -> dict[str, Any]:
    async with authorized(identity, admin=True, lifecycle=True) as (conn, actor):
        suspended = (payload or {}).get("suspended")
        if type(suspended) is not bool:
            raise HttpError(400, "停止状態を指定してください。")
        if id == actor["id"] and suspended:
            raise HttpError(400, "自分自身は停止できません。")
        target = await conn.fetchrow("select * from users where id = $1 for update", id)
        if not target:
            raise HttpError(404, "社員が見つかりません。")
        if suspended and target["role"] == "admin" and target["directory_active"] and not target["suspended"]:
            admins = await conn.fetchval(
                """select count(*) from users
                where role = 'admin' and directory_active and not suspended and scim_deleted_at is null""",
            )
            if admins is None or admins < 2:
                raise HttpError(409, "最後の担当者は停止できません。")
        changed = await conn.fetchrow(
            "update users set suspended = $2, updated_at = clock_timestamp() where id = $1 returning *",
            id,
            suspended,
        )
        if changed is None:
            raise RuntimeError("Locked employee disappeared during suspension")
        if suspended:
            await revoke_user_access(conn, id, revoke_passkeys=False)
        await audit(conn, actor["id"], "user.suspend" if suspended else "user.unsuspend", "user", id)
        return {"user": public_user(changed)}
