"""Short, retryable claims. Never hold a business transaction open across network I/O."""

from uuid import NAMESPACE_URL, uuid5

import structlog

from ...platform.config import settings
from ...platform.db import get_pool, transaction
from .apns import APNs, Delivery

logger = structlog.get_logger(__name__)
MAX_ATTEMPTS = 5


# Claim with a lease longer than the APNs timeout. If this worker crashes, another
# may retry using the same APNs identifiers. The attempt counter fences late results.
CLAIM = """
with due as (
  select id from notification_outbox where status = 'queued' and next_attempt_at <= now()
  order by (kind = 'chat'), next_attempt_at, id
  limit 1 for update skip locked
)
update notification_outbox n set attempts = attempts + 1, updated_at = clock_timestamp(),
       next_attempt_at = clock_timestamp() + interval '60 seconds'
from due where n.id = due.id
returning n.id, n.attempts, n.kind, n.idempotency_key, n.device_id,
          coalesce(n.alert_id, n.group_id) as target, n.updated_at as claimed_at
"""

# Re-check revocation, token ownership, membership and the latest read/answer state
# immediately before sending. No previous version may follow a newer incident update.
DESTINATION = """
select d.device_token
from notification_outbox n
join users u on u.id = n.recipient_id and u.directory_active and not u.suspended and u.scim_deleted_at is null
join pocket_push_devices d on d.id = n.device_id and d.user_id = u.id
    and d.environment = $3 and d.bundle_id = $4
where n.id = $1 and n.attempts = $2 and n.status = 'queued' and n.next_attempt_at > now()
  and case when n.kind = 'chat' then exists (
      select 1 from chat_members m where m.group_id = n.group_id and m.user_id = u.id
        and m.left_at is null and m.joined_at <= n.created_at and m.last_read_id < n.message_id
    ) else exists (
      select 1 from alert_recipients r join emergency_alerts a on a.id = r.alert_id
      where r.user_id = u.id and a.id = n.alert_id and coalesce(a.updated_at, a.created_at) <= n.created_at
        and (n.kind <> 'alert_reminder' or
             (not n.by_answer and r.read_at is null) or
             (n.by_answer and (a.deadline is null or a.deadline > now()) and not exists (
                select 1 from alert_answers ans where ans.alert_id = a.id and ans.user_id = u.id)))
    ) end
"""


def next_status(result: Delivery, attempt: int) -> tuple[str, int]:
    if result.reason is None:
        return "sent", 0
    if result.retry_after and attempt < MAX_ATTEMPTS:
        return "queued", min(3600, result.retry_after * 2 ** (attempt - 1))
    return "failed", 0


async def deliver_one(provider: APNs) -> bool:
    pool = get_pool()
    item = await pool.fetchrow(CLAIM)
    if item is None:
        return False
    oid, attempt = item["id"], item["attempts"]
    token = await pool.fetchval(DESTINATION, oid, attempt, settings.apns_environment, settings.apns_bundle_id)
    if not token:
        await pool.execute(
            """update notification_outbox set status = 'cancelled', updated_at = clock_timestamp()
               where id = $1 and attempts = $2 and status = 'queued'""",
            oid,
            attempt,
        )
        return True

    delivery_id = uuid5(NAMESPACE_URL, "pocket:" + item["idempotency_key"])
    if attempt > MAX_ATTEMPTS:
        result = Delivery("LeaseExpired")
    else:
        result = await provider.send(token, delivery_id, item["kind"], item["target"])
    status, delay = next_status(result, attempt)
    async with transaction() as conn:
        if result.invalid_device:
            # A later registration of the same token supersedes the failed attempt.
            await conn.execute(
                "delete from pocket_push_devices where id = $1 and registered_at <= $2",
                item["device_id"],
                item["claimed_at"],
            )
        await conn.execute(
            """update notification_outbox set status = $3, failure_reason = $4,
               next_attempt_at = clock_timestamp() + make_interval(secs => $5),
               updated_at = clock_timestamp() where id = $1 and attempts = $2 and status = 'queued'""",
            oid,
            attempt,
            status,
            result.reason,
            delay,
        )
    if result.reason:
        logger.warning(
            "push_delivery_failed",
            delivery_id=str(delivery_id),
            attempt=attempt,
            reason=result.reason,
            retry_seconds=delay,
        )
    return True
