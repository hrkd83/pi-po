"""Register iPhone destinations and track APNs delivery on the transactional outbox."""

from alembic import op

revision = "0002_apns"
down_revision = "0001_existing_schema"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # The binding survives passive session expiry. Explicit logout removes only
    # the registration made by that session. Rotation never rewrites queued jobs.
    op.execute("""
        create table pocket_push_devices (
            user_id text primary key references users(id) on delete cascade,
            id uuid not null unique default gen_random_uuid(),
            session_hash text not null unique,
            device_token text not null check (length(device_token) between 32 and 512 and device_token ~ '^([a-f0-9]{2})+$'),
            environment text not null check (environment in ('sandbox','production')),
            bundle_id text not null,
            registered_at timestamptz not null default clock_timestamp(),
            unique (environment, bundle_id, device_token)
        )
    """)
    # A queued item refers to an immutable device registration ID, never to the
    # device token. A removed ID can no longer be resolved for delivery.
    op.execute("""
        alter table notification_outbox
        drop constraint notification_outbox_status_check,
        add constraint notification_outbox_status_check
          check (status in ('not_configured', 'no_destination', 'queued', 'sent', 'failed', 'cancelled')),
        add column device_id uuid,
        add column by_answer boolean not null default false,
        add column attempts integer not null default 0,
        add column next_attempt_at timestamptz not null default now(),
        add column failure_reason text
    """)
    op.execute("""
        create index outbox_due_idx on notification_outbox ((kind = 'chat'), next_attempt_at, id)
        where status = 'queued'
    """)
    op.execute("""
        create index outbox_latest_recipient_idx on notification_outbox (alert_id, recipient_id, id desc)
        where alert_id is not null
    """)


def downgrade() -> None:
    raise RuntimeError("Delivery history is retained during rollback. Roll back the application image.")
