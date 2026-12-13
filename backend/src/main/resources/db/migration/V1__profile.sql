create table profile (
    id uuid primary key default gen_random_uuid(),
    singleton boolean not null unique default true check (singleton),
    avatar_photo_id uuid,
    display_defaults jsonb not null default '{"name":"nameZh","contactIds":[],"linkIds":[]}',
    version integer not null default 1 check (version > 0)
);
insert into profile default values;

create table profile_item (
    id uuid primary key,
    profile_id uuid not null references profile,
    kind varchar(32) not null,
    current_revision_id uuid,
    archived_at timestamptz
);
create index active_profile_items on profile_item(profile_id, kind, id) where archived_at is null;
create unique index single_section on profile_item(profile_id, kind)
    where archived_at is null and kind in ('identity','summary');

create table profile_item_revision (
    id uuid primary key,
    item_id uuid not null references profile_item,
    revision_no integer not null check (revision_no > 0),
    schema_version integer not null check (schema_version > 0),
    data jsonb not null,
    search_text text not null,
    source_kind varchar(24) not null,
    created_at timestamptz not null default now(),
    unique(item_id, revision_no),
    unique(item_id, id)
);
alter table profile_item add foreign key (id, current_revision_id)
    references profile_item_revision(item_id, id) deferrable initially deferred;

create table idempotency_record (
    operation varchar(120) not null,
    key uuid not null,
    request_hash char(64) not null,
    status_code integer,
    result_ref jsonb not null default '{}',
    created_at timestamptz not null default now(),
    primary key(operation,key)
);
