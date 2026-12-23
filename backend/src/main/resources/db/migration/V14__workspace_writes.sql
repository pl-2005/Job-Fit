alter table chat_turn add column workspace_plan jsonb;
alter table chat_tool_call add column targets jsonb;
create table workspace_write_event (
    id bigint generated always as identity primary key,
    turn_id uuid not null,
    state varchar(16) not null,
    operations jsonb not null,
    created_at timestamptz not null default now()
);
