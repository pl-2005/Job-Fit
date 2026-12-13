create table if not exists provider (
    id uuid primary key, name varchar(120) not null, protocol varchar(32) not null,
    endpoint varchar(2048) not null, retired_at timestamptz
);
create table if not exists provider_secret (
    provider_id uuid primary key references provider, key_version int not null,
    ciphertext bytea not null, nonce bytea not null, updated_at timestamptz not null default now()
);
create table if not exists provider_model (
    id uuid primary key, provider_id uuid not null references provider, label varchar(120) not null,
    upstream_model_id varchar(200) not null, max_input_tokens integer, retired_at timestamptz
);
create unique index if not exists active_provider_model
    on provider_model(provider_id,upstream_model_id) where retired_at is null;
create table if not exists model_capability (
    model_id uuid not null references provider_model, capability varchar(24) not null,
    validation_state varchar(16) not null, checked_at timestamptz not null, limits jsonb not null,
    primary key(model_id,capability)
);
create table if not exists model_validation_run (
    id uuid primary key, candidate_hash char(64) not null, checks jsonb not null,
    expires_at timestamptz not null, created_at timestamptz not null default now()
);
create table if not exists route_config (
    id uuid primary key, revision_no int unique not null, active boolean not null,
    created_at timestamptz not null default now()
);
create unique index if not exists active_route_config on route_config(active) where active;
create table if not exists route_binding (
    config_id uuid not null references route_config, purpose varchar(32) not null,
    model_id uuid not null references provider_model, route_snapshot jsonb not null,
    primary key(config_id,purpose)
);
create table if not exists settings_command (
    operation text not null, command_id uuid not null, digest char(64) not null, result jsonb not null,
    created_at timestamptz not null default now(), primary key(operation,command_id)
);
