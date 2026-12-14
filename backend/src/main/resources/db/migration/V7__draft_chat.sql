create table chat_session (
    id uuid primary key,
    language_id uuid not null references resume_language on delete cascade,
    title varchar(160) not null,
    updated_at timestamptz not null,
    last_seq bigint not null default 0,
    read_seq bigint not null default 0,
    reply_seq bigint not null default 0,
    latest_task_id uuid references resume_task on delete cascade,
    through_seq bigint not null default 0,
    summary text
);
create index session_activity on chat_session(language_id,updated_at desc,id desc);
create table chat_turn (
    id uuid primary key,
    session_id uuid not null references chat_session on delete cascade,
    task_id uuid not null unique references resume_task on delete cascade,
    base_revision_id uuid not null references draft_revision on delete cascade,
    position bigint not null,
    intent varchar(16) not null,
    request_text text,
    context_meta jsonb not null,
    suggestion_id uuid unique,
    decision varchar(16),
    decided_at timestamptz,
    accepted_id uuid references draft_revision on delete cascade,
    patches jsonb not null,
    refs jsonb not null,
    gaps jsonb not null,
    unique(session_id,position)
);
create table chat_message (
    id uuid primary key,
    session_id uuid not null references chat_session on delete cascade,
    turn_id uuid not null references chat_turn on delete cascade,
    seq bigint not null,
    role varchar(12) not null,
    content text not null,
    unique(session_id,seq)
);
alter table resume_task add chat_input jsonb;
