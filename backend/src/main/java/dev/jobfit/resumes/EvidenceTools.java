package dev.jobfit.resumes;

import dev.jobfit.applications.ReviewTasks;
import dev.jobfit.profile.ResumeMaterials.Fact;
import dev.jobfit.shared.api.ApiError;
import dev.jobfit.shared.agent.AgentReads;
import jakarta.persistence.*;
import java.time.Instant;
import java.util.*;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.ObjectMapper;

@RestController
@Transactional
class EvidenceTools {
    @Entity(name="EvidenceRound") @Table(name="evidence_round")
    static class Round {
        @Id UUID id;
        UUID taskId;
        int roundNo = 1;
        @JdbcTypeCode(SqlTypes.JSON) List<ResumeTask.Supplement> openingState;
        int callCount;
    }
    @Entity(name="EvidenceCall") @Table(name="evidence_call")
    static class Call {
        @Id UUID id = UUID.randomUUID();
        UUID roundId;
        UUID attemptId;
        UUID callId;
        UUID requirementId;
        String digest;
        String toolName;
        @JdbcTypeCode(SqlTypes.JSON) Map<String,Object> response;
        Instant createdAt = Instant.now();
    }

    record Request(UUID taskId,UUID unitId,UUID roundId,UUID confirmationId,UUID callId,String name,Map<String,Object> arguments) {}
    record Search(UUID requirementId,List<String> keywords,Integer limit) {}
    record Detail(UUID experienceId,UUID revisionId,List<String> fieldPaths) {}

    private final AgentReads reads;
    private final ResumeTaskStore store;
    private final EntityManager em;
    private final ObjectMapper json;

    private final dev.jobfit.imports.ImportTasks imports;
    private final ChatTools chat;
    private final ReviewTasks reviews;
    EvidenceTools(ResumeTaskStore store,EntityManager em,ObjectMapper json,ChatTools chat,ReviewTasks reviews,AgentReads reads,dev.jobfit.imports.ImportTasks imports) {
        this.imports=imports;
        this.reads=reads;
        this.reviews = reviews;
        this.chat = chat;
        this.store = store;
        this.em = em;
        this.json = json;
    }

    private static String title(Fact fact) {
        String title = fact.data().getOrDefault("title",fact.data().getOrDefault("label",fact.kind())).toString();
        return title.substring(0,Math.min(160,title.length()));
    }

    private Map<String,?> search(ResumeScope.Snapshot scope,Search args) {
        int limit = args.limit==null ? 5 : args.limit;
        if (args.keywords==null || args.keywords.isEmpty() || args.keywords.size()>5 ||
            args.keywords.stream().anyMatch(s -> s==null || s.isBlank() || s.length()>60) ||
            new HashSet<>(args.keywords).size()!=args.keywords.size() || limit<1 || limit>10 ||
            !scope.requirements().contains(args.requirementId)) throw ApiError.invalid("检索参数无效");
        List<Object> matches = new ArrayList<>();
        for (var fact : scope.facts()) {
            for (var entry : ResumeScope.fields(fact).entrySet()) {
                String value = entry.getValue().toString();
                int index = args.keywords.stream().mapToInt(k -> value.toLowerCase(Locale.ROOT).indexOf(k.toLowerCase(Locale.ROOT)))
                    .filter(i -> i>=0).min().orElse(-1);
                if (index<0) continue;
                String snippet = entry.getKey()+" "+value.substring(Math.max(0,index-120),Math.min(value.length(),index+300));
                matches.add(Map.of("experienceId",fact.id().toString(),"revisionId",fact.revisionId().toString(),
                    "kind",fact.kind(),"title",title(fact),"snippet",snippet));
                break;
            }
            if (matches.size()>=limit) break;
        }
        return Map.of("matches",matches);
    }

    private Map<String,?> detail(ResumeScope.Snapshot scope,Detail args) {
        var fact = scope.facts().stream().filter(f -> f.id().equals(args.experienceId) &&
            f.revisionId().equals(args.revisionId)).findFirst().orElseThrow(ApiError::missing);
        var fields = ResumeScope.fields(fact);
        if (args.fieldPaths!=null && (args.fieldPaths.isEmpty() || args.fieldPaths.size()>10 ||
            new HashSet<>(args.fieldPaths).size()!=args.fieldPaths.size() || !fields.keySet().containsAll(args.fieldPaths)))
            throw ApiError.invalid("请核对字段范围");
        return Map.of("experienceId",fact.id().toString(),"revisionId",fact.revisionId().toString(),
            "kind",fact.kind(),"title",title(fact),"fields",fields.entrySet().stream()
                .filter(e -> args.fieldPaths==null || args.fieldPaths.contains(e.getKey())).limit(100)
                .map(e -> Map.of("path",e.getKey(),"value",e.getValue())).toList());
    }

    List<Call> calls(UUID taskId) {
        return em.createQuery("from EvidenceCall where roundId in (select id from EvidenceRound where taskId=:id) order by createdAt",Call.class)
            .setParameter("id",taskId).getResultList();
    }

    record Citation(UUID requirement,UUID revision) {}

    Map<Citation,Set<String>> disclosed(ResumeTask.Unit unit) {
        var result = new HashMap<Citation,Set<String>>();
        for (var call : calls(unit.task.id)) {
            if (!call.roundId.equals(unit.roundId)) continue;
            var data = json.valueToTree(call.response.get("data"));
            if (data.has("matches")) {
                for (var match : data.get("matches"))
                    result.computeIfAbsent(new Citation(call.requirementId,UUID.fromString(match.get("revisionId").asString())),
                        k -> new HashSet<>())
                        .add(match.get("snippet").asString().split(" ",2)[0]);
            } else {
                var paths = result.computeIfAbsent(new Citation(call.requirementId,UUID.fromString(data.get("revisionId").asString())),
                    k -> new HashSet<>());
                for (var field : data.get("fields")) paths.add(field.get("path").asString());
            }
        }
        return result;
    }

    private Map<String,Object> context(UUID attempt,Request request) {
        if (request.callId==null || request.arguments==null) throw ApiError.missing();
        WorkspaceSources.Context ctx;
        boolean scan=false;
        if (attempt.equals(request.taskId) && attempt.equals(request.unitId)) {
            var scope=imports.queryScope(attempt,request.confirmationId);
            ctx=new WorkspaceSources.Context(scope.purpose(),null,null,scope.batch(),null);
            scan=scope.vision() && reads.allows(scope.purpose(),"read_scan","current");
        } else if (reviews.attempt(attempt)) {
            var purpose=reviews.checkProfileLookup(attempt,request.confirmationId,request.taskId,request.unitId,request.roundId);
            var job=em.createNativeQuery("select job_id from interview_round where id=? and position is not null",UUID.class)
                .setParameter(1,request.roundId).getSingleResult();
            ctx=new WorkspaceSources.Context(purpose,null,(UUID)job,null,request.roundId);
        } else {
            var unit=store.authorized(attempt,request.confirmationId);
            if (!unit.id.equals(request.unitId) || !unit.task.id.equals(request.taskId) || unit.task.chatInput!=null ||
                !Objects.equals(unit.roundId,request.roundId)) throw ApiError.missing();
            store.verified(unit);
            ctx=chat.resumeContext(unit.task);
        }
        Map<String,Object> data;
        if ("scan".equals(request.arguments.get("source"))) {
            if (!scan || !request.arguments.keySet().equals(Set.of("source","refId"))) throw ApiError.missing();
            data=imports.scan(attempt,request.confirmationId,UUID.fromString((String)request.arguments.get("refId")));
        } else if (scan && "catalog".equals(request.arguments.get("source"))) {
            var names=new ArrayList<>(chat.sources(ctx.purpose()));
            names.add("scan");
            data=Map.of("sources",names);
        } else data=chat.context(ctx,request.arguments);
        return Map.of("callId",request.callId,"data",data);
    }

    @PostMapping("/internal/v1/business/executions/{attempt}/tools")
    Map<String,Object> invoke(@PathVariable UUID attempt,@RequestBody Request request) {
        if ("read_context".equals(request.name)) return context(attempt,request);
        if ("search_workspace".equals(request.name) && reviews.attempt(attempt)) {
            var purpose=reviews.checkProfileLookup(attempt,request.confirmationId,request.taskId,request.unitId,request.roundId);
            return chat.interviewProfile(request,purpose);
        }
        var unit = store.authorized(attempt,request.confirmationId);
        if (unit.task.chatInput!=null) {
            store.checkLatest(unit.task);
            store.verified(unit);
            return chat.invoke(unit,request);
        }
        reads.require(unit.task.purpose,"read_selection","current");
        if (!unit.task.purpose.equals("evidence_lookup") || !unit.task.id.equals(request.taskId) ||
            !unit.id.equals(request.unitId) || !unit.roundId.equals(request.roundId) || request.callId==null)
            throw ApiError.missing();
        var scope = store.verified(unit);
        var round = em.find(Round.class,request.roundId,LockModeType.PESSIMISTIC_WRITE);
        String digest = ResumeScope.hash(request);
        for (var previous : calls(round.taskId)) {
            if (previous.attemptId.equals(attempt) && previous.callId.equals(request.callId)) {
                if (!previous.digest.equals(digest)) throw ResumeScope.stale();
                return previous.response;
            }
        }
        if (round.callCount>=3) throw new ApiError.Failure(409,"BUDGET_EXHAUSTED","本轮补查次数已用完",Map.of());
        Map<String,?> data;
        var call = new Call();
        try {
            data = switch(request.name) {
                case "search_confirmed_experiences" -> {
                    var args = json.convertValue(request.arguments,Search.class);
                    call.requirementId = args.requirementId;
                    yield search(scope,args);
                }
                case "read_confirmed_experience" -> {
                    var args = json.convertValue(request.arguments,Detail.class);
                    call.requirementId = calls(unit.task.id).reversed().stream()
                        .filter(c -> round.id.equals(c.roundId))
                        .filter(c -> c.response.get("data") instanceof Map<?,?> d && d.get("matches") instanceof List<?> hits
                            && hits.stream().anyMatch(m -> m instanceof Map<?,?> hit &&
                                args.revisionId.toString().equals(hit.get("revisionId"))))
                        .map(c -> c.requirementId).findFirst()
                        .orElseThrow(() -> ApiError.invalid("请先检索候选经历"));
                    yield detail(scope,args);
                }
                default -> throw ApiError.invalid("未知工具");
            };
        } catch (IllegalArgumentException | NullPointerException e) { throw ApiError.invalid("工具参数无效"); }
        call.roundId = round.id;
        call.attemptId = attempt;
        call.callId = request.callId;
        call.digest = digest;
        call.toolName = request.name;
        round.callCount++;
        call.response = Map.of("callId",request.callId.toString(),"remaining",3-round.callCount,
            "outcome",List.of().equals(data.get("matches"))?"no_match":"succeeded","data",data);
        em.persist(call);
        return call.response;
    }
}
