create table file_asset (
 id uuid primary key, storage_key varchar(512) not null unique, name varchar(255) not null,
 mime_type varchar(127) not null, byte_size bigint not null, sha256 char(64) not null,
 state varchar(24) not null, purpose varchar(24) not null, expires_at timestamptz,
 created_at timestamptz not null default now()
);
create index file_expiry on file_asset(expires_at,id) where expires_at is not null;
create table profile_photo (
 id uuid primary key, profile_id uuid not null references profile, asset_id uuid not null unique references file_asset,
 label varchar(120) not null, archived_at timestamptz
);
alter table profile add foreign key (avatar_photo_id) references profile_photo;

create table import_batch (
 id uuid primary key, profile_id uuid not null references profile, state varchar(24) not null,
 version int not null, created_at timestamptz not null default now()
);
create table import_source (
 id uuid primary key, batch_id uuid not null references import_batch, asset_id uuid unique references file_asset,
 pasted_text text, position int not null, state varchar(16) not null, error_code varchar(64), removed_at timestamptz,
 unique(batch_id,position), check ((asset_id is null) <> (pasted_text is null))
);
create table import_unit (
 id uuid primary key, source_id uuid not null references import_source, position int not null,
 locator jsonb not null, state varchar(24) not null, current_text_revision_id uuid,
 derived_asset_id uuid references file_asset, origin varchar(24) not null, error_code varchar(64),
 version int not null, unique(source_id,position)
);
create table import_text_revision (
 id uuid primary key, unit_id uuid not null references import_unit, revision_no int not null,
 body text not null, origin varchar(24) not null, created_at timestamptz not null default now(),
 unique(unit_id,revision_no), unique(unit_id,id)
);
alter table import_unit add foreign key(id,current_text_revision_id)
 references import_text_revision(unit_id,id) deferrable initially deferred;
create table import_candidate (
 id uuid primary key, batch_id uuid not null references import_batch, kind varchar(32) not null,
 extracted jsonb not null, corrected jsonb, conflict_revision_id uuid references profile_item_revision,
 decision varchar(16), decision_field_paths jsonb not null default '[]',
 disposition varchar(16) not null default 'pending', applied_revision_id uuid references profile_item_revision,
 version int not null
);
create index batch_candidates on import_candidate(batch_id,id);
create table import_candidate_source (
 candidate_id uuid not null references import_candidate, position int not null,
 unit_id uuid not null, text_revision_id uuid not null, locator jsonb not null,
 primary key(candidate_id,position), foreign key(unit_id,text_revision_id) references import_text_revision(unit_id,id)
);
create index candidate_unit on import_candidate_source(unit_id);
create table import_task (
 id uuid primary key, batch_id uuid not null references import_batch, batch_version int not null,
 purpose varchar(24) not null, state varchar(32) not null, version int not null,
 confirmation_id uuid unique, route jsonb, input_hash char(64), unit_ids jsonb not null,
 error_code varchar(64), updated_at timestamptz not null default now()
);
