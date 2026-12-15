package dev.jobfit.resumes;

import dev.jobfit.shared.api.ApiError;
import jakarta.persistence.*;
import java.util.*;
import org.springframework.stereotype.Repository;

@Repository
class ResumeTaskStore {
    private final EntityManager em;
    private final ResumeRepository resumes;
    private final ResumeScope scope;

    ResumeTaskStore(EntityManager em,ResumeRepository resumes,ResumeScope scope) {
        this.em = em;
        this.resumes = resumes;
        this.scope = scope;
    }

    ResumeTask get(UUID id,boolean lock) {
        var t = em.find(ResumeTask.class,id,lock ? LockModeType.PESSIMISTIC_WRITE : LockModeType.NONE);
        if (t == null) throw ApiError.missing();
        return t;
    }

    UUID find(String field,UUID id) {
        return em.createQuery("select u.task.id from ResumeUnit u where u."+field+"=:id",UUID.class)
            .setParameter("id",id).setMaxResults(1).getResultList().stream().findFirst().orElse(null);
    }

    ResumeTask.Unit byConfirmation(UUID id,boolean lock) {
        var taskId = find("confirmationId",id);
        if (taskId == null) throw ApiError.missing();
        return get(taskId,lock).units.stream().filter(u -> id.equals(u.confirmationId)).findFirst().orElseThrow(ApiError::missing);
    }

    ResumeTask.Unit byAttempt(UUID id) {
        var taskId = find("attemptId",id);
        if (taskId == null) throw ApiError.missing();
        return get(taskId,true).units.stream().filter(u -> id.equals(u.attemptId)).findFirst().orElseThrow(ApiError::missing);
    }

    ResumeTask.Unit authorized(UUID attempt,UUID confirmation) {
        var u = byAttempt(attempt);
        if (u.localRender || !"running".equals(u.state) || !u.confirmationId.equals(confirmation)) throw ApiError.missing();
        return u;
    }

    ResumeScope.Snapshot verified(ResumeTask.Unit unit) {
        var snapshot = unit.task.resumeId==null ? unit.task.chatInput.snapshot() : scope.snapshot(unit.task,resumes.get(unit.task.resumeId,true));
        snapshot.check(unit);
        return snapshot;
    }

    List<UUID> active() {
        return em.createQuery("select u.attemptId from ResumeUnit u where not u.localRender and u.state in ('queued','running')",UUID.class)
            .getResultList();
    }

    void add(ResumeTask task) {
        em.persist(task);
        if (task.purpose.equals("evidence_lookup")) openRound(task.units.getFirst());
    }

    void checkLatest(ResumeTask task) {
        if (task.chatInput==null) return;
        var session = em.find(Chat.Session.class,task.chatInput.sessionId(),LockModeType.PESSIMISTIC_WRITE);
        if (session==null || !task.id.equals(session.latestTaskId)) throw RevisionService.conflict();
    }

    void openRound(ResumeTask.Unit u) {
        var round = new EvidenceTools.Round();
        round.id = u.roundId;
        round.taskId = u.task.id;
        round.roundNo = u.roundNo;
        round.openingState = u.supplements;
        em.persist(round);
    }
}
