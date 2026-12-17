from collections.abc import Mapping
from typing import Any
from uuid import UUID

from asyncpg import Connection, Record

from ...platform.errors import HttpError

Row = Mapping[str, Any] | Record


GROUP_SUMMARY = """select g.id, g.name, g.created_at,
  (select count(*) from chat_messages msg where msg.group_id = g.id and msg.created_at >= mem.joined_at
    and msg.id > mem.last_read_id and msg.author_id <> $1) as unread_count,
  latest.id as last_id, latest.body as last_body, latest.created_at as last_created_at,
  latest.author_id as last_author_id, latest.author as last_author
  from chat_groups g join chat_members mem on mem.group_id = g.id and mem.user_id = $1 and mem.left_at is null
  left join lateral (select msg.*, u.name as author from chat_messages msg join users u on u.id = msg.author_id
    where msg.group_id = g.id and msg.created_at >= mem.joined_at order by msg.id desc limit 1) latest on true"""


def as_message(row: Row) -> dict:
    return {
        "id": str(row["id"]),
        "body": row["body"],
        "createdAt": row["created_at"],
        "authorId": row["author_id"],
        "author": row["author"],
    }


def as_group(row: Record) -> dict:
    last_message = None
    if row["last_id"]:
        last_message = as_message(
            {
                "id": row["last_id"],
                "body": row["last_body"],
                "created_at": row["last_created_at"],
                "author_id": row["last_author_id"],
                "author": row["last_author"],
            }
        )
    return {
        "id": str(row["id"]),
        "name": row["name"],
        "createdAt": row["created_at"],
        "unreadCount": row["unread_count"],
        "lastMessage": last_message,
    }


async def get_group(conn: Connection, group_id: UUID, user_id: str) -> dict:
    row = await conn.fetchrow(f"{GROUP_SUMMARY} where g.id = $2", user_id, group_id)
    if not row:
        raise HttpError(403, "このグループに参加していません。")
    return as_group(row)


async def group_member(conn: Connection, group_id: UUID, user_id: str, *, write: bool = False) -> Record:
    # Serializing changes against the group makes authorization and writes consistent.
    lock = "update" if write else "share"
    group = await conn.fetchval(f"select id from chat_groups where id = $1 for {lock}", group_id)
    if not group:
        raise HttpError(404, "グループが見つかりません。")
    member = await conn.fetchrow(
        "select * from chat_members where group_id = $1 and user_id = $2 and left_at is null",
        group_id,
        user_id,
    )
    if not member:
        raise HttpError(403, "このグループに参加していません。")
    return member
