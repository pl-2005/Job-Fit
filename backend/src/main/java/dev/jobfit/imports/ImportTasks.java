package dev.jobfit.imports;

import static dev.jobfit.imports.ImportData.*;
import dev.jobfit.shared.api.ApiError;
import dev.jobfit.shared.agent.AgentReads;
import dev.jobfit.shared.agent.AgentGateway;
import dev.jobfit.shared.agent.Decision;
import dev.jobfit.shared.command.CommandLog;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.*;
import java.util.*;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.SerializationFeature;
import tools.jackson.databind.json.JsonMapper;

/** 协调导入任务的预览确认、异步调度和结果接纳。 */
@Service
public class ImportTasks {
    public record Request(String purpose, UUID batchId, List<UUID> unitIds, Integer expectedConfigRevision) {}
    record Material(UUID id,String kind,UUID revisionId,String label,String sha256,
                    Map<String,Object> locator,String previewText) {}
    record Preview(UUID id, UUID unitId, String purpose, Map<String,Object> route,
                   List<Material> materials, String inputHash, String state, int version) {}
    record Step(UUID id,String kind,Map<String,Object> target,String state,List<?> resultRefs,ApiError error,
                String purpose,Object latestAttempt,List<String> allowedActions,Object waitingFor,List<?> dependencies) {}
    record View(UUID id,int version,String purpose,String state,List<Step> units,Instant updatedAt,
                String lastEventId,List<UUID> pendingConfirmationIds,String outcome) {}

    private final AgentReads reads;
    private final AgentGateway agent;
    private final ImportRepository repo;
    private final DocumentReader reader;
    private final Candidates candidates;
    private final TransactionTemplate tx;
    private final CommandLog commands;
    private final ObjectMapper json = JsonMapper.builder().enable(SerializationFeature.ORDER_MAP_ENTRIES_BY_KEYS).build();

    ImportTasks(AgentGateway agent,ImportRepository repo,DocumentReader reader,Candidates candidates,
                TransactionTemplate tx,CommandLog commands,AgentReads reads) {
        this.reads=reads;
        this.agent = agent;
        this.repo = repo;
        this.reader = reader;
        this.candidates = candidates;
        this.tx = tx;
        this.commands = commands;
    }

    private String hash(byte[] bytes) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes)); }
        catch (Exception e) { throw new IllegalStateException(e); }
    }

    View view(ImportTask task) {
        var error = task.errorCode==null ? null : new ApiError(task.errorCode,
            "整理未完成。请核对来源与配置，发送结果不明时请勿重复提交。",Map.of());
        var step = new Step(task.id,task.purpose,Map.of("kind","import_batch","id",task.batchId),
            task.state,List.of(),error,task.purpose,null,List.of(),null,List.of());
        String outcome = switch(task.state) {
            case "completed" -> "succeeded";
            case "failed","skipped" -> task.state;
            default -> null;
        };
        return new View(task.id,task.version,task.purpose,task.state,List.of(step),task.updatedAt,String.valueOf(task.version),
            task.state.equals("awaiting_confirmation") ? List.of(task.confirmationId) : List.of(),outcome);
    }

    ImportTask task(UUID id) { return repo.get(ImportTask.class,id); }

    private ImportTask byConfirmation(UUID id) {
        return repo.byConfirmation(id);
    }

    void check(ImportTask t) {
        var batch = repo.get(Batch.class,t.batchId);
        batch.editable();
        batch.check(t.batchVersion);
    }

    /** 按批次版本、任务用途和授权单元范围读取待发送内容。 */
    byte[] content(ImportTask task, UUID id) {
        check(task);
        reads.require(task.purpose,"ocr".equals(task.purpose)?"read_scan":"read_import","current");
        if (!task.unitIds.contains(id.toString())) throw ApiError.missing();
        var unit = repo.get(Unit.class,id);
        var source = repo.source(task.batchId,unit.sourceId);
        if (task.purpose.equals("ocr") && unit.state.equals("needs_ocr"))
            return reader.scan(source.assetId,(int)unit.locator.get("page"));
        if (task.purpose.equals("import_extract") && unit.state.equals("ready"))
            return repo.get(Revision.class,unit.currentTextRevisionId).body.getBytes(StandardCharsets.UTF_8);
        throw ApiError.invalid("所选材料状态不适用");
    }

    private List<Material> materials(ImportTask t) {
        boolean scan = t.purpose.equals("ocr");
        return t.unitIds.stream().map(UUID::fromString).map(id -> {
            var u = repo.get(Unit.class,id);
            var bytes = content(t,id);
            return new Material(id,scan ? "scan_page" : "import_text",u.currentTextRevisionId,
                scan ? "扫描页" : "导入原文",hash(bytes),u.locator,scan ? null : new String(bytes,StandardCharsets.UTF_8));
        }).toList();
    }

    /** 将批次版本、用途、模型路由和材料快照绑定到同一次确认。 */
    private String digest(ImportTask t,List<Material> scope) {
        return hash(json.writeValueAsBytes(List.of(t.batchId,t.batchVersion,t.purpose,t.route,scope)));
    }

    public View create(UUID key,Request r) {
        if (r.purpose()==null || !Set.of("ocr","import_extract","import_parse").contains(r.purpose()) || r.batchId()==null
            || r.unitIds()==null || r.unitIds().isEmpty() || r.unitIds().size()>10000 ||
            r.unitIds().stream().anyMatch(Objects::isNull) || new HashSet<>(r.unitIds()).size()!=r.unitIds().size())
            throw ApiError.invalid("请选择需要整理的材料");
        var task = new ImportTask();
        task.batchId = r.batchId();
        task.batchVersion = repo.get(Batch.class,r.batchId()).version;
        task.purpose = r.purpose();
        task.unitIds = r.unitIds().stream().map(UUID::toString).toList();
        if (task.purpose.equals("import_parse")) {
            for (UUID id : r.unitIds()) {
                var u = repo.get(Unit.class,id);
                repo.source(task.batchId,u.sourceId);
                if (!u.state.equals("failed")) throw ApiError.invalid("只能重试失败单元");
            }
            task.state = "queued";
            task.confirmationId = null;
        } else {
            task.route = agent.route(task.purpose);
            task.inputHash = digest(task,materials(task));
        }
        return tx.execute(s -> commands.execute("createTask",key,r,202,() -> {
            repo.lock(task.batchId).check(task.batchVersion);
            if (r.expectedConfigRevision()!=null && !task.purpose.equals("import_parse")) {
                AgentGateway.checkRevision(task.route,r.expectedConfigRevision());
                task.transition("queued");
            }
            repo.persist(task);
            return view(task);
        },View::id,ref -> view(task(json.readValue(ref,UUID.class)))));
    }

    public View get(UUID id) { return view(task(id)); }

    private ImportTask authorized(UUID id, UUID confirmation) {
        var t = task(id);
        if (!confirmation.equals(t.confirmationId) || !t.state.equals("running")) throw ApiError.missing();
        check(t);
        return t;
    }

    public record Scope(String purpose,UUID batch,boolean vision) {}

    public Scope queryScope(UUID id,UUID confirmation) {
        var task=authorized(id,confirmation);
        return new Scope(task.purpose,task.batchId,Boolean.TRUE.equals(task.route.get("imageVision")));
    }

    public Map<String,Object> scan(UUID id,UUID confirmation,UUID ref) {
        var task=authorized(id,confirmation);
        reads.require(task.purpose,"read_scan","current");
        if (!Boolean.TRUE.equals(task.route.get("imageVision")) || !task.unitIds.contains(ref.toString()))
            throw ApiError.missing();
        var unit=repo.get(Unit.class,ref);
        var source=repo.source(task.batchId,unit.sourceId);
        if (source.assetId==null || !(unit.locator.get("page") instanceof Number n))
            return Map.of("available",false);
        return Map.of("available",true,"image",Base64.getEncoder().encodeToString(reader.scan(source.assetId,n.intValue())));
    }

    public byte[] material(UUID id, UUID confirmation, UUID ref) {
        return content(authorized(id,confirmation),ref);
    }

    public Map<String,Object> authorize(UUID id, UUID confirmation, String inputHash) {
        var t = authorized(id,confirmation);
        if (!t.inputHash.equals(inputHash)) throw ApiError.missing();
        return Map.of("confirmationId",confirmation,"inputHash",inputHash,"route",t.route);
    }

    public Preview preview(UUID id) {
        var t = byConfirmation(id);
        var scope = materials(t);
        if (!t.inputHash.equals(digest(t,scope))) throw conflict();
        return new Preview(id,t.id,t.purpose,t.route,scope,t.inputHash,
            t.state.equals("awaiting_confirmation") ? "pending" : t.state.equals("skipped") ? "skipped" : "confirmed",t.version);
    }

    public View decide(UUID key,UUID id,Decision decision) {
        if ("confirm".equals(decision.action())) {
            var current = byConfirmation(id);
            if (current.state.equals("awaiting_confirmation") && !current.route.equals(agent.route(current.purpose)))
                throw new ApiError.Failure(409,"CONFIRMATION_STALE","模型服务配置已变化，请重新预览",Map.of());
        }
        return tx.execute(s -> commands.execute("decideConfirmation",key,List.of(id,decision),202,() -> {
            var task = byConfirmation(id);
            repo.lockTask(task);
            repo.lock(task.batchId).check(task.batchVersion);
            if (!task.state.equals("awaiting_confirmation") || task.version!=decision.expectedVersion()
                || !task.inputHash.equals(decision.inputHash())) throw conflict();
            if ("confirm".equals(decision.action())) task.transition("queued");
            else if ("skip".equals(decision.action())) task.transition("skipped");
            else throw ApiError.invalid("无效操作");
            return view(task);
        },View::id,ref -> view(task(json.readValue(ref,UUID.class)))));
    }

    /** 派发前复核材料范围和模型路由，再为 Agent 生成材料引用。 */
    private Map<String,Object> submission(ImportTask t) {
        var scope = materials(t);
        if (!t.inputHash.equals(digest(t,scope)) || !t.route.equals(agent.route(t.purpose))) throw conflict();
        var refs = scope.stream().map(m -> {
            Map<String,Object> ref = new HashMap<>();
            ref.put("refId",m.id()); ref.put("entityId",m.id()); ref.put("revisionId",m.revisionId());
            ref.put("kind",m.kind()); ref.put("locator",m.locator()); ref.put("sha256",m.sha256());
            ref.put("mimeType",m.previewText()==null ? "image/png" : "text/plain");
            ref.put("byteSize",content(t,m.id()).length);
            return ref;
        }).toList();
        String param = t.purpose.equals("ocr") ? "pageRefIds" : "textRefIds";
        return Map.of("taskId",t.id,"unitId",t.id,"attemptId",t.id,"operation",t.purpose,"route",t.route,
            "inputHash",t.inputHash,"confirmationId",t.confirmationId,"materials",refs,
            "input",Map.of("kind",t.purpose,"params",Map.of(param,t.unitIds)));
    }

    /** 以提交时的批次版本和授权单元为边界接纳 Agent 结果。 */
    private void accept(ImportTask task,JsonNode result) {
        var b = repo.lock(task.batchId);
        b.check(task.batchVersion);
        var allowed = new HashSet<>(task.unitIds.stream().map(UUID::fromString).toList());
        if (task.purpose.equals("ocr")) {
            for (var page : result.get("pages")) {
                var id = UUID.fromString(page.get("refId").asString());
                if (!allowed.remove(id)) throw conflict();
                var u = repo.get(Unit.class,id);
                String text = DocumentReader.trim(page.get("text").asString());
                if (text.isEmpty()) continue;
                ImportService.checkText(text);
                u.version++;
                repo.persist(u.revise(text,"ocr"));
                repo.source(b.id,u.sourceId).summarize(repo.units(u.sourceId));
            }
        } else {
            for (var proposal : result.get("candidates")) {
                List<UUID> ids = new ArrayList<>();
                for (var source : proposal.get("sources")) ids.add(UUID.fromString(source.get("refId").asString()));
                candidates.add(b.id,new Candidates.Proposal(proposal.get("kind").asString(),
                    json.convertValue(proposal.get("data"),new tools.jackson.core.type.TypeReference<Map<String,Object>>(){}),ids),allowed);
            }
            b.state = "review";
        }
        b.version++;
    }

    private void retryParse(ImportTask t) {
        var recovered = new LinkedHashMap<UUID,DocumentReader.Part>();
        for (String raw : t.unitIds) {
            var unit = repo.get(Unit.class,UUID.fromString(raw));
            var source = repo.source(t.batchId,unit.sourceId);
            var parts = reader.read(source.assetId,source.pastedText);
            parts.stream().filter(p -> p.locator().equals(unit.locator) && p.state().equals("ready"))
                .findFirst().ifPresent(p -> recovered.put(unit.id,p));
        }
        tx.executeWithoutResult(s -> {
            var b = repo.lock(t.batchId);
            b.check(t.batchVersion);
            for (var entry : recovered.entrySet()) {
                var u = repo.get(Unit.class,entry.getKey());
                u.version++;
                repo.persist(u.revise(entry.getValue().text(),"local"));
                repo.source(b.id,u.sourceId).summarize(repo.units(u.sourceId));
            }
            if (!recovered.isEmpty()) b.version++;
            var current = task(t.id);
            if (recovered.size()!=t.unitIds.size()) {
                current.errorCode = "PARSE_FAILED";
                current.transition("failed");
            } else current.transition("completed");
        });
    }

    /** 提交已排队的任务、轮询运行中的尝试，并在结果不明时记录未知状态。 */
    @Scheduled(fixedDelay=1200)
    void dispatch() {
        var tasks = repo.activeTasks();
        for (var t : tasks) {
            try {
                boolean submit = t.state.equals("queued");
                if (submit) tx.executeWithoutResult(s -> {
                    var locked = task(t.id);
                    repo.lockTask(locked);
                    if (!locked.state.equals("queued")) throw conflict();
                    locked.transition("running");
                });
                if (t.purpose.equals("import_parse")) {
                    retryParse(t);
                    continue;
                }
                var reply = submit ? agent.submit(submission(t)) : agent.poll(t.id);
                if (!t.inputHash.equals(reply.get("inputHash").asString()) || !t.id.toString().equals(reply.get("attemptId").asString()))
                    throw conflict();
                var phase = reply.get("phase").asString();
                if (phase.equals("completed")) {
                    tx.executeWithoutResult(s -> {
                        var active = task(t.id);
                        accept(active,reply.get("output").get("result"));
                        active.transition("completed");
                    });
                    try { agent.cleanup(t.id); } catch (Exception ignored) { /* Agent will expire the payload. */ }
                } else if (!Set.of("running","accepted").contains(phase) || t.updatedAt.isBefore(Instant.now().minusSeconds(300)))
                    fail(t.id,phase.equals("failed") ? "failed" : "unknown");
            } catch (Exception e) { fail(t.id,e instanceof ApiError.Failure ? "failed" : "unknown"); }
        }
    }

    private void fail(UUID id,String state) {
        tx.executeWithoutResult(s -> {
            var t = task(id);
            if (!t.state.equals("running")) return;
            t.errorCode = "IMPORT_"+state.toUpperCase(Locale.ROOT);
            t.transition(state);
        });
    }
}
