create table application (
    id uuid primary key, job_id uuid not null references job, version int not null,
    applied_on date not null, channel varchar(120) not null, notes text
);
create index application_history on application(job_id,applied_on desc,id);
create table application_file (
    id uuid primary key, application_id uuid not null references application on delete cascade,
    source_kind varchar(16) not null, final_id uuid, version_no int, language varchar(8),
    format varchar(8) not null, asset_id uuid unique not null references file_asset
);

create table interview_round (
    id uuid primary key, job_id uuid not null references job, version int not null,
    position int check(position>0), interviewed_on date, types jsonb not null, mode varchar(20) not null,
    result varchar(16) not null, feedback text, preparation jsonb not null,
    unique(job_id,position) deferrable initially deferred
);
create table interview_material (
    id uuid primary key, round_id uuid not null references interview_round, version int not null,
    kind varchar(10) not null, title varchar(255) not null, asset_id uuid unique references file_asset,
    text_revision_id uuid, unit_id uuid, removed boolean not null default false
);
create index interview_files on interview_material(round_id,id);
create table interview_text (
    id uuid primary key, material_id uuid not null references interview_material, body text not null,
    unique(material_id,id)
);
alter table interview_material add foreign key(id,text_revision_id) references interview_text(material_id,id) deferrable initially deferred;
create table interview_question (
    id uuid primary key, round_id uuid not null references interview_round, version int not null,
    topic varchar(160), question text not null, follow_ups jsonb not null, answer_summary text,
    evaluation text, suggested_answer text, attempt_id uuid, result_pos int,
    unique(attempt_id,result_pos)
);
create index interview_questions on interview_question(round_id,id);
create table question_source (
    question_id uuid not null references interview_question on delete cascade,
    text_revision_id uuid not null references interview_text,
    start_offset int not null, end_offset int not null, follow_up_index int,
    check(start_offset>=0 and end_offset>start_offset),
    unique nulls not distinct(question_id,text_revision_id,start_offset,end_offset,follow_up_index)
);

create table application_task (
    id uuid primary key, job_id uuid not null references job, purpose varchar(32) not null,
    version int not null, updated_at timestamptz not null, state varchar(32) not null,
    submission jsonb
);
create table application_unit (
    id uuid primary key, task_id uuid not null references application_task, purpose varchar(32) not null,
    target_id uuid not null, state varchar(32) not null, route jsonb, confirmation_id uuid unique,
    input_hash varchar(64), revision_id uuid, attempt_id uuid unique not null, attempt_no int not null,
    started_at timestamptz, finished_at timestamptz, error_code varchar(64), result_ids jsonb not null
);
create index application_work on application_unit(state,task_id);
alter table interview_material add foreign key(unit_id) references application_unit;
create table file_job (
    id uuid primary key, task_id uuid not null references application_task,
    source_id uuid not null references file_asset, target_id uuid unique not null references file_asset,
    verified boolean not null default false, released boolean not null default false,
    unique(task_id,source_id)
);
create index archive_occupancy on file_job(source_id) where not released;
create table application_event (
    task_id uuid not null references application_task, seq int not null,
    at timestamptz not null, state varchar(32) not null, primary key(task_id,seq)
);
create function record_application_state() returns trigger language plpgsql as $$
begin
    if tg_op='UPDATE' and old.version=new.version then return new; end if;
    insert into application_event values(new.id,new.version,new.updated_at,new.state);
    return new;
end;
$$;
create trigger track_application_task after insert or update of version on application_task
    for each row execute function record_application_state();
create or replace view task_events as
    select task_id,seq,at,state from import_task_event
    union all select task_id,seq,at,state from resume_task_event
    union all select task_id,seq,at,state from application_event;
