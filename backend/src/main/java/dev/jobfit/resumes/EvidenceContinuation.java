package dev.jobfit.resumes;

import dev.jobfit.profile.ResumeMaterials;
import dev.jobfit.shared.api.ApiError;
import java.util.*;
import org.springframework.stereotype.Service;

/** 在调用方的动作事务内校验问题与资料基线，冻结新一轮的确认范围。 */
@Service
class EvidenceContinuation {
    private final ResumeTaskStore store;
    private final ResumeRepository resumes;
    private final ResumeMaterials materials;
    private final ResumeScope scope;

    EvidenceContinuation(ResumeTaskStore store,ResumeRepository resumes,ResumeMaterials materials,ResumeScope scope) {
        this.store = store;
        this.resumes = resumes;
        this.materials = materials;
        this.scope = scope;
    }

    record Answer(UUID questionId,String text,boolean saveAsFact,ResumeMaterials.FactDraft factDraft) {}

    void resume(ResumeTask.Unit unit,List<Answer> answers) {
        if (answers==null || answers.isEmpty() || answers.size()>unit.questions.size())
            throw ApiError.invalid("请至少回答一个待补问题");
        var task = unit.task;
        var resume = resumes.get(task.resumeId,true);
        var remaining = new HashMap<UUID,UUID>();
        unit.questions.forEach(q -> remaining.put(q.id(),q.requirementIds().getFirst()));
        var supplements = new ArrayList<ResumeTask.Supplement>();
        boolean changed = false;
        for (var answer : answers) {
            if (answer==null || answer.text==null || answer.text.isBlank() || answer.text.length()>10000 ||
                answer.saveAsFact!=(answer.factDraft!=null)) throw ApiError.invalid("请核对补充内容");
            var requirement = remaining.remove(answer.questionId);
            if (requirement==null) throw ResumeScope.stale();
            if (answer.saveAsFact) {
                if (answer.factDraft.itemId()!=null && !resume.itemIds.contains(answer.factDraft.itemId()))
                    throw ApiError.invalid("只能补充本简历已选择的经历");
                UUID item = materials.saveConfirmed(UUID.randomUUID(),answer.factDraft);
                if (!resume.itemIds.contains(item)) resume.itemIds.add(item);
                changed = true;
            }
            supplements.add(new ResumeTask.Supplement(UUID.randomUUID(),requirement,answer.text.strip()));
        }
        if (changed) task.resumeVersion = ++resume.version;
        unit.supplements = supplements;
        unit.roundId = UUID.randomUUID();
        unit.roundNo++;
        unit.priorAttemptId = unit.attemptId;
        unit.stopReason = null;
        unit.retry();
        unit.inputHash = scope.snapshot(task,resume).digest(unit);
        store.openRound(unit);
    }
}
