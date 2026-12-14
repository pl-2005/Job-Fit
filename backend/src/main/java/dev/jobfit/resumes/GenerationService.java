package dev.jobfit.resumes;

import static dev.jobfit.resumes.ResumeResults.*;
import static dev.jobfit.resumes.AnalysisService.require;
import dev.jobfit.profile.ResumeMaterials.Fact;
import dev.jobfit.shared.api.ApiError;
import jakarta.persistence.*;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@Service
@Transactional
class GenerationService {
    private final EntityManager em;
    private final ObjectMapper json;

    GenerationService(EntityManager em,ObjectMapper json) {
        this.em = em;
        this.json = json;
    }

    record Generated(String language,Document body,List<Reference> factRefs,List<Gap> missing) {}
    record View(UUID id,UUID languageId,int revisionNo,Document body,boolean sourceChanged,
                List<UUID> changedFactIds,List<Gap> gaps) {}

    View draft(UUID languageId) {
        var language = em.find(Resume.Language.class,languageId);
        if (language == null || language.currentRevisionId == null) throw ApiError.missing();
        var draft = em.find(Draft.class,language.currentRevisionId);
        var changed = em.createNativeQuery("select distinct item_id from changed_draft_fact where draft_revision_id=:id",UUID.class)
            .setParameter("id",draft.id).getResultList();
        return new View(draft.id,languageId,draft.revisionNo,draft.body,!changed.isEmpty(),changed,draft.gaps);
    }

    UUID publish(ResumeTask.Unit unit,List<Fact> facts,Analysis analysis,JsonNode result) {
        var branch = em.find(Resume.Language.class,unit.languageId,LockModeType.PESSIMISTIC_WRITE);
        var output = json.treeToValue(result,Generated.class);
        require(branch.resume.id.equals(unit.task.resumeId) && branch.currentRevisionId == null &&
            branch.language.equals(output.language) && !output.body.sections().isEmpty() &&
            output.body.sections().size() <= 100 && output.missing.size() <= 100);
        var draft = new Draft();
        draft.languageId = branch.id;
        draft.body = output.body;
        draft.gaps = new ArrayList<>(output.missing);
        var requirements = new HashSet<UUID>();
        if (analysis!=null) {
            for (var requirement : analysis.requirements) {
                requirements.add(requirement.id);
                if (requirement.gap!=null && draft.gaps.stream().noneMatch(g -> requirement.id.equals(g.requirementId())))
                    draft.gaps.add(new Gap(null,requirement.id,requirement.gap));
            }
        }
        require(draft.gaps.size()<=100);
        var sections = new HashSet<UUID>();
        for (var s : draft.body.sections())
            require(s.id()!=null && sections.add(s.id()) && !s.text().isBlank() && s.text().length()<=50000);
        for (var g : draft.gaps)
            require(!g.reason().isBlank() && (g.requirementId()==null || requirements.contains(g.requirementId())) &&
                (g.sectionId()==null || sections.contains(g.sectionId())));
        var cited = new HashSet<UUID>();
        for (var ref : output.factRefs) {
            require(sections.contains(ref.sectionId()) && !ref.fieldPaths().isEmpty());
            var fact = facts.stream().filter(f -> f.revisionId().equals(ref.factRevisionId())).findFirst().orElseThrow();
            require(ResumeScope.fields(fact).keySet().containsAll(ref.fieldPaths()));
            draft.refs.computeIfAbsent(ref.factRevisionId(),k -> new References()).sectionRefs.add(ref);
            cited.add(ref.sectionId());
        }
        require(cited.equals(sections));
        em.persist(draft);
        branch.currentRevisionId = draft.id;
        return draft.id;
    }
}
