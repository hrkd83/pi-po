from typing import Any
from uuid import uuid4

from ...platform.errors import HttpError
from ...platform.validation import member_ids, message_cursor, resource_id, text
from ..identity.repository import audit, ensure_members_active, public_user
from ..identity.service import authorized
from ..notifications import repository as outbox
from .repository import GROUP_SUMMARY, as_group, as_message, get_group, group_member


async def list_groups(identity: dict[str, str]) -> dict[str, Any]:
    async with authorized(identity) as (conn, actor):
        rows = await conn.fetch(
            f"""{GROUP_SUMMARY} where g.id in (
              select listed.id from chat_groups listed join chat_members joined on joined.group_id = listed.id
              where joined.user_id = $1 and joined.left_at is null order by listed.created_at desc, listed.id limit 200
            ) order by coalesce(latest.created_at, g.created_at) desc, g.id""",
            actor["id"],
        )
        return {"groups": [as_group(row) for row in rows]}


async def create_group(identity: dict[str, str], payload: dict[str, Any] | None = None) -> dict[str, Any]:
    async with authorized(identity) as (conn, actor):
        data = payload or {}
        name = text(data.get("name"), "グループ名", 100)
        ids = sorted(
            {actor["id"], *member_ids(data["memberIds"] if data.get("memberIds") is not None else [])}
        )
        await ensure_members_active(conn, ids)
        group_id = uuid4()
        await conn.execute(
            "insert into chat_groups (id, name, created_by) values ($1, $2, $3)", group_id, name, actor["id"]
        )
        await conn.execute(
            """insert into chat_members (group_id, user_id, role)
            select $1::uuid, id, case when id = $3 then 'admin' else 'member' end
            from unnest($2::text[]) as selected(id)""",
            group_id,
            ids,
            actor["id"],
        )
        await audit(conn, actor["id"], "group.create", "group", str(group_id), {"memberCount": len(ids)})
        return {"group": await get_group(conn, group_id, actor["id"])}


async def group_details(identity: dict[str, str], id: str) -> dict[str, Any]:
    async with authorized(identity) as (conn, actor):
        group_id = resource_id(id)
        member = await group_member(conn, group_id, actor["id"])
        rows = await conn.fetch(
            """select u.*, m.role as membership_role, m.joined_at from chat_members m
            join users u on u.id = m.user_id where m.group_id = $1 and m.left_at is null order by m.joined_at, u.id""",
            group_id,
        )
        return {
            "group": await get_group(conn, group_id, actor["id"]),
            "canManage": member["role"] == "admin",
            "members": [
                {**public_user(row), "membershipRole": row["membership_role"], "joinedAt": row["joined_at"]}
                for row in rows
            ],
        }


async def rename_group(
    identity: dict[str, str], id: str, payload: dict[str, Any] | None = None
) -> dict[str, Any]:
    async with authorized(identity) as (conn, actor):
        group_id = resource_id(id)
        member = await group_member(conn, group_id, actor["id"], write=True)
        if member["role"] != "admin":
            raise HttpError(403, "グループ管理者だけが変更できます。")
        name = text((payload or {}).get("name"), "グループ名", 100)
        await conn.execute("update chat_groups set name = $2 where id = $1", group_id, name)
        await audit(conn, actor["id"], "group.rename", "group", str(group_id))
        return {"group": await get_group(conn, group_id, actor["id"])}


async def group_messages(
    identity: dict[str, str], id: str, cursor_values: dict[str, list[str]]
) -> dict[str, Any]:
    async with authorized(identity) as (conn, actor):
        group_id = resource_id(id)
        member = await group_member(conn, group_id, actor["id"])
        if any(len(values) > 1 for values in cursor_values.values()):
            raise HttpError(400, "メッセージの位置が正しくありません。")
        before = message_cursor(next(iter(cursor_values["before"]), None))
        after = message_cursor(next(iter(cursor_values["after"]), None))
        if before and after:
            raise HttpError(400, "メッセージの取得位置は一つだけ指定してください。")
        order = "asc" if after else "desc"
        rows = await conn.fetch(
            f"""select msg.*, u.name as author from chat_messages msg join users u on u.id = msg.author_id
            where msg.group_id = $1 and msg.created_at >= $2
            and ($3::bigint is null or msg.id < $3) and ($4::bigint is null or msg.id > $4)
            order by msg.id {order} limit 100""",
            group_id,
            member["joined_at"],
            before,
            after,
        )
        if not after:
            rows.reverse()
        return {
            "messages": [as_message(row) for row in rows],
            "nextBefore": str(rows[0]["id"]) if len(rows) == 100 else None,
        }


async def send_group_message(
    identity: dict[str, str], id: str, payload: dict[str, Any] | None = None
) -> dict[str, Any]:
    async with authorized(identity) as (conn, actor):
        group_id = resource_id(id)
        data = payload or {}
        body = text(data.get("body"), "メッセージ", 4000)
        client_id = text(data.get("clientMessageId"), "送信識別子", 200)
        await group_member(conn, group_id, actor["id"], write=True)
        existing = await conn.fetchrow(
            """select msg.*, u.name as author from chat_messages msg join users u on u.id = msg.author_id
            where msg.group_id = $1 and msg.author_id = $2 and msg.client_message_id = $3""",
            group_id,
            actor["id"],
            client_id,
        )
        if existing:
            if existing["body"] != body:
                raise HttpError(409, "同じ送信識別子で異なる本文は送れません。")
            return {"message": as_message(existing)}
        message = await conn.fetchrow(
            """insert into chat_messages (group_id, author_id, body, client_message_id)
            values ($1, $2, $3, $4) returning *""",
            group_id,
            actor["id"],
            body,
            client_id,
        )
        if message is None:
            raise RuntimeError("Chat insert did not return a row")
        await conn.execute(
            "update chat_members set last_read_id = $3 where group_id = $1 and user_id = $2",
            group_id,
            actor["id"],
            message["id"],
        )
        dispatch = await outbox.enqueue_chat_message(conn, group_id, actor["id"], message["id"])
        return {
            "message": as_message({**dict(message), "author": actor["name"]}),
            "notificationStatus": dispatch.status,
        }


async def mark_group_read(
    identity: dict[str, str], id: str, payload: dict[str, Any] | None = None
) -> dict[str, Any]:
    async with authorized(identity) as (conn, actor):
        group_id = resource_id(id)
        data = payload or {}
        message_id = data.get("messageId")
        if type(message_id) is int or (type(message_id) is float and message_id.is_integer()):
            message_id = str(int(message_id))
        if "messageId" in data and message_id is None:
            raise HttpError(400, "メッセージの位置が正しくありません。")
        cursor = message_cursor(message_id)
        if cursor is None:
            raise HttpError(400, "既読にするメッセージを指定してください。")
        member = await group_member(conn, group_id, actor["id"], write=True)
        exists = await conn.fetchval(
            "select id from chat_messages where id = $1 and group_id = $2 and created_at >= $3",
            cursor,
            group_id,
            member["joined_at"],
        )
        if not exists:
            raise HttpError(400, "既読にするメッセージが見つかりません。")
        await conn.execute(
            "update chat_members set last_read_id = greatest(last_read_id, $3::bigint) where group_id = $1 and user_id = $2",
            group_id,
            actor["id"],
            cursor,
        )
        return {"ok": True}


async def replace_group_members(
    identity: dict[str, str], id: str, payload: dict[str, Any] | None = None
) -> dict[str, Any]:
    async with authorized(identity) as (conn, actor):
        group_id = resource_id(id)
        ids = member_ids((payload or {}).get("memberIds"))
        if actor["id"] not in ids:
            raise HttpError(400, "自分を外す場合はグループから退出してください。")
        await ensure_members_active(conn, ids)
        member = await group_member(conn, group_id, actor["id"], write=True)
        if member["role"] != "admin":
            raise HttpError(403, "グループ管理者だけが参加者を変更できます。")
        removed = await conn.fetch(
            """update chat_members set left_at = clock_timestamp()
            where group_id = $1 and left_at is null and not (user_id = any($2::text[])) returning user_id""",
            group_id,
            ids,
        )
        await conn.execute(
            """insert into chat_members (group_id, user_id) select $1::uuid, unnest($2::text[])
            on conflict (group_id, user_id) do update set
              joined_at = case when chat_members.left_at is null then chat_members.joined_at else clock_timestamp() end,
              last_read_id = case when chat_members.left_at is null then chat_members.last_read_id else 0 end,
              role = case when chat_members.left_at is null then chat_members.role else 'member' end,
              left_at = null""",
            group_id,
            ids,
        )
        if removed:
            await outbox.cancel_removed_member_notifications(
                conn, group_id, [row["user_id"] for row in removed]
            )
        await audit(conn, actor["id"], "group.members", "group", str(group_id), {"memberIds": ids})
        return {"group": await get_group(conn, group_id, actor["id"])}


async def leave_group(identity: dict[str, str], id: str) -> dict[str, Any]:
    async with authorized(identity) as (conn, actor):
        group_id = resource_id(id)
        member = await group_member(conn, group_id, actor["id"], write=True)
        await conn.execute(
            "update chat_members set left_at = clock_timestamp() where group_id = $1 and user_id = $2",
            group_id,
            actor["id"],
        )
        if member["role"] == "admin":
            another_admin = await conn.fetchval(
                """select exists (select 1 from chat_members m join users u on u.id = m.user_id
                where m.group_id = $1 and m.left_at is null and m.role = 'admin' and u.directory_active and not u.suspended)""",
                group_id,
            )
            if not another_admin:
                await conn.execute(
                    """update chat_members set role = 'admin' where group_id = $1 and user_id = (
                      select m.user_id from chat_members m join users u on u.id = m.user_id
                      where m.group_id = $1 and m.left_at is null and u.directory_active and not u.suspended
                      order by m.joined_at, m.user_id limit 1)""",
                    group_id,
                )
        await outbox.cancel_group_notifications(conn, group_id, actor["id"])
        await audit(conn, actor["id"], "group.leave", "group", str(group_id))
        return {"ok": True}
