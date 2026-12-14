-- 已移除的轮次与终态任务仍可追溯。有效子项不允许失去职位归属。
alter table interview_round
    alter column job_id drop not null,
    drop constraint interview_round_job_id_fkey,
    add foreign key(job_id) references job on delete set null,
    add check(job_id is not null or position is null);

alter table application_task
    alter column job_id drop not null,
    drop constraint application_task_job_id_fkey,
    add foreign key(job_id) references job on delete set null,
    add check(job_id is not null or state in ('completed','skipped','cancelled','failed'));

create index application_task_owner on application_task(job_id,purpose,state);
