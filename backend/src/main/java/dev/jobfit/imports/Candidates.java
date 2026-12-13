package dev.jobfit.imports;

import static dev.jobfit.imports.ImportData.*;
import dev.jobfit.profile.ProfileImports;
import dev.jobfit.shared.api.ApiError;
import dev.jobfit.shared.command.CommandLog;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;

/** 管理导入候选、证据关联和人工核对结果。 */
@Service
@Transactional
class Candidates {
    record Page(List<CandidateView> items, String nextCursor) {}
    record Proposal(String kind, Map<String,Object> data, List<UUID> unitIds) {}
    private final ImportRepository repo;
    private final ProfileImports profiles;
    private final CommandLog commands;
    private final ObjectMapper json;

    Candidates(ImportRepository repo, ProfileImports profiles, CommandLog commands, ObjectMapper json) {
        this.repo = repo;
        this.profiles = profiles;
        this.commands = commands;
        this.json = json;
    }

    UUID add(UUID batch, Proposal proposal, Set<UUID> allowed) {
        if (proposal.unitIds()==null || proposal.unitIds().isEmpty() || proposal.unitIds().size()>100
                || !allowed.containsAll(proposal.unitIds())) throw ApiError.invalid("候选来源不在已核准范围内");
        profiles.validate(proposal.kind(),proposal.data());
        var c = new Candidate();
        c.batchId = batch;
        c.kind = proposal.kind();
        c.extracted = proposal.data();
        c.conflictRevisionId = profiles.match(c.kind,c.extracted);
        repo.persist(c);
        int pos = 0;
        for (UUID id : proposal.unitIds()) {
            var u = repo.get(Unit.class,id);
            repo.source(batch,u.sourceId);
            if (!"ready".equals(u.state)) throw conflict();
            repo.attach(c.id,++pos,id);
        }
        return c.id;
    }

    CandidateView get(UUID batch,UUID id) {
        Candidate c = repo.get(Candidate.class,id);
        if (!batch.equals(c.batchId)) throw ApiError.missing();
        var sources = repo.evidence(id);
        return new CandidateView(c.id,c.version,c.kind,c.extracted,c.corrected,profiles.oldValue(c.conflictRevisionId),
            c.conflictRevisionId,c.decision,sources,c.disposition,c.decisionFieldPaths);
    }

    Page list(UUID batch, UUID cursor, int limit) {
        repo.get(Batch.class,batch);
        if (limit<1 || limit>100) throw ApiError.invalid("分页大小无效");
        var ids = repo.candidateIds(batch,cursor,limit);
        return new Page(ids.stream().limit(limit).map(id -> get(batch,id)).toList(),
            ids.size()>limit ? ids.get(limit-1).toString() : null);
    }

    CandidateView edit(UUID key, UUID batch, UUID id, Choice choice) {
        return commands.execute("editImportCandidate",key,List.of(batch,id,choice),200,() -> {
            repo.lock(batch);
            update(batch,id,choice,false);
            return get(batch,id);
        },CandidateView::id,ref -> get(batch,id));
    }

    private Candidate update(UUID batch, UUID id, Choice choice, boolean applying) {
        var c = repo.get(Candidate.class,id);
        if (!batch.equals(c.batchId)) throw ApiError.missing();
        c.check(choice.expectedVersion());
        if (!"pending".equals(c.disposition)) throw conflict();
        if (choice.corrected()!=null) {
            profiles.validate(c.kind,choice.corrected());
            c.corrected = choice.corrected();
            if (!applying) {
                var target = profiles.match(c.kind,c.corrected);
                if (!Objects.equals(target,c.conflictRevisionId)) {
                    c.conflictRevisionId = target;
                    c.decision = null;
                    c.decisionFieldPaths = List.of();
                }
            }
        }
        if (choice.decision()!=null) {
            if (!Set.of("add","skip","supplement","replace").contains(choice.decision()))
                throw ApiError.invalid("核对决定无效");
            c.decision = choice.decision();
        } else if (applying) throw ApiError.invalid("缺少决定");
        if (choice.fieldPaths()!=null) {
            if (choice.fieldPaths().size()>100 || choice.fieldPaths().stream()
                .anyMatch(path -> path==null || path.isBlank() || path.length()>255))
                throw ApiError.invalid("字段选择无效");
            c.decisionFieldPaths = choice.fieldPaths();
        }
        if ("replace".equals(c.decision) || "supplement".equals(c.decision)) {
            if (c.conflictRevisionId==null || !c.conflictRevisionId.equals(choice.expectedConflictRevisionId()))
                throw conflict();
            if (applying && c.decisionFieldPaths.isEmpty()) throw ApiError.invalid("请选择要变更的字段");
        }
        c.version++;
        return c;
    }

    private void merge(Map<String,Object> data, Candidate c, Set<String> touched) {
        for (String path : c.decisionFieldPaths) {
            if (path==null) throw ApiError.invalid("字段无效");
            String field = path.startsWith("/") ? path.substring(1) : path;
            if (!c.value().containsKey(field) || !touched.add(field))
                throw new ApiError.Failure(409,"FIELD_CONFLICT","字段不存在或多项同时写入同一字段",Map.of());
            Object old = data.get(field), value = c.value().get(field);
            if ("supplement".equals(c.decision) && old!=null) {
                if (old instanceof List<?> list && value instanceof List<?> extra) {
                    var joined = new ArrayList<Object>(list);
                    for (var v : extra) if (!joined.contains(v)) joined.add(v);
                    value = joined;
                } else if (!old.equals(value)) throw ApiError.invalid("补充不能覆盖已有字段，请选择替换");
            }
            data.put(field,value);
        }
    }

    /** 在同一事务中校验候选版本和核对决策，并将同一条资料的多条候选合并到一次修订中。 */
    Batch apply(UUID batch, Apply input) {
        var b = repo.lock(batch);
        b.check(input.expectedVersion());
        var choices = input.choices();
        if (choices==null || choices.isEmpty() || choices.size()>1000 ||
                choices.stream().anyMatch(x -> x==null || x.candidateId()==null)) throw ApiError.invalid("请选择候选项");
        var targets = new TreeMap<UUID,List<Candidate>>();
        for (var choice : choices.stream().sorted(Comparator.comparing(Choice::candidateId)).toList()) {
            var c = update(batch,choice.candidateId(),choice,true);
            if (c.decision.equals("skip")) c.disposition = "skipped";
            else {
                UUID target = c.decision.equals("add") ? c.id : profiles.itemId(c.conflictRevisionId);
                targets.computeIfAbsent(target,x -> new ArrayList<>()).add(c);
            }
        }
        for (var group : targets.values()) {
            var first = group.getFirst();
            boolean fresh = "add".equals(first.decision);
            UUID base = fresh ? null : first.conflictRevisionId;
            var value = new HashMap<>(fresh ? first.value() : profiles.oldValue(base));
            var touched = new HashSet<String>();
            if (!fresh) for (Candidate c : group) {
                if (!base.equals(c.conflictRevisionId)) throw conflict();
                merge(value,c,touched);
            }
            UUID revision = profiles.save(first.kind,base,value);
            for (Candidate c : group) {
                c.disposition = "saved";
                c.appliedRevisionId = revision;
            }
        }
        long pending = repo.pending(batch);
        b.state = pending==0 ? "done" : "review";
        b.version++;
        return b;
    }
}
