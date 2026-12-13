create table import_task_event (
    task_id uuid not null references import_task,
    seq integer not null,
    at timestamptz not null,
    state varchar(32) not null,
    primary key(task_id,seq)
);

create function record_import_state() returns trigger language plpgsql as $$
begin
    insert into import_task_event(task_id,seq,at,state) values(new.id,new.version,new.updated_at,new.state);
    return new;
end;
$$;
create trigger track_import_task after insert or update of version on import_task
    for each row execute function record_import_state();
