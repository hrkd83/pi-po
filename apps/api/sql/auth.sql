create table if not exists pocket_sessions (
    token_hash text primary key,
    user_id text not null references users(id) on delete cascade,
    expires_at timestamptz not null
);
create index if not exists pocket_sessions_user_idx on pocket_sessions (user_id);
create index if not exists pocket_sessions_expiry_idx on pocket_sessions (expires_at);

create table if not exists pocket_pc_tickets (
    token_hash text primary key,
    user_id text not null references users(id) on delete cascade,
    expires_at timestamptz not null
);
create index if not exists pocket_pc_tickets_user_idx on pocket_pc_tickets (user_id);
create index if not exists pocket_pc_tickets_expiry_idx on pocket_pc_tickets (expires_at);

create table if not exists pocket_oidc_requests (
    token_hash text primary key,
    state text not null,
    nonce text not null,
    verifier text not null,
    expires_at timestamptz not null
);
create index if not exists pocket_oidc_requests_expiry_idx on pocket_oidc_requests (expires_at);

create table if not exists pocket_user_handles (
    user_id text primary key references users(id) on delete cascade,
    handle text not null unique
);

create table if not exists pocket_passkeys (
    id text primary key,
    user_id text not null references users(id) on delete cascade,
    public_key bytea not null,
    counter bigint not null check (counter >= 0),
    transports text[] not null default '{}',
    created_at timestamptz not null default now()
);
create index if not exists pocket_passkeys_user_idx on pocket_passkeys (user_id);

create table if not exists pocket_enrollments (
    code_hash text primary key,
    user_id text not null references users(id) on delete cascade,
    pc_hash text not null,
    confirmation_code text not null,
    expires_at timestamptz not null,
    transaction_id text unique,
    challenge text,
    credential jsonb,
    confirmed_at timestamptz
);
create index if not exists pocket_enrollments_user_idx on pocket_enrollments (user_id);
create index if not exists pocket_enrollments_expiry_idx on pocket_enrollments (expires_at);

create table if not exists pocket_auth_challenges (
    id text primary key,
    challenge text not null,
    expires_at timestamptz not null
);
create index if not exists pocket_auth_challenges_expiry_idx on pocket_auth_challenges (expires_at);
