"""Retire credentials permanently when an employee leaves the SCIM directory."""

from alembic import op

revision = "0003_revoke_passkeys"
down_revision = "0002_apns"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Keep the unique credential ID as a tombstone. The public key is erased
    # rather than left available to code that predates the revocation check.
    op.execute("select pg_advisory_xact_lock(184803, 1)")
    op.execute("""
        alter table pocket_passkeys
          add column revoked_at timestamptz,
          alter column public_key drop not null,
          add constraint passkey_revocation_state
            check ((revoked_at is null) = (public_key is not null))
    """)
    # Include accounts already reactivated under the same externalId. Do not
    # revoke a new credential enrolled after the last deprovisioning event.
    op.execute("""
        with last_stop as (
          select entity_id, max(created_at) as stopped_at from audit_events
          where entity_type = 'user' and (
            action = 'scim.user.delete' or (
              action in ('scim.user.create','scim.user.patch','scim.user.replace')
              and metadata->>'directoryActive' = 'false'
            )
          ) group by entity_id
        )
        update pocket_passkeys p set public_key = null, revoked_at = clock_timestamp()
        from users u left join last_stop s on s.entity_id = u.id
        where p.user_id = u.id and (
          not u.directory_active or u.scim_deleted_at is not null or p.created_at <= s.stopped_at
        )
    """)
    # Legacy sessions and device bindings have no credential ID. Require a
    # fresh login for affected employees, including previously reactivated ones.
    op.execute("""
        create temporary table retired_key_owners on commit drop as
          select distinct user_id from pocket_passkeys where revoked_at is not null
    """)
    for table in ("pocket_sessions", "pocket_pc_tickets", "pocket_push_devices"):
        op.execute(f"delete from {table} where user_id in (select user_id from retired_key_owners)")
    op.execute("""
        delete from pocket_enrollments where confirmed_at is null
        and user_id in (select user_id from retired_key_owners)
    """)
    op.execute("""
        update notification_outbox set status = 'cancelled', updated_at = clock_timestamp()
        where status = 'queued' and recipient_id in (select user_id from retired_key_owners)
    """)
    op.execute("""
        update alert_recipients set notification_status = 'cancelled'
        where notification_status in ('queued', 'not_configured', 'failed')
        and user_id in (select user_id from retired_key_owners)
    """)


def downgrade() -> None:
    raise RuntimeError("Retired passkeys cannot be recovered. Keep revocation records on rollback.")
