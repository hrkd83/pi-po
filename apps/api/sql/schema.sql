-- Application schema used by the first Alembic revision.
create table if not exists users (
  id text primary key,
  name text not null check (char_length(name) between 1 and 120),
  email text not null,
  role text not null default 'employee' check (role in ('employee', 'admin')),
  tenant_id text,
  external_id text,
  directory_active boolean not null default true,
  suspended boolean not null default false,
  department text not null default '',
  job_title text not null default '',
  given_name text not null default '',
  family_name text not null default '',
  scim_user_name text,
  scim_deleted_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  unique (tenant_id, external_id)
);
alter table users add column if not exists given_name text not null default '';
alter table users add column if not exists family_name text not null default '';
create unique index if not exists users_email_unique on users (lower(email));
create unique index if not exists users_scim_name_unique on users (tenant_id, lower(scim_user_name)) where scim_user_name is not null;
create index if not exists users_directory_idx on users (directory_active, suspended, name, id);

create table if not exists emergency_alerts (
  id uuid primary key,
  title text not null check (char_length(title) between 1 and 160),
  body text not null check (char_length(body) between 1 and 10000),
  choices text[] not null default '{}',
  author_id text not null references users(id),
  deadline timestamptz,
  created_at timestamptz not null default clock_timestamp()
);
alter table emergency_alerts
  add column if not exists kind text not null default 'update' check (kind in ('incident', 'update', 'feature')),
  add column if not exists status text check (status in ('investigating', 'identified', 'monitoring', 'resolved')),
  add column if not exists impact text,
  add column if not exists workaround text,
  add column if not exists next_update_at timestamptz,
  add column if not exists updated_at timestamptz;
-- Legacy requests used choices. IT notices allow an empty array while keeping historical choices valid.
do $$
begin
  if not exists (select 1 from pg_constraint
      where conrelid = 'emergency_alerts'::regclass and conname = 'emergency_alerts_choices_size_check') then
    alter table emergency_alerts
      drop constraint if exists emergency_alerts_choices_check,
      alter column choices set default '{}',
      add constraint emergency_alerts_choices_size_check check (cardinality(choices) = 0 or cardinality(choices) between 2 and 8),
      add constraint emergency_alerts_incident_status_check check ((kind = 'incident') = (status is not null));
  end if;
end $$;
create index if not exists emergency_alerts_created_idx on emergency_alerts (created_at desc, id);
create index if not exists emergency_alerts_author_idx on emergency_alerts (author_id);
create index if not exists emergency_alerts_feed_idx
  on emergency_alerts ((kind = 'incident' and status <> 'resolved') desc, (coalesce(updated_at, created_at)) desc, id desc);

create table if not exists alert_recipients (
  alert_id uuid not null references emergency_alerts(id) on delete cascade,
  user_id text not null references users(id),
  notification_status text not null default 'not_configured' check (notification_status in ('not_configured', 'queued', 'sent', 'failed', 'cancelled')),
  primary key (alert_id, user_id)
);
alter table alert_recipients add column if not exists read_at timestamptz;
create index if not exists alert_recipients_user_idx on alert_recipients (user_id, alert_id);
create table if not exists alert_answers (
  alert_id uuid not null,
  user_id text not null,
  choice text not null,
  answered_at timestamptz not null default clock_timestamp(),
  primary key (alert_id, user_id),
  foreign key (alert_id, user_id) references alert_recipients(alert_id, user_id) on delete cascade
);
create index if not exists alert_answers_user_idx on alert_answers (user_id, alert_id);

create table if not exists incident_updates (
  id bigint generated always as identity primary key,
  alert_id uuid not null references emergency_alerts(id) on delete cascade,
  author_id text not null references users(id),
  body text not null check (char_length(body) between 1 and 10000),
  status text not null check (status in ('investigating', 'identified', 'monitoring', 'resolved')),
  next_update_at timestamptz,
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists incident_updates_alert_idx on incident_updates (alert_id, id);
create index if not exists incident_updates_author_idx on incident_updates (author_id);

create table if not exists chat_groups (
  id uuid primary key,
  name text not null check (char_length(name) between 1 and 100),
  created_by text not null references users(id),
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists chat_groups_created_by_idx on chat_groups (created_by);
create table if not exists chat_members (
  group_id uuid not null references chat_groups(id) on delete cascade,
  user_id text not null references users(id),
  role text not null default 'member' check (role in ('admin', 'member')),
  joined_at timestamptz not null default clock_timestamp(),
  left_at timestamptz,
  last_read_id bigint not null default 0 check (last_read_id >= 0),
  primary key (group_id, user_id)
);
create index if not exists chat_members_user_idx on chat_members (user_id, group_id) where left_at is null;
create table if not exists chat_messages (
  id bigint generated always as identity primary key,
  group_id uuid not null references chat_groups(id) on delete cascade,
  author_id text not null references users(id),
  body text not null check (char_length(body) between 1 and 4000),
  client_message_id text not null check (char_length(client_message_id) between 1 and 200),
  created_at timestamptz not null default clock_timestamp(),
  unique (group_id, author_id, client_message_id)
);
create index if not exists chat_messages_group_idx on chat_messages (group_id, id desc);
create index if not exists chat_messages_author_idx on chat_messages (author_id);

create table if not exists notification_outbox (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('alert', 'alert_reminder', 'chat')),
  recipient_id text not null references users(id),
  alert_id uuid references emergency_alerts(id) on delete cascade,
  group_id uuid references chat_groups(id) on delete cascade,
  message_id bigint references chat_messages(id) on delete cascade,
  status text not null default 'not_configured' check (status in ('not_configured', 'queued', 'sent', 'failed', 'cancelled')),
  idempotency_key text not null unique,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  check ((kind in ('alert', 'alert_reminder') and alert_id is not null and group_id is null and message_id is null)
      or (kind = 'chat' and alert_id is null and group_id is not null and message_id is not null))
);
create index if not exists notification_outbox_recipient_idx on notification_outbox (recipient_id, status);
create index if not exists notification_outbox_alert_idx on notification_outbox (alert_id) where alert_id is not null;
create index if not exists notification_outbox_group_idx on notification_outbox (group_id) where group_id is not null;
create index if not exists notification_outbox_message_idx on notification_outbox (message_id) where message_id is not null;
create index if not exists notification_outbox_pending_idx on notification_outbox (id) where status = 'queued';

create table if not exists audit_events (
  id bigint generated always as identity primary key,
  actor_id text references users(id),
  action text not null,
  entity_type text not null,
  entity_id text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists audit_events_actor_idx on audit_events (actor_id, created_at desc);
create index if not exists audit_events_entity_idx on audit_events (entity_type, entity_id, created_at desc);

-- Application connections should use a dedicated role with only the needed
-- SELECT/INSERT/UPDATE/DELETE and sequence USAGE grants. This schema deliberately
-- does not create a login, embed a password, or alter cluster-wide permissions.
