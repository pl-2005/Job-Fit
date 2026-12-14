package dev.jobfit.resumes;

import static dev.jobfit.resumes.ResumeResults.*;
import dev.jobfit.profile.ResumeMaterials.Fact;
import dev.jobfit.shared.api.ApiError;
import jakarta.persistence.EntityManager;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@Service
@Transactional
class AnalysisService {
    private final EntityManager em;
    private final ObjectMapper json;

    AnalysisService(EntityManager em,ObjectMapper json) {
        this.em = em;
        this.json = json;
    }

    record View(UUID id,UUID jdRevisionId,String languageHint,List<Row> requirements) {}
    record Row(UUID id,String category,String quote,Map<String,Integer> locator,boolean needsReview,
               String gap,List<Proof> evidence) {}
    record Proof(UUID itemId,UUID revisionId,String explanation) {}
    record Extracted(String category,String quote,boolean needsReview,Map<String,Integer> locator,String inputKey) {}
    record Output(String languageHint,List<Extracted> requirements) {}
    record Match(UUID requirementId,UUID factRevisionId,List<String> fieldPaths,String explanation) {}
    record Missing(UUID requirementId,String reason) {}
    record Findings(List<Match> evidence,List<Missing> gaps,String stopReason) {}

    Analysis get(UUID id) {
        var analysis = em.find(Analysis.class,id);
        if (analysis == null) throw ApiError.missing();
        return analysis;
    }

    View view(UUID id) {
        var a = get(id);
        Map<UUID,UUID> items = new HashMap<>();
        for (String ref : a.scope) {
            String[] pair = ref.split(":");
            items.put(UUID.fromString(pair[1]),UUID.fromString(pair[0]));
        }
        return new View(id,a.jdRevisionId,a.languageHint,a.requirements.stream().map(r ->
            new Row(r.id,r.category,r.quote,r.locator,r.needsReview,r.gap,r.evidence.entrySet().stream()
                .sorted(Map.Entry.comparingByKey())
                .map(e -> new Proof(items.get(e.getKey()),e.getKey(),e.getValue().explanation)).toList())).toList());
    }

    static void require(boolean valid) {
        if (!valid) throw ApiError.invalid("模型结果未通过校验");
    }

    static List<String> scope(List<Fact> facts) {
        return facts.stream().map(f -> f.id()+":"+f.revisionId()).toList();
    }

    UUID analyze(Resume resume, UUID revision, String jd, JsonNode result) {
        var output = json.treeToValue(result,Output.class);
        require(Set.of("zh-CN","en","ask").contains(output.languageHint) && output.requirements.size() <= 100);
        var analysis = new Analysis();
        analysis.resumeId = resume.id;
        analysis.jdRevisionId = revision;
        analysis.languageHint = output.languageHint;
        analysis.scope = List.of();
        analysis.analysisNo = em.createQuery("select count(a) from JobAnalysis a where a.resumeId=:id",Long.class)
            .setParameter("id",resume.id).getSingleResult().intValue()+1;
        for (var item : output.requirements) {
            require(Set.of("required","responsibility","preferred","unclear").contains(item.category));
            int start = jd.offsetByCodePoints(0,item.locator.get("startOffset"));
            int end = jd.offsetByCodePoints(0,item.locator.get("endOffset"));
            require(!item.quote.isBlank() && jd.substring(start,end).equals(item.quote));
            var r = new Requirement();
            r.analysis = analysis;
            r.position = analysis.requirements.size();
            r.category = item.category;
            r.quote = item.quote;
            r.locator = item.locator;
            r.needsReview = item.needsReview || "unclear".equals(item.category);
            analysis.requirements.add(r);
        }
        em.persist(analysis);
        resume.currentAnalysisId = analysis.id;
        return analysis.id;
    }

    String match(Analysis analysis,List<Fact> facts,List<UUID> affected,JsonNode result,
                 Map<EvidenceTools.Citation,Set<String>> disclosed) {
        var output = json.treeToValue(result,Findings.class);
        require(output.evidence.size()<=100 && output.gaps.size()<=100);
        Map<UUID,Requirement> requirements = new HashMap<>();
        for (var r : analysis.requirements) {
            if (!affected.contains(r.id)) continue;
            r.evidence.clear();
            r.gap = null;
            requirements.put(r.id,r);
        }
        for (var m : output.evidence) {
            var row = requirements.get(m.requirementId);
            require(row!=null && !m.explanation.isBlank() && !m.fieldPaths.isEmpty() &&
                disclosed.getOrDefault(new EvidenceTools.Citation(m.requirementId,m.factRevisionId),Set.of())
                    .containsAll(m.fieldPaths));
            var proof = new Evidence();
            proof.explanation = m.explanation;
            proof.fieldPaths = m.fieldPaths;
            require(row.evidence.put(m.factRevisionId,proof)==null);
        }
        for (var gap : output.gaps) {
            var row = requirements.get(gap.requirementId);
            require(row!=null && !gap.reason.isBlank());
            row.gap = gap.reason;
        }
        boolean missing = false;
        for (var r : analysis.requirements) {
            if (r.gap == null && r.evidence.isEmpty()) r.gap = "尚无可核实的经历，请补充相关事实或跳过。";
            missing |= r.gap != null;
        }
        analysis.scope = scope(facts);
        return !missing ? "sufficient" : "budget_exhausted".equals(output.stopReason) ? "budget_exhausted" : "needs_user";
    }
}
