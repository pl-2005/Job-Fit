package dev.jobfit.applications;

import dev.jobfit.files.FileService;
import dev.jobfit.jobs.JobService;
import dev.jobfit.shared.api.*;
import static dev.jobfit.applications.Interview.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional
class InterviewService {
    private final Records records;
    private final JobService jobs;
    private final FileService files;

    InterviewService(Records records,JobService jobs,FileService files) {
        this.records=records;
        this.jobs=jobs;
        this.files=files;
    }

    Round round(UUID id,boolean lock) {
        var r=records.get(Round.class,id,lock);
        if (r.position==null) throw ApiError.missing();
        return r;
    }

    private List<Round> ordered(UUID job) {
        return records.em.createQuery("from InterviewRound where jobId=:job and position is not null order by position",Round.class)
            .setParameter("job",job).getResultList();
    }

    private long count(String entity,UUID id) {
        return records.em.createQuery("select count(*) from "+entity+" where roundId=:id"+
            (entity.equals("InterviewMaterial")?" and not removed":""),Long.class).setParameter("id",id).getSingleResult();
    }

    RoundView view(UUID id) {
        var r=round(id,false);
        return new RoundView(id,r.jobId,r.version,r.position,r.interviewedOn,r.types,r.mode,r.result,r.feedback,r.preparation,
            count("InterviewMaterial",id),count("InterviewQuestion",id));
    }

    Window<RoundView> list(UUID job,UUID cursor,int limit) {
        var rows=Records.page(ordered(job),cursor,limit,r -> r.id);
        return new Window<>(rows.items().stream().map(r -> view(r.id)).toList(),rows.nextCursor());
    }

    private void renumber(List<Round> rows) {
        int i=0;
        for (var row:rows) if (!Objects.equals(row.position,++i)) {
            row.position=i;
            row.version++;
        }
    }

    private UUID jobOf(UUID round) {
        return records.em.createQuery("select jobId from InterviewRound where id=:id",UUID.class)
            .setParameter("id",round).getResultStream().findFirst().orElseThrow(ApiError::missing);
    }

    RoundView lockedView(UUID id) {
        jobs.lock(jobOf(id));
        round(id,true);
        return view(id);
    }

    RoundView save(UUID key,UUID job,UUID id,Changes c) {
        c.allow("expectedVersion","position","interviewedOn","mode","types","result","feedback","preparation");
        return records.write(id==null?"createRound":"updateRound",key,Arrays.asList(job,id,c),id==null?201:200,() -> {
            UUID owner=id==null?job:jobOf(id);
            jobs.lock(owner);
            var r=id==null?new Round():round(id,true);
            if (id!=null) c.checkVersion(r.version);
            var rows=new ArrayList<>(ordered(owner));
            rows.remove(r);
            if (!(c.fields().getOrDefault("position",id==null?rows.size()+1:r.position) instanceof Integer pos)
                || pos<1 || pos>rows.size()+1) throw ApiError.invalid("轮次顺序无效");
            r.position=pos;
            r.jobId=owner;
            r.apply(c);
            rows.add(pos-1,r);
            renumber(rows);
            if (id==null) records.em.persist(r);
            return view(r.id);
        },RoundView::id,this::view);
    }

    void delete(UUID key,UUID id,Changes c) {
        records.remove("deleteEmptyRound",key,id,c,() -> {
            jobs.lock(jobOf(id));
            var r=round(id,true);
            c.checkVersion(r.version);
            if (count("InterviewMaterial",id)+count("InterviewQuestion",id)>0)
                throw ApiError.invalid("请先移除本轮素材和问题");
            r.position=null;
            r.version++;
            renumber(ordered(r.jobId));
        });
    }

    Material material(UUID id,boolean lock) {
        var m=records.get(Material.class,id,lock);
        if (m.removed) throw ApiError.missing();
        return m;
    }

    private MaterialView show(Material m) {
        var u=m.unitId==null?null:records.get(ApplicationTask.Unit.class,m.unitId,false);
        return new MaterialView(m.id,m.roundId,m.version,m.kind,m.title,m.assetId==null?null:files.info(m.assetId),
            m.textRevisionId,u==null?null:new Analysis(u.task.id,u.id,u.state,u.resultIds.size(),u.error()));
    }

    Window<MaterialView> materials(UUID round,UUID cursor,int limit) {
        round(round,false);
        var query=records.em.createQuery("from InterviewMaterial where roundId=:round and not removed"+
            (cursor==null?"":" and id>:cursor")+" order by id",Material.class).setParameter("round",round);
        if (cursor!=null) query.setParameter("cursor",cursor);
        return Window.read(query,limit,m -> m.id,this::show);
    }

    private void revise(Material m,Object body) {
        if (!(body instanceof String s) || s.isBlank() || s.codePointCount(0,s.length())>100000 || s.indexOf(0)>=0)
            throw ApiError.invalid("文字内容需为 1–100000 字");
        var r=new Revision();
        r.materialId=m.id;
        r.body=s;
        records.em.persist(r);
        m.textRevisionId=r.id;
    }

    Text text(UUID id) {
        var r=records.get(Revision.class,id,false);
        return new Text(id,r.materialId,r.body);
    }

    void prune() {
        records.em.createQuery("""
            delete from InterviewText t where not exists
            (select 1 from InterviewMaterial m where m.textRevisionId=t.id)
            and not exists (select 1 from InterviewQuestion q join q.sources s where s.textRevisionId=t.id)
            """).executeUpdate();
    }

    MaterialView add(UUID key,UUID round,Changes c) {
        c.allow("kind","title","fileId","text");
        return records.write("addMaterial",key,List.of(round,c),201,() -> {
            round(round,true);
            var m=new Material();
            m.roundId=round;
            m.title=c.text("title",null,255);
            m.kind=c.required("kind",null);
            m.assetId=c.id("fileId",null);
            if (m.title==null || (m.assetId==null)==!c.fields().containsKey("text")) throw ApiError.invalid("请提供标题和一份素材");
            records.em.persist(m);
            if (m.assetId==null) {
                if (!m.kind.equals("text")) throw ApiError.invalid("请输入文字记录");
                revise(m,c.fields().get("text"));
            } else {
                var file=files.bind(m.assetId,"interview");
                if (!file.mimeType().startsWith(m.kind+"/")) throw ApiError.invalid("附件类型不符");
                if (m.kind.equals("text")) revise(m,new String(files.verified(m.assetId),StandardCharsets.UTF_8));
            }
            return show(m);
        },MaterialView::id,id -> show(material(id,false)));
    }

    private void detach(Material m) {
        if (m.unitId!=null) {
            var taskId=records.em.createQuery("select task.id from ApplicationUnit where id=:id",UUID.class)
                .setParameter("id",m.unitId).getSingleResult();
            var task=records.get(ApplicationTask.class,taskId,true);
            var u=task.units.stream().filter(item -> item.id.equals(m.unitId)).findFirst().orElseThrow();
            if (!Set.of("completed","skipped","cancelled").contains(u.state)) u.transition("cancelled",null);
            m.unitId=null;
        }
        m.textRevisionId=null;
        m.version++;
    }

    MaterialView edit(UUID key,UUID id,Changes c) {
        c.allow("expectedVersion","text");
        return records.write("editMaterialText",key,List.of(id,c),200,() -> {
            var m=material(id,true);
            c.checkVersion(m.version);
            if (!m.kind.equals("text")) throw ApiError.invalid("只能修改文本");
            detach(m);
            revise(m,c.fields().get("text"));
            prune();
            return show(m);
        },MaterialView::id,ref -> show(material(ref,false)));
    }

    void remove(UUID key,UUID id,Changes c) {
        records.remove("removeMaterial",key,id,c,() -> {
            var m=material(id,true);
            c.checkVersion(m.version);
            detach(m);
            if (m.assetId!=null) files.release(m.assetId);
            m.removed=true;
            prune();
        });
    }
}
