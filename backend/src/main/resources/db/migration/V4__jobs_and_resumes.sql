create table company (
    id uuid primary key,
    name varchar(160) not null unique check (name = trim(name) and name <> ''),
    notes text,
    version integer not null check (version > 0)
);

create table job (
    id uuid primary key,
    company_id uuid not null references company,
    title varchar(160) not null,
    location varchar(160),
    url varchar(2048),
    notes text,
    status varchar(24) not null check (status in ('not_applied','applied','interviewing','offer','rejected','withdrawn')),
    current_jd_revision_id uuid,
    updated_at timestamptz not null,
    version integer not null check (version > 0)
);
create index job_company_status on job(company_id,status,updated_at desc,id);
create index job_status on job(status,updated_at desc,id);

create table job_jd_revision (
    id uuid primary key,
    job_id uuid not null references job,
    revision_no integer not null check (revision_no > 0),
    body text not null,
    created_at timestamptz not null,
    unique(job_id,revision_no),
    unique(job_id,id)
);
alter table job add foreign key(id,current_jd_revision_id)
    references job_jd_revision(job_id,id) deferrable initially deferred;

create table resume (
    id uuid primary key,
    job_id uuid references job,
    title varchar(160) not null,
    photo_id uuid references profile_photo,
    display_options jsonb not null,
    updated_at timestamptz not null,
    version integer not null check (version > 0)
);
create index resume_job on resume(job_id);
create index resume_updated on resume(updated_at desc,id);

create table resume_item_selection (
    resume_id uuid not null references resume on delete cascade,
    item_id uuid not null references profile_item,
    position integer not null,
    primary key(resume_id,item_id) deferrable initially deferred,
    unique(resume_id,position)
);
create table resume_language (
    id uuid primary key,
    resume_id uuid not null references resume on delete cascade,
    language varchar(8) not null check (language in ('zh-CN','en')),
    unique(resume_id,language)
);
