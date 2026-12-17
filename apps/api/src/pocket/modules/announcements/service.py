from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

from ...platform.errors import HttpError
from ...platform.validation import (
    member_ids,
    option,
    optional_future_date,
    optional_text,
    parse_date,
    resource_id,
    text,
)
from ..identity.repository import audit, ensure_members_active
from ..identity.service import authorized
from ..notifications import repository as outbox
from .repository import ALERT_SELECT, EMPLOYEE_ALERT_SELECT, NOTICE_ORDER, as_alert, get_alert

NOTICE_KINDS = ("incident", "update", "feature")


INCIDENT_STATUSES = ("investigating", "identified", "monitoring", "resolved")


def legacy_choices(value: Any) -> list[str]:
    if not isinstance(value, list) or not 2 <= len(value) <= 8:
        raise HttpError(400, "回答の選択肢を2〜8個指定してください。")
    choices = [text(choice, "選択肢", 100) for choice in value]
    if len(set(choices)) != len(choices):
        raise HttpError(400, "同じ選択肢を重複させないでください。")
    return choices


async def employee_alerts(identity: dict[str, str]) -> dict[str, Any]:
    async with authorized(identity) as (conn, actor):
        rows = await conn.fetch(f"{EMPLOYEE_ALERT_SELECT} {NOTICE_ORDER}", actor["id"])
        return {"alerts": [as_alert(row) for row in rows]}


async def admin_alerts(identity: dict[str, str]) -> dict[str, Any]:
    async with authorized(identity, admin=True) as (conn, _actor):
        rows = await conn.fetch(f"{ALERT_SELECT} {NOTICE_ORDER}")
        return {"alerts": [as_alert(row) for row in rows]}


async def publish_alert(identity: dict[str, str], payload: dict[str, Any] | None = None) -> dict[str, Any]:
    async with authorized(identity, admin=True) as (conn, actor):
        data = payload or {}
        title = text(data.get("title"), "件名", 160)
        body = text(data.get("body"), "本文", 10000)
        kind = option("update" if data.get("kind") is None else data["kind"], NOTICE_KINDS, "お知らせ種別")
        legacy = "kind" not in data and "choices" in data
        choices = legacy_choices(data["choices"]) if legacy else []
        deadline = optional_future_date(data.get("deadline"), "回答期限") if legacy else None
        status = None
        impact = None
        workaround = None
        next_update = None
        if kind == "incident":
            status = option(
                "investigating" if data.get("status") is None else data["status"],
                INCIDENT_STATUSES,
                "障害の状況",
            )
            impact = optional_text(data.get("impact"), "業務への影響", 1000)
            workaround = optional_text(data.get("workaround"), "回避策", 1000)
            if status != "resolved":
                next_update = optional_future_date(data.get("nextUpdateAt"), "次回更新予定")
        if legacy and "recipientIds" in data:
            ids = member_ids(data["recipientIds"])
            await ensure_members_active(conn, ids)
        else:
            users = await conn.fetch(
                """select id from users where directory_active and not suspended
                and scim_deleted_at is null order by id for share""",
            )
            ids = [row["id"] for row in users]
        if not ids:
            raise HttpError(400, "公開対象の社員が見つかりません。")
        alert_id = uuid4()
        await conn.execute(
            """insert into emergency_alerts
            (id, title, body, choices, author_id, deadline, kind, status, impact, workaround, next_update_at)
            values ($1, $2, $3, $4::text[], $5, $6, $7, $8, $9, $10, $11)""",
            alert_id,
            title,
            body,
            choices,
            actor["id"],
            deadline,
            kind,
            status,
            impact,
            workaround,
            next_update,
        )
        await conn.execute(
            "insert into alert_recipients (alert_id, user_id) select $1::uuid, unnest($2::text[])",
            alert_id,
            ids,
        )
        dispatch = await outbox.enqueue_announcement(conn, alert_id, ids)
        await audit(
            conn,
            actor["id"],
            "alert.create",
            "alert",
            str(alert_id),
            {"kind": kind, "recipientCount": len(ids)},
        )
        return {"alert": await get_alert(conn, alert_id), "notificationStatus": dispatch.status}


async def post_incident_update(
    identity: dict[str, str], id: str, payload: dict[str, Any] | None = None
) -> dict[str, Any]:
    async with authorized(identity, admin=True) as (conn, actor):
        alert_id = resource_id(id)
        data = payload or {}
        body = text(data.get("body"), "続報", 10000)
        alert = await conn.fetchrow(
            "select kind, status, next_update_at from emergency_alerts where id = $1 for update",
            alert_id,
        )
        if not alert:
            raise HttpError(404, "お知らせが見つかりません。")
        if alert["kind"] != "incident":
            raise HttpError(409, "障害情報に続報を追加できます。")
        status = (
            option(data["status"], INCIDENT_STATUSES, "障害の状況") if "status" in data else alert["status"]
        )
        next_update = None
        if status != "resolved":
            next_update = (
                optional_future_date(data["nextUpdateAt"], "次回更新予定")
                if "nextUpdateAt" in data
                else alert["next_update_at"]
            )
        updated_at = await conn.fetchval(
            """update emergency_alerts set status = $2, next_update_at = $3,
            updated_at = greatest(date_trunc('milliseconds', clock_timestamp()),
                date_trunc('milliseconds', coalesce(updated_at, created_at)) + interval '1 millisecond')
            where id = $1 returning updated_at""",
            alert_id,
            status,
            next_update,
        )
        entry_id = await conn.fetchval(
            """insert into incident_updates (alert_id, author_id, body, status, next_update_at, created_at)
            values ($1, $2, $3, $4, $5, $6) returning id""",
            alert_id,
            actor["id"],
            body,
            status,
            next_update,
            updated_at,
        )
        if entry_id is None:
            raise RuntimeError("Incident update did not return its identifier")
        await conn.execute(
            "update alert_recipients set read_at = null where alert_id = $1 and read_at is not null", alert_id
        )
        dispatch = await outbox.enqueue_incident_update(conn, alert_id, entry_id)
        await audit(conn, actor["id"], "alert.update", "alert", str(alert_id), {"status": status})
        return {"alert": await get_alert(conn, alert_id), "notificationStatus": dispatch.status}


async def mark_alert_read(
    identity: dict[str, str], id: str, payload: dict[str, Any] | None = None
) -> dict[str, Any]:
    async with authorized(identity) as (conn, actor):
        alert_id = resource_id(id)
        data = payload or {}
        version = (
            parse_date(data["updatedAt"], "お知らせの更新日時が正しくありません。")
            if "updatedAt" in data
            else None
        )
        alert = await conn.fetchrow(
            """select date_trunc('milliseconds', coalesce(a.updated_at, a.created_at)) as updated_at, r.read_at
            from emergency_alerts a join alert_recipients r on a.id = r.alert_id
            where a.id = $1 and r.user_id = $2 for share of a""",
            alert_id,
            actor["id"],
        )
        if not alert:
            raise HttpError(404, "お知らせが見つかりません。")
        if (
            version is not None
            and version.replace(microsecond=version.microsecond // 1000 * 1000) != alert["updated_at"]
        ):
            return {"readAt": alert["read_at"]}
        read_at = await conn.fetchval(
            """update alert_recipients set read_at = coalesce(read_at, clock_timestamp())
            where alert_id = $1 and user_id = $2 returning read_at""",
            alert_id,
            actor["id"],
        )
        await outbox.cancel_announcement_reminders(conn, alert_id, actor["id"], by_answer=False)
        return {"readAt": read_at}


async def alert_status(identity: dict[str, str], id: str) -> dict[str, Any]:
    async with authorized(identity, admin=True) as (conn, _actor):
        alert_id = resource_id(id)
        alert = await get_alert(conn, alert_id)
        rows = await conn.fetch(
            """select r.user_id, u.name, u.directory_active, u.suspended,
            coalesce(latest.status, r.notification_status) as notification_status,
            r.read_at, ans.choice as answer, ans.answered_at
            from alert_recipients r join users u on u.id = r.user_id
            left join alert_answers ans on ans.alert_id = r.alert_id and ans.user_id = r.user_id
            left join lateral (
                select status from notification_outbox n
                where n.alert_id = r.alert_id and n.recipient_id = r.user_id order by n.id desc limit 1
            ) latest on true
            where r.alert_id = $1 order by u.name, u.id""",
            alert_id,
        )
        return {
            "alert": alert,
            "recipients": [
                {
                    "userId": row["user_id"],
                    "name": row["name"],
                    "answer": row["answer"],
                    "answeredAt": row["answered_at"],
                    "readAt": row["read_at"],
                    "notificationStatus": row["notification_status"],
                    "active": row["directory_active"] and not row["suspended"],
                }
                for row in rows
            ],
        }


async def remind_alert(
    identity: dict[str, str], id: str, payload: dict[str, Any] | None = None
) -> dict[str, Any]:
    async with authorized(identity, admin=True) as (conn, actor):
        alert_id = resource_id(id)
        alert = await conn.fetchrow(
            "select choices, deadline from emergency_alerts where id = $1 for update", alert_id
        )
        if not alert:
            raise HttpError(404, "お知らせが見つかりません。")
        by_answer = (payload or {}).get("basis") != "read" and bool(alert["choices"])
        if by_answer and alert["deadline"] and alert["deadline"] <= datetime.now(UTC):
            raise HttpError(409, "回答期限を過ぎています。")
        targets = await conn.fetch(
            """select u.id from alert_recipients r join users u on u.id = r.user_id
            where r.alert_id = $1 and u.directory_active and not u.suspended and u.scim_deleted_at is null
            and case when $2::boolean then not exists
                (select 1 from alert_answers a where a.alert_id = r.alert_id and a.user_id = r.user_id)
                else r.read_at is null end
            order by u.id for share of u""",
            alert_id,
            by_answer,
        )
        ids = [row["id"] for row in targets]
        dispatch = await outbox.enqueue_reminders(conn, alert_id, ids, str(uuid4()), by_answer=by_answer)
        await audit(
            conn,
            actor["id"],
            "alert.remind",
            "alert",
            str(alert_id),
            {"targetCount": len(ids), "notificationStatus": dispatch.status},
        )
        return {
            "queued": dispatch.queued,
            "notConfigured": len(ids) if dispatch.status == "not_configured" else 0,
            **({"noDestination": dispatch.no_destination} if dispatch.no_destination else {}),
            "targetCount": len(ids),
            "notificationStatus": dispatch.status,
        }


async def answer_alert(
    identity: dict[str, str], id: str, payload: dict[str, Any] | None = None
) -> dict[str, Any]:
    async with authorized(identity) as (conn, actor):
        alert_id = resource_id(id)
        choice = text((payload or {}).get("choice"), "回答", 100)
        alert = await conn.fetchrow(
            """select a.choices, a.deadline from emergency_alerts a
            join alert_recipients r on r.alert_id = a.id and r.user_id = $2 where a.id = $1 for share of a""",
            alert_id,
            actor["id"],
        )
        if not alert:
            raise HttpError(404, "この緊急連絡の回答対象ではありません。")
        if choice not in alert["choices"]:
            raise HttpError(400, "用意された選択肢から回答してください。")
        if alert["deadline"] and alert["deadline"] <= datetime.now(UTC):
            raise HttpError(409, "回答期限を過ぎています。")
        await conn.execute(
            """insert into alert_answers (alert_id, user_id, choice) values ($1, $2, $3)
            on conflict (alert_id, user_id) do update set choice = excluded.choice, answered_at = clock_timestamp()""",
            alert_id,
            actor["id"],
            choice,
        )
        await outbox.cancel_announcement_reminders(conn, alert_id, actor["id"], by_answer=True)
        await audit(conn, actor["id"], "alert.answer", "alert", str(alert_id))
        return {"answer": choice}
