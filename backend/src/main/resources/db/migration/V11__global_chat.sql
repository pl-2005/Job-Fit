-- A global conversation can start before the first resume exists.
alter table chat_session alter column language_id drop not null,
    add check (language_id is not null or pdf_draft_id is null);
alter table chat_turn alter column base_revision_id drop not null;
alter table resume_task alter column resume_id drop not null,
    add check (resume_id is not null or purpose in ('global_chat','chat_compress'));
create table chat_tool_call (
    task_id uuid not null references resume_task on delete cascade,
    attempt_id uuid not null, call_id uuid not null, tool_name varchar(64) not null, source varchar(32),
    created_at timestamptz not null default now(), hits integer not null,
    primary key(attempt_id,call_id)
);
create index chat_tools_by_task on chat_tool_call(task_id,created_at);
