"""Durable push intents stored in the caller's business transaction."""

from dataclasses import dataclass
from uuid import UUID

from asyncpg import Connection

from ...platform.config import settings


async def _cancel_devices(conn: Connection, devices: list[UUID]) -> None:
    if devices:
        await conn.execute(
            """update notification_outbox set status = 'cancelled', updated_at = clock_timestamp()
               where device_id = any($1::uuid[]) and status = 'queued'""",
            devices,
        )


async def register_device(conn: Connection, user_id: str, session_hash: str, token: str) -> None:
    # One active iPhone per employee. Transfer a re-used device in this same transaction.
    await conn.execute("select pg_advisory_xact_lock(184803, 2)")
    removed = await conn.fetch(
        """delete from pocket_push_devices where
             (user_id = $1 and (device_token,environment,bundle_id) <> ($2,$3,$4))
          or (user_id <> $1 and (device_token,environment,bundle_id) = ($2,$3,$4))
           returning id""",
        user_id,
        token,
        settings.apns_environment,
        settings.apns_bundle_id,
    )
    await _cancel_devices(conn, [row["id"] for row in removed])
    await conn.execute(
        """insert into pocket_push_devices (user_id, session_hash, device_token, environment, bundle_id)
        values ($1, $2, $3, $4, $5)
        on conflict (user_id) do update set session_hash = excluded.session_hash,
        registered_at = clock_timestamp()""",
        user_id,
        session_hash,
        token,
        settings.apns_environment,
        settings.apns_bundle_id,
    )


async def unregister_device(conn: Connection, session_hash: str, *, revoked_user: str | None = None) -> None:
    # On permission denial after re-authentication, retire an expired binding
    # for this employee too. A stale logout cannot affect a newer login.
    removed = await conn.fetch(
        """delete from pocket_push_devices d where d.session_hash = $1
           or (d.user_id = $2 and not exists (
             select 1 from pocket_sessions s where s.token_hash = d.session_hash and s.expires_at > now()
           )) returning d.id""",
        session_hash,
        revoked_user,
    )
    await _cancel_devices(conn, [row["id"] for row in removed])


@dataclass(frozen=True)
class Dispatch:
    queued: int
    no_destination: int

    @property
    def status(self) -> str:
        if not settings.apns_enabled:
            return "not_configured"
        return "queued" if self.queued else "no_destination"


async def _enqueue(
    conn: Connection,
    kind: str,
    recipient_ids: list[str],
    event: str,
    *,
    alert_id: UUID | None = None,
    group_id: UUID | None = None,
    message_id: int | None = None,
    by_answer: bool = False,
) -> Dispatch:
    # Snapshot the destination, never its raw token. Registration on a new
    # device does not cause old private events to be replayed.
    counts = await conn.fetchrow(
        """with added as (
          insert into notification_outbox
            (kind, recipient_id, alert_id, group_id, message_id, idempotency_key, status, device_id, by_answer)
          select $1, r.id, $2, $3, $4, $5::text || ':' || r.id,
              case when not $6::boolean then 'not_configured'
                   when d.id is null then 'no_destination' else 'queued' end, d.id, $7
          from unnest($8::text[]) as r(id)
          left join pocket_push_devices d on $6 and d.user_id = r.id
              and d.environment = $9 and d.bundle_id = $10
          on conflict (idempotency_key) do nothing returning status
        )
        select count(*) filter (where status = 'queued') as queued,
               count(*) filter (where status = 'no_destination') as no_destination from added""",
        kind,
        alert_id,
        group_id,
        message_id,
        event,
        settings.apns_enabled,
        by_answer,
        recipient_ids,
        settings.apns_environment,
        settings.apns_bundle_id,
    )
    assert counts is not None
    return Dispatch(counts["queued"], counts["no_destination"])


async def enqueue_announcement(conn: Connection, alert_id: UUID, recipient_ids: list[str]) -> Dispatch:
    return await _enqueue(conn, "alert", recipient_ids, f"alert:{alert_id}", alert_id=alert_id)


async def enqueue_incident_update(conn: Connection, alert_id: UUID, entry_id: int) -> Dispatch:
    # The newer version supersedes every pending send, including delayed retries.
    await conn.execute(
        """update notification_outbox set status = 'cancelled', updated_at = clock_timestamp()
           where alert_id = $1 and status = 'queued'""",
        alert_id,
    )
    targets = await conn.fetch(
        """select r.user_id from alert_recipients r join users u on u.id = r.user_id
           where r.alert_id = $1 and u.directory_active and not u.suspended and u.scim_deleted_at is null""",
        alert_id,
    )
    return await _enqueue(
        conn, "alert", [row["user_id"] for row in targets], f"alert-update:{entry_id}", alert_id=alert_id
    )


async def enqueue_reminders(
    conn: Connection, alert_id: UUID, recipient_ids: list[str], batch_id: str, *, by_answer: bool
) -> Dispatch:
    # At most one outstanding reminder per person/version.
    await conn.execute(
        """update notification_outbox set status = 'cancelled', updated_at = clock_timestamp()
           where alert_id = $1 and status = 'queued' and kind = 'alert_reminder'
           and recipient_id = any($2::text[])""",
        alert_id,
        recipient_ids,
    )
    return await _enqueue(
        conn, "alert_reminder", recipient_ids, f"reminder:{batch_id}", alert_id=alert_id, by_answer=by_answer
    )


async def cancel_announcement_reminders(
    conn: Connection, alert_id: UUID, user_id: str, *, by_answer: bool
) -> None:
    await conn.execute(
        """update notification_outbox set status = 'cancelled', updated_at = clock_timestamp()
           where alert_id = $1 and recipient_id = $2 and kind = 'alert_reminder'
           and status = 'queued' and by_answer = $3""",
        alert_id,
        user_id,
        by_answer,
    )


async def enqueue_chat_message(conn: Connection, group_id: UUID, author_id: str, message_id: int) -> Dispatch:
    targets = await conn.fetch(
        """select m.user_id from chat_members m join users u on u.id = m.user_id
           where m.group_id = $1 and m.left_at is null and m.user_id <> $2 and u.directory_active
           and not u.suspended and u.scim_deleted_at is null""",
        group_id,
        author_id,
    )
    return await _enqueue(
        conn,
        "chat",
        [row["user_id"] for row in targets],
        f"chat:{message_id}",
        group_id=group_id,
        message_id=message_id,
    )


async def cancel_removed_member_notifications(conn: Connection, group_id: UUID, user_ids: list[str]) -> None:
    await conn.execute(
        """update notification_outbox set status = 'cancelled', updated_at = clock_timestamp()
                where group_id = $1 and recipient_id = any($2::text[]) and status in ('queued', 'failed', 'not_configured')""",
        group_id,
        user_ids,
    )


async def cancel_group_notifications(conn: Connection, group_id: UUID, user_id: str) -> None:
    await conn.execute(
        """update notification_outbox set status = 'cancelled', updated_at = clock_timestamp()
            where group_id = $1 and recipient_id = $2 and status in ('queued', 'failed', 'not_configured')""",
        group_id,
        user_id,
    )


async def cancel_employee_notifications(conn: Connection, user_id: str) -> None:
    await conn.execute("delete from pocket_push_devices where user_id = $1", user_id)
    await conn.execute(
        """update notification_outbox set status = 'cancelled', updated_at = clock_timestamp()
        where recipient_id = $1 and status in ('queued', 'not_configured', 'failed')""",
        user_id,
    )
