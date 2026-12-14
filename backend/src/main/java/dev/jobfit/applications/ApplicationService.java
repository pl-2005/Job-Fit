package dev.jobfit.applications;

import dev.jobfit.files.*;
import dev.jobfit.jobs.JobService;
import dev.jobfit.shared.api.*;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional
class ApplicationService {
    private final Records records;
    private final JobService jobs;
    private final FileService files;
    private final ArchiveCopies copies;
    private final JdbcClient db;

    ApplicationService(Records records,JobService jobs,FileService files,ArchiveCopies copies,JdbcClient db) {
        this.records=records;
        this.jobs=jobs;
        this.files=files;
        this.copies=copies;
        this.db=db;
    }

    private List<Application.Attachment> attachments(UUID id) {
        return records.em.createQuery("from ApplicationFile where applicationId=:id order by id",Application.Attachment.class)
            .setParameter("id",id).getResultList();
    }

    Window<Application.View> list(UUID job,UUID cursor,int limit) {
        var query=records.em.createQuery("from Application where jobId=:job"+
            (cursor==null?"":" and (appliedOn<:date or (appliedOn=:date and id>:cursor))")+
            " order by appliedOn desc,id",Application.class).setParameter("job",job);
        if (cursor!=null) query.setParameter("date",records.get(Application.class,cursor,false).appliedOn).setParameter("cursor",cursor);
        return Window.read(query,limit,a -> a.id,a -> new Application.View(a.id,a.jobId,a.version,a.appliedOn,a.channel,a.notes,
            attachments(a.id).stream().map(f -> new Application.FileView(f.id,f.sourceKind,f.finalId,f.versionNo,
                f.language,f.format,files.info(f.assetId))).toList()));
    }

    List<ApplicationTask.View> pending(UUID job) {
        return records.em.createQuery("""
            from ApplicationTask where jobId=:job and purpose='application_archive'
            and state in ('queued','running','failed') order by updatedAt desc
            """,ApplicationTask.class).setParameter("job",job).getResultStream().map(ApplicationTask::view).toList();
    }

    private Application.Entry select(UUID task,Changes item,List<Application.Attachment> old) {
        return switch(item.required("kind",null)) {
            case "archive" -> {
                item.allow("kind","archiveId");
                yield old.stream().filter(f -> f.id.equals(item.id("archiveId",null))).findFirst()
                    .orElseThrow(() -> ApiError.invalid("只能保留本次投递的文件")).entry();
            }
            case "final" -> {
                item.allow("kind","finalId");
                UUID id=item.id("finalId",null);
                if (id==null) throw ApiError.invalid("请选择定稿");
                var source=db.sql("""
                    select asset_id,version_no,language,format from document_final
                    where id=? and asset_id is not null for share
                    """).param(id).query((rs,n) -> new Application.Entry(UUID.randomUUID(),"final",id,rs.getInt(2),
                        rs.getString(3),rs.getString(4),rs.getObject(1,UUID.class))).optional().orElseThrow(ApiError::missing);
                yield new Application.Entry(source.id(),"final",id,source.versionNo(),source.language(),source.format(),
                    copies.reserve(task,source.assetId(),"generated"));
            }
            case "external" -> {
                item.allow("kind","fileId","language");
                String language=item.text("language",null,8);
                if (language!=null && !Set.of("zh-CN","en").contains(language)) throw ApiError.invalid("语言无效");
                UUID id=item.id("fileId",null);
                String name=files.info(id).name();
                yield new Application.Entry(UUID.randomUUID(),"external",null,null,language,
                    name.substring(name.lastIndexOf('.')+1).toLowerCase(Locale.ROOT),copies.reserve(task,id,"application_external"));
            }
            default -> throw ApiError.invalid("文件来源无效");
        };
    }

    ApplicationTask.View record(UUID key,UUID job,UUID id,Changes c) {
        if (id==null) c.allow("appliedOn","channel","notes","files");
        else c.allow("expectedVersion","appliedOn","channel","notes","files");
        return records.write(id==null?"recordApplication":"correctApplication",key,Arrays.asList(job,id,c),202,() -> {
            var a=id==null?new Application():records.get(Application.class,id,true);
            if (id!=null) c.checkVersion(a.version);
            else {
                jobs.lock(job);
                a.id=UUID.randomUUID();
                a.jobId=job;
            }
            var date=Records.date(c,"appliedOn",a.appliedOn);
            String channel=c.text("channel",a.channel,120);
            if (date==null || channel==null) throw ApiError.invalid("请填写投递日期和渠道");
            var old=attachments(a.id);
            var task=new ApplicationTask();
            task.jobId=a.jobId;
            task.purpose="application_archive";
            var unit=task.add(task.purpose,a.id);
            unit.transition("queued",null);
            records.em.persist(task);
            var entries=new ArrayList<Application.Entry>();
            boolean copy=false;
            if (!c.fields().containsKey("files")) old.forEach(f -> entries.add(f.entry()));
            else {
                var seen=new HashSet<UUID>();
                for (var item:Records.objects(c.fields().get("files"),0,30)) {
                    var entry=select(task.id,item,old);
                    UUID source=entry.finalId()!=null?entry.finalId():item.id("fileId",entry.id());
                    if (!seen.add(source)) throw ApiError.invalid("请勿重复选择同一文件");
                    entries.add(entry);
                    if (!"archive".equals(item.fields().get("kind"))) copy=true;
                }
            }
            task.submission=new Application.Plan(a.id,a.version,date.toString(),channel,c.text("notes",a.notes,50000),entries);
            if (!copy) publish(unit);
            return task.view();
        },ApplicationTask.View::id,records::task);
    }

    void publish(ApplicationTask.Unit unit) {
        var task=unit.task;
        var plan=task.submission;
        jobs.lock(task.jobId);
        boolean create=plan.expectedVersion()==0;
        var a=create?new Application():records.em.find(Application.class,plan.id(),jakarta.persistence.LockModeType.PESSIMISTIC_WRITE);
        if (a==null || a.version!=plan.expectedVersion()) {
            copies.finish(task.id,false);
            unit.transition("failed","STALE");
            return;
        }
        copies.finish(task.id,true);
        if (create) {
            a.id=plan.id();
            a.jobId=task.jobId;
            if (!db.sql("select exists(select 1 from application where job_id=?)").param(task.jobId).query(Boolean.class).single())
                jobs.firstApplication(task.jobId);
        }
        a.version++;
        a.appliedOn=java.time.LocalDate.parse(plan.appliedOn());
        a.channel=plan.channel();
        a.notes=plan.notes();
        if (create) records.em.persist(a);
        var old=attachments(a.id);
        for (var f:old) if (plan.files().stream().noneMatch(e -> e.id().equals(f.id))) release(f);
        for (var e:plan.files()) if (old.stream().noneMatch(f -> f.id.equals(e.id()))) records.em.persist(e.attach(a.id));
        unit.resultIds=List.of(a.id);
        unit.transition("completed",null);
        task.submission=null;
    }

    private void release(Application.Attachment f) {
        files.release(f.assetId);
        records.em.remove(f);
    }

    void delete(UUID key,UUID id,Changes c) {
        records.remove("deleteApplication",key,id,c,() -> {
            var a=records.get(Application.class,id,true);
            c.checkVersion(a.version);
            attachments(id).forEach(this::release);
            records.em.remove(a);
        });
    }
}
