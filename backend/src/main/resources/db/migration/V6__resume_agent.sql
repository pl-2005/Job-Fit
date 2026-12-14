create table job_analysis (
    id uuid primary key,
    resume_id uuid not null references resume on delete cascade,
    jd_revision_id uuid not null references job_jd_revision,
    analysis_no integer not null,
    language_hint varchar(8) not null,
    evidence_version integer not null default 0,
    scope jsonb not null,
    created_at timestamptz not null,
    unique(resume_id, analysis_no)
);
alter table resume add current_analysis_id uuid references job_analysis deferrable initially deferred;

create table job_requirement (
    id uuid primary key,
    analysis_id uuid not null references job_analysis on delete cascade,
    position integer not null,
    category varchar(16) not null,
    quote text not null,
    locator jsonb not null,
    needs_review boolean not null,
    gap text,
    unique(analysis_id,position)
);
create table requirement_evidence (
    requirement_id uuid not null references job_requirement on delete cascade,
    fact_revision_id uuid not null references profile_item_revision,
    field_paths jsonb not null,
    explanation text not null,
    primary key(requirement_id,fact_revision_id)
);

create table draft_revision (
    id uuid primary key,
    language_id uuid not null references resume_language on delete cascade,
    revision_no integer not null,
    origin varchar(16) not null,
    body jsonb not null,
    gaps jsonb not null,
    created_at timestamptz not null,
    unique(language_id,revision_no)
);
alter table resume_language add current_revision_id uuid references draft_revision deferrable initially deferred;
create table draft_fact_ref (
    draft_revision_id uuid not null references draft_revision on delete cascade,
    fact_revision_id uuid not null references profile_item_revision,
    section_refs jsonb not null,
    primary key(draft_revision_id,fact_revision_id)
);
create index draft_by_fact on draft_fact_ref(fact_revision_id,draft_revision_id);
create view changed_draft_fact as
    select d.draft_revision_id, r.item_id from draft_fact_ref d
    join profile_item_revision r on r.id=d.fact_revision_id join profile_item i on i.id=r.item_id
    where i.archived_at is not null or i.current_revision_id is distinct from r.id;

create table resume_task (
    id uuid primary key,
    resume_id uuid not null references resume on delete cascade,
    purpose varchar(32) not null,
    resume_version integer not null,
    evidence_version integer not null default 0,
    analysis_id uuid references job_analysis on delete cascade,
    jd_revision_id uuid references job_jd_revision,
    route jsonb not null,
    version integer not null,
    updated_at timestamptz not null,
    state varchar(32) not null
);
create index resume_task_history on resume_task(resume_id,updated_at desc);
create table resume_unit (
    id uuid primary key,
    task_id uuid not null references resume_task on delete cascade,
    language_id uuid references resume_language on delete cascade,
    language varchar(8),
    confirmation_id uuid not null unique,
    input_hash varchar(64) not null,
    state varchar(32) not null,
    attempt_id uuid not null unique,
    attempt_no integer not null,
    round_id uuid,
    round_no integer not null default 1,
    questions jsonb not null,
    supplements jsonb not null,
    prior_attempt_id uuid,
    checkpoint_id uuid,
    started_at timestamptz,
    finished_at timestamptz,
    result_id uuid,
    stop_reason varchar(32),
    error_code varchar(64)
);
create index resume_unit_active on resume_unit(state);
create index resume_unit_task on resume_unit(task_id);
create table resume_task_event (
    task_id uuid not null references resume_task on delete cascade,
    seq integer not null,
    at timestamptz not null,
    state varchar(32) not null,
    primary key(task_id,seq)
);
create function record_resume_state() returns trigger language plpgsql as $$
begin
    insert into resume_task_event values(new.id,new.version,new.updated_at,new.state);
    return new;
end;
$$;
create trigger track_resume_task after insert or update of version on resume_task
    for each row execute function record_resume_state();
create view task_events as
    select task_id,seq,at,state from import_task_event
    union all select task_id,seq,at,state from resume_task_event;

create table evidence_round (
    id uuid primary key,
    task_id uuid not null references resume_task on delete cascade,
    round_no integer not null default 1,
    opening_state jsonb not null,
    call_count integer not null default 0 check(call_count between 0 and 3),
    unique(task_id,round_no)
);
create table evidence_call (
    id uuid primary key,
    round_id uuid not null references evidence_round on delete cascade,
    attempt_id uuid not null,
    call_id uuid not null,
    requirement_id uuid not null references job_requirement on delete cascade,
    digest varchar(64) not null,
    tool_name varchar(64) not null,
    response jsonb not null,
    created_at timestamptz not null,
    unique(attempt_id,call_id)
);
-- 删除工作区和更换尝试后，清理记录不依赖已删除的业务对象。
create table resume_cleanup (attempt_id uuid primary key, due_at timestamptz not null default now());
create function queue_resume_cleanup() returns trigger language plpgsql as $$
begin
    if old.started_at is not null then
        insert into resume_cleanup(attempt_id) values(old.attempt_id) on conflict do nothing;
    end if;
    return old;
end;
$$;
create trigger cleanup_resume_attempt after delete or update of attempt_id on resume_unit
    for each row execute function queue_resume_cleanup();
