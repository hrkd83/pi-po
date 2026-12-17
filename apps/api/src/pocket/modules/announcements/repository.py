from uuid import UUID

from asyncpg import Connection, Record

from ...platform.errors import HttpError

INCIDENT_TIMELINE = """coalesce((
  select jsonb_agg(jsonb_build_object('id', entry.id::text, 'body', entry.body, 'status', entry.status,
    'nextUpdateAt', entry.next_update_at, 'createdAt', entry.created_at, 'author', author.name) order by entry.id)
  from incident_updates entry join users author on author.id = entry.author_id where entry.alert_id = a.id
), '[]'::jsonb) as updates"""


ALERT_SELECT = f"""select a.*, u.name as author,
  count_recipients.recipient_count, count_recipients.read_count,
  (select count(*) from alert_answers ans where ans.alert_id = a.id) as answered_count,
  {INCIDENT_TIMELINE}
  from emergency_alerts a join users u on u.id = a.author_id
  cross join lateral (select count(*) as recipient_count, count(r.read_at) as read_count
    from alert_recipients r where r.alert_id = a.id) as count_recipients"""


EMPLOYEE_ALERT_SELECT = f"""select a.*, u.name as author, ans.choice as answer, r.read_at, {INCIDENT_TIMELINE}
  from emergency_alerts a join users u on u.id = a.author_id
  join alert_recipients r on r.alert_id = a.id and r.user_id = $1
  left join alert_answers ans on ans.alert_id = a.id and ans.user_id = $1"""


NOTICE_ORDER = """order by (a.kind = 'incident' and a.status <> 'resolved') desc,
  coalesce(a.updated_at, a.created_at) desc, a.id desc limit 100"""


def as_alert(row: Record) -> dict:
    result = {
        "id": str(row["id"]),
        "title": row["title"],
        "body": row["body"],
        "choices": row["choices"],
        "createdAt": row["created_at"],
        "deadline": row["deadline"],
        "answer": row.get("answer"),
        "author": row["author"],
        "kind": row["kind"],
        "status": row["status"],
        "impact": row["impact"],
        "workaround": row["workaround"],
        "nextUpdateAt": row["next_update_at"],
        "updatedAt": row["updated_at"] or row["created_at"],
        "updates": row["updates"],
        "readAt": row.get("read_at"),
    }
    if "recipient_count" in row:
        result.update(
            {
                "recipientCount": row["recipient_count"],
                "answeredCount": row["answered_count"],
                "unansweredCount": row["recipient_count"] - row["answered_count"],
                "readCount": row["read_count"],
                "unreadCount": row["recipient_count"] - row["read_count"],
            }
        )
    return result


async def get_alert(conn: Connection, alert_id: UUID) -> dict:
    row = await conn.fetchrow(f"{ALERT_SELECT} where a.id = $1", alert_id)
    if not row:
        raise HttpError(404, "お知らせが見つかりません。")
    return as_alert(row)
