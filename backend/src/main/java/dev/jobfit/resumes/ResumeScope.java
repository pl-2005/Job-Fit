package dev.jobfit.resumes;

import dev.jobfit.jobs.JobService;
import dev.jobfit.profile.ResumeMaterials;
import dev.jobfit.profile.ResumeMaterials.Fact;
import dev.jobfit.shared.api.ApiError;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import org.springframework.stereotype.Component;
import tools.jackson.databind.SerializationFeature;
import tools.jackson.databind.json.JsonMapper;

/** 预览、授权、工具读取和接纳使用相同的版本和材料清单。 */
@Component
class ResumeScope {
    private final JobService jobs;
    private final ResumeMaterials profiles;
    private final AnalysisService analyses;
    private static final JsonMapper JSON = JsonMapper.builder().enable(SerializationFeature.ORDER_MAP_ENTRIES_BY_KEYS).build();

    ResumeScope(JobService jobs,ResumeMaterials profiles,AnalysisService analyses) {
        this.jobs = jobs;
        this.profiles = profiles;
        this.analyses = analyses;
    }

    static ApiError.Failure stale() {
        return new ApiError.Failure(409,"CONFIRMATION_STALE","JD、资料或模型配置已变化，请重新核对并预览",Map.of());
    }

    static String hash(Object value) {
        try {
            byte[] bytes = value instanceof byte[] b ? b : JSON.writeValueAsBytes(value);
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (java.security.NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }

    static Map<String,Object> fields(Fact fact) {
        var fields = new TreeMap<String,Object>();
        fact.data().forEach((key,value) -> {
            if (value instanceof List<?> list) {
                for (int i=0; i<list.size(); i++) fields.put("/"+key+"/"+i,list.get(i));
            } else fields.put("/"+key,value);
        });
        return fields;
    }

    record Material(UUID id,String kind,UUID revisionId,String label,String sha256,String previewText) {
        static Material of(UUID id,String kind,UUID revision,String label,String text) {
            return new Material(id,kind,revision,label,hash(text.getBytes(StandardCharsets.UTF_8)),text);
        }
        byte[] bytes() { return previewText.getBytes(StandardCharsets.UTF_8); }
        Map<String,Object> ref() {
            return Map.of("refId",id,"kind",kind,"entityId",id,"revisionId",revisionId,
                "sha256",sha256,"mimeType","text/plain","byteSize",bytes().length,"locator",Map.of());
        }
    }

    record Snapshot(List<Fact> facts,List<Material> materials,List<UUID> requirements) {
        String digest(ResumeTask.Unit u) {
            var t = u.task;
            return hash(Arrays.asList(t.resumeId,t.resumeVersion,t.jdRevisionId,t.analysisId,t.purpose,
                u.language,t.route,materials.stream().map(Material::sha256).toList()));
        }

        void check(ResumeTask.Unit u) {
            if (!digest(u).equals(u.inputHash)) throw stale();
        }

        Map<String,Object> submit(ResumeTask.Unit u) {
            check(u);
            var t = u.task;
            Map<String,Object> params = new HashMap<>();
            params.put("factRefIds",facts.stream().map(Fact::id).toList());
            if (t.analysisId != null) params.put("analysisId",t.analysisId);
            if (t.chatInput!=null) {
                params = t.chatInput.params();
            } else if (t.purpose.equals("evidence_lookup")) {
                params.put("roundId",u.roundId);
                params.put("roundNo",u.roundNo);
                params.put("openingEvidence",List.of());
                params.put("requirements",requirements);
                params.put("affectedRequirementIds",requirements);
                params.put("supplementRefIds",u.supplements.stream().map(ResumeTask.Supplement::id).toList());
                params.put("skipMissing",false);
            } else {
                params.put("resumeId",t.resumeId);
                if (u.language != null) {
                    params.put("language",u.language);
                } else {
                    params.put("jdRevisionId",t.jdRevisionId);
                    params.put("jdRefId",materials.getFirst().id());
                }
            }
            var request = new HashMap<String,Object>(Map.of("taskId",t.id,"unitId",u.id,"attemptId",u.attemptId,"confirmationId",u.confirmationId,
                "inputHash",u.inputHash,"operation",t.purpose,"route",t.route,
                "materials",materials.stream().map(Material::ref).toList(),
                "input",Map.of("kind",t.purpose,"params",params)));
            if (u.priorAttemptId!=null) request.put("continuation",Map.of("priorAttemptId",u.priorAttemptId,
                "checkpointId",u.checkpointId,"mode","supplement"));
            return request;
        }
    }

    Snapshot snapshot(ResumeTask task,Resume resume) {
        if (task.chatInput!=null) return task.chatInput.snapshot();
        if (resume.version != task.resumeVersion || !resume.id.equals(task.resumeId)) throw stale();
        var materials = new ArrayList<Material>();
        if (resume.jobId != null) {
            var jd = jobs.description(resume.jobId);
            if (!jd.revisionId().equals(task.jdRevisionId)) throw stale();
            if (task.purpose.equals("job_analyze")) {
                if (!Objects.equals(task.analysisId,resume.currentAnalysisId)) throw stale();
                materials.add(Material.of(resume.jobId,"jd",jd.revisionId(),"岗位描述",jd.body()));
                return new Snapshot(List.of(),materials,List.of());
            }
            if (task.analysisId == null || !task.analysisId.equals(resume.currentAnalysisId)) throw stale();
        } else if (!task.purpose.equals("resume_generate") || task.analysisId != null || task.jdRevisionId != null) {
            throw ApiError.invalid("通用简历无需岗位分析");
        }
        var facts = profiles.facts(resume.itemIds).stream().filter(f -> !task.purpose.equals("evidence_lookup")
            || !Set.of("summary","proper_name").contains(f.kind())).toList();
        if (facts.isEmpty()) throw ApiError.invalid("请先在简历设置中选择可用经历或技能");
        List<UUID> requirements = List.of();
        if (task.analysisId != null) {
            var a = analyses.get(task.analysisId);
            if (!a.resumeId.equals(resume.id) || !a.jdRevisionId.equals(task.jdRevisionId)) throw stale();
            if (task.units.isEmpty()) task.evidenceVersion = a.evidenceVersion;
            else if (task.evidenceVersion!=a.evidenceVersion) throw stale();
            var supplements = task.purpose.equals("evidence_lookup") && !task.units.isEmpty()
                ? task.units.getFirst().supplements : List.<ResumeTask.Supplement>of();
            var affected = a.requirements.stream().filter(r -> supplements.isEmpty() ||
                supplements.stream().anyMatch(s -> s.requirementId().equals(r.id))).toList();
            requirements = affected.stream().map(r -> r.id).toList();
            Object context;
            if (task.purpose.equals("evidence_lookup")) {
                context = affected.stream().map(r -> Map.of("id",r.id,"quote",r.quote,"category",r.category)).toList();
            } else {
                var selected = facts.stream().filter(f -> !Set.of("summary","proper_name").contains(f.kind())).toList();
                if (!a.scope.isEmpty() && !a.scope.equals(AnalysisService.scope(selected))) throw stale();
                context = analyses.view(a.id);
            }
            materials.add(Material.of(a.id,"summary",a.id,"岗位要求与核对范围",JSON.writeValueAsString(context)));
            for (var s : supplements)
                materials.add(Material.of(s.id(),"user_input",s.id(),"本人补充",JSON.writeValueAsString(s)));
        }
        for (Fact f : facts) {
            var label = f.data().getOrDefault("title",f.data().getOrDefault("label",f.kind())).toString();
            materials.add(Material.of(f.id(),"fact",f.revisionId(),label,JSON.writeValueAsString(f)));
        }
        return new Snapshot(facts,materials,requirements);
    }
}
