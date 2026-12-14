create table document_template (
    id uuid primary key, template_key varchar(80) not null, version_no int not null,
    language varchar(8) not null, format varchar(8) not null, resource_key varchar(255) not null,
    sha256 varchar(64) not null, unique(template_key,version_no,language,format)
);
insert into document_template values
('c1000000-0000-4000-8000-000000000001','classic',1,'zh-CN','docx','zh-CN.docx','20b67fdd9774409aa0a0e6f5eca608c9cdd3f7732015f895507ded0efda2e11a'),
('c1000000-0000-4000-8000-000000000002','classic',1,'en','docx','en.docx','1b27299acd8d22d0ec0e1e54e50bb0642a7e7c157536ff8dab80595338e6c8ca'),
('c1000000-0000-4000-8000-000000000003','single',1,'zh-CN','pdf','resume.html','994a83259b07e54e19e4ac1e9f363d688d8c6332ee513f50e19a2ef9550acd51'),
('c1000000-0000-4000-8000-000000000004','columns',1,'zh-CN','pdf','resume.html','994a83259b07e54e19e4ac1e9f363d688d8c6332ee513f50e19a2ef9550acd51'),
('c1000000-0000-4000-8000-000000000005','english',1,'en','pdf','resume.html','994a83259b07e54e19e4ac1e9f363d688d8c6332ee513f50e19a2ef9550acd51');

-- Both formats share the language history and file lifecycle.
create table document_final (
    id uuid primary key, language_id uuid not null references resume_language on delete cascade,
    revision_id uuid not null references draft_revision on delete cascade,
    template_id uuid not null references document_template,
    format varchar(8) not null, version_no int not null, confirmed_at timestamptz not null,
    resume_id uuid not null references resume on delete cascade, resume_title varchar(160) not null,
    language varchar(8) not null, personal_fields jsonb not null, photo_asset_id uuid references file_asset,
    asset_id uuid references file_asset, render_task_id uuid unique references resume_task on delete cascade,
    preview_id uuid unique, unique(language_id,format,version_no),
    check ((format='docx' and render_task_id is not null and preview_id is null) or
           (format='pdf' and render_task_id is null and preview_id is not null and asset_id is not null))
);
create table pdf_draft (
    id uuid primary key, word_final_id uuid not null references document_final on delete cascade,
    current_revision_id uuid not null references draft_revision deferrable initially deferred,
    created_at timestamptz not null
);
create index pdf_source on pdf_draft(word_final_id,created_at desc);
-- Independent revision chains reuse section, citation and chat storage.
alter table draft_revision drop constraint draft_revision_language_id_revision_no_key,
    add pdf_draft_id uuid references pdf_draft on delete cascade,
    add template_id uuid references document_template, add layout jsonb,
    add constraint revision_chain unique nulls not distinct(language_id,pdf_draft_id,revision_no);
alter table chat_session add pdf_draft_id uuid references pdf_draft on delete cascade;
alter table chat_turn add layout_change jsonb;
create index pdf_sessions on chat_session(pdf_draft_id,updated_at desc);
create table pdf_preview (
    id uuid primary key, revision_id uuid not null unique references draft_revision on delete cascade,
    pdf_draft_id uuid not null references pdf_draft on delete cascade, task_id uuid not null unique references resume_task on delete cascade,
    asset_id uuid references file_asset, page_count int, issues jsonb not null, created_at timestamptz not null
);
create index pdf_history on pdf_preview(pdf_draft_id,created_at desc);
alter table document_final add foreign key(preview_id) references pdf_preview on delete cascade;
create function release_generated_asset() returns trigger language plpgsql as $$
begin
    update file_asset set expires_at=now() where id=old.asset_id and purpose='generated'
        and not exists(select 1 from document_final where asset_id=old.asset_id)
        and not exists(select 1 from pdf_preview where asset_id=old.asset_id);
    return old;
end;
$$;
create trigger release_final after delete on document_final for each row execute function release_generated_asset();
create trigger release_preview after delete on pdf_preview for each row execute function release_generated_asset();

alter table resume_unit add local_render boolean not null default false;
drop trigger cleanup_resume_attempt on resume_unit;
create trigger cleanup_resume_attempt after delete or update of attempt_id on resume_unit
    for each row when (not old.local_render) execute function queue_resume_cleanup();
