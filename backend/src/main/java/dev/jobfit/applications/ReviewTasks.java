package dev.jobfit.applications;

import dev.jobfit.files.*;
import dev.jobfit.shared.agent.*;
import dev.jobfit.shared.api.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

@Service
public class ReviewTasks {
    public record Request(String purpose,UUID roundId,List<UUID> materialIds,Integer expectedConfigRevision) {}
    record Input(UUID refId,UUID roundId,UUID fileId,String mimeType,String sha256,long byteSize,String title,String text) {
        String kind() { return text==null?"media":"interview_text"; }
    }
    record ScopeItem(UUID id,String kind,UUID revisionId,String label,String sha256,String previewText) {}
    record MaterialRef(UUID refId,String kind,UUID entityId,UUID revisionId,String sha256,String mimeType,long byteSize) {}
    record Preview(UUID id,UUID unitId,String purpose,Map<String,Object> route,List<ScopeItem> materials,
                   String inputHash,String state,int version) {}
    private final AgentReads reads;
    private final Records records;
    private final InterviewService interviews;
    private final FileService files;
    private final ArchiveCopies copies;
    private final AgentGateway agent;
    private final TransactionTemplate tx;

    ReviewTasks(Records records,InterviewService interviews,FileService files,ArchiveCopies copies,
                AgentGateway agent,TransactionTemplate tx,AgentReads reads) {
        this.reads=reads;
        this.records=records;
        this.interviews=interviews;
        this.files=files;
        this.copies=copies;
        this.agent=agent;
        this.tx=tx;
    }

    public boolean owns(UUID id) { return exists("task.id",id); }
    public boolean confirmation(UUID id) { return exists("confirmationId",id); }
    public boolean attempt(UUID id) { return exists("attemptId",id); }

    private boolean exists(String field,UUID id) {
        return !records.em.createQuery("select id from ApplicationUnit where "+field+"=:id",UUID.class)
            .setParameter("id",id).setMaxResults(1).getResultList().isEmpty();
    }

    @Transactional
    public Object view(UUID id) { return records.task(id); }

    @Transactional
    public Object log(UUID id) {
        var task=records.get(ApplicationTask.class,id,false);
        var rows=new ArrayList<Map<String,Object>>();
        for (var u:task.units) rows.add(Map.of("seq",""+(rows.size()+1),"at",task.updatedAt,
            "phase",u.state,"summary",u.purpose,"unitId",u.id,"attemptId",u.attemptId,"stage",u.purpose));
        return new Window<>(rows,null);
    }

    ApplicationTask.Unit unit(String field,UUID id,boolean lock) {
        var row=records.em.createQuery("select task.id,targetId,purpose from ApplicationUnit where "+field+"=:id",Object[].class)
            .setParameter("id",id).getResultStream().findFirst().orElseThrow(ApiError::missing);
        if (lock && !row[2].equals("application_archive")) interviews.material((UUID)row[1],true);
        var task=records.get(ApplicationTask.class,(UUID)row[0],lock);
        return task.units.stream().filter(u -> id.equals(switch(field) {
            case "attemptId" -> u.attemptId;
            case "confirmationId" -> u.confirmationId;
            default -> u.id;
        })).findFirst().orElseThrow(ApiError::missing);
    }

    private Input input(ApplicationTask.Unit u) {
        reads.require(u.purpose,"interview_text".equals(u.purpose)?"read_transcript":"read_media","current");
        var m=interviews.material(u.targetId,false);
        if (!u.id.equals(m.unitId) || !Objects.equals(m.textRevisionId,u.revisionId)) throw ApiError.missing();
        if (m.textRevisionId!=null) {
            String text=interviews.text(m.textRevisionId).text();
            var bytes=text.getBytes(StandardCharsets.UTF_8);
            return new Input(m.id,m.roundId,null,"text/plain",
                FileService.digest(bytes),bytes.length,m.title,text);
        }
        var file=files.info(m.assetId);
        return new Input(m.id,m.roundId,file.id(),file.mimeType(),
            file.sha256(),file.byteSize(),m.title,null);
    }

    private String hash(ApplicationTask.Unit u,Input input) {
        return FileService.digest(records.json.writeValueAsBytes(List.of(u.id,u.purpose,new TreeMap<>(u.route),
            input.refId,input.roundId,input.mimeType,u.revisionId==null?input.fileId:u.revisionId,input.sha256)));
    }

    private Input checked(ApplicationTask.Unit u) {
        var in=input(u);
        if (!hash(u,in).equals(u.inputHash)) throw ApiError.invalid("素材已更改");
        return in;
    }

    private void prepare(ApplicationTask.Unit u,Map<String,Object> route,Integer expectedConfigRevision) {
        AgentGateway.checkRevision(route,expectedConfigRevision);
        u.route=route;
        u.confirmationId=UUID.randomUUID();
        u.inputHash=hash(u,input(u));
        u.transition(expectedConfigRevision==null?"awaiting_confirmation":"queued",null);
    }

    public Object create(UUID key,Request request) {
        var ids=request.materialIds;
        if (request.roundId==null || ids==null || ids.isEmpty() || ids.size()>100 || ids.stream().anyMatch(Objects::isNull)
            || new HashSet<>(ids).size()!=ids.size()) throw ApiError.invalid("请选择本轮素材");
        var routes=new HashMap<String,Map<String,Object>>();
        for (var id:ids) {
            var m=interviews.material(id,false);
            if (!m.roundId.equals(request.roundId) || !(request.purpose.equals("interview_review") || m.purpose().equals(request.purpose)))
                throw ApiError.invalid("请核对素材和轮次");
            routes.computeIfAbsent(m.purpose(),agent::route);
        }
        return tx.execute(s -> records.write("createTask",key,request,202,() -> {
            var task=new ApplicationTask();
            task.jobId=interviews.round(request.roundId,true).jobId;
            task.purpose=request.purpose;
            for (var id:ids) {
                var m=interviews.material(id,true);
                if (m.unitId!=null && Set.of("awaiting_confirmation","queued","running","unknown").contains(
                    records.get(ApplicationTask.Unit.class,m.unitId,false).state)) throw ApiError.invalid("素材已有未结束的任务");
                var u=task.add(m.purpose(),m.id);
                m.unitId=u.id;
                u.revisionId=m.textRevisionId;
                prepare(u,routes.get(u.purpose),request.expectedConfigRevision);
            }
            records.em.persist(task);
            return task.view();
        },ApplicationTask.View::id,records::task));
    }

    @Transactional
    public Object preview(UUID id) {
        var u=unit("confirmationId",id,false);
        var in=checked(u);
        String label=in.title;
        if (in.fileId!=null) {
            var file=files.info(in.fileId);
            label=file.name();
        }
        var scope=new ScopeItem(in.refId,in.kind(),u.revisionId,label,in.sha256,in.text);
        return new Preview(id,u.id,u.purpose,u.route,List.of(scope),u.inputHash,
            switch(u.state) { case "awaiting_confirmation" -> "pending"; case "skipped" -> "skipped"; default -> "confirmed"; },
            u.attemptNo);
    }

    public Object decide(UUID key,UUID id,Decision d) {
        boolean confirm="confirm".equals(d.action());
        if (!confirm && !"skip".equals(d.action())) throw ApiError.invalid("请确认或跳过");
        var current=tx.execute(s -> unit("confirmationId",id,false));
        if (confirm && current.state.equals("awaiting_confirmation") && !current.route.equals(agent.route(current.purpose)))
            throw ApiError.invalid("模型配置已变化，请跳过后重新整理");
        return tx.execute(s -> records.write("decideConfirmation",key,List.of(id,d),202,() -> {
            var u=unit("confirmationId",id,true);
            if (!u.state.equals("awaiting_confirmation") || u.attemptNo!=d.expectedVersion() ||
                !u.inputHash.equals(d.inputHash())) throw ApiError.invalid("确认已过期");
            if (confirm) checked(u);
            u.transition(confirm?"queued":"skipped",null);
            return u.task.view();
        },ApplicationTask.View::id,records::task));
    }

    public Object act(UUID key,UUID task,UUID id,int version,String action,Integer expectedConfigRevision) {
        var old=tx.execute(s -> unit("id",id,false));
        var route=!old.archive() && !"reconcile".equals(action)?agent.route(old.purpose):null;
        return tx.execute(s -> records.write("taskUnitAction",key,Arrays.asList(task,id,version,action,expectedConfigRevision),202,() -> {
            var u=unit("id",id,true);
            if (!u.task.id.equals(task) || u.task.version!=version || action==null || !u.actions().contains(action))
                throw ApiError.invalid("任务已更新，请刷新");
            if ("cancel".equals(action)) {
                copies.finish(task,false);
                u.transition("cancelled",null);
            } else if ("reconcile".equals(action)) {
                checked(u);
                u.transition("running",null);
            } else {
                u.attemptId=UUID.randomUUID();
                u.attemptNo++;
                u.startedAt=u.finishedAt=null;
                if (u.archive()) u.transition("queued",null);
                else prepare(u,route,expectedConfigRevision);
            }
            return u.task.view();
        },ApplicationTask.View::id,records::task));
    }

    Map<String,Object> submit(ApplicationTask.Unit u) {
        var in=checked(u);
        var ref=new MaterialRef(in.refId,in.kind(),in.refId,u.revisionId,in.sha256,in.mimeType,in.byteSize);
        return Map.of("taskId",u.task.id,"unitId",u.id,"attemptId",u.attemptId,"confirmationId",u.confirmationId,
            "operation",u.purpose,"route",u.route,"inputHash",u.inputHash,"materials",List.of(ref),
            "input",Map.of("kind",u.purpose,"params",Map.of("materialRefId",in.refId,"roundId",in.roundId)));
    }

    private ApplicationTask.Unit authorized(UUID attempt,UUID confirmation) {
        var u=unit("attemptId",attempt,true);
        if (!"running".equals(u.state) || !confirmation.equals(u.confirmationId)) throw ApiError.missing();
        return u;
    }

    @Transactional
    public String checkProfileLookup(UUID attempt,UUID confirmation,UUID task,UUID unitId,UUID round) {
        var u=authorized(attempt,confirmation);
        if (u.archive() || !u.id.equals(unitId) || !u.task.id.equals(task) || !checked(u).roundId.equals(round))
            throw ApiError.missing();
        return u.purpose;
    }

    @Transactional
    public Object material(UUID attempt,UUID confirmation,UUID ref) {
        var in=checked(authorized(attempt,confirmation));
        if (!ref.equals(in.refId)) throw ApiError.missing();
        if (in.text!=null) return in.text.getBytes(StandardCharsets.UTF_8);
        return ResponseEntity.ok().contentLength(in.byteSize).body(new InputStreamResource(files.open(in.fileId)));
    }

    @Transactional
    public Map<String,Object> authorize(UUID attempt,UUID confirmation,String hash) {
        var u=authorized(attempt,confirmation);
        checked(u);
        if (!hash.equals(u.inputHash)) throw ApiError.missing();
        return Map.of("confirmationId",confirmation,"inputHash",hash,"route",u.route);
    }
}
