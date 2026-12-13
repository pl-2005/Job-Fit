package dev.jobfit.imports;

import static dev.jobfit.imports.ImportData.*;
import dev.jobfit.files.FileService;
import dev.jobfit.shared.api.ApiError;
import jakarta.persistence.*;
import java.util.*;
import org.springframework.stereotype.Repository;

/** 读写导入聚合及其任务，并提供并发写入所需的锁。 */
@Repository
class ImportRepository {
    private final EntityManager em;
    void persist(Object entity) { em.persist(entity); }
    void lockTask(ImportTask task) { em.refresh(task,LockModeType.PESSIMISTIC_WRITE); }
    private final FileService files;

    ImportRepository(EntityManager em, FileService files) {
        this.em = em;
        this.files = files;
    }

    <T> T get(Class<T> type, UUID id) {
        var row = id == null ? null : em.find(type,id);
        if (row == null) throw ApiError.missing();
        return row;
    }

    Batch lock(UUID id) {
        var batch = em.find(Batch.class,id,LockModeType.PESSIMISTIC_WRITE);
        if (batch == null) throw ApiError.missing();
        batch.editable();
        return batch;
    }

    Source source(UUID batchId, UUID id) {
        var s = get(Source.class,id);
        if (!s.batchId.equals(batchId) || s.removedAt != null) throw ApiError.missing();
        return s;
    }

    List<Source> sources(UUID id) {
        return em.createQuery("from ImportSource where batchId=:b and removedAt is null order by position",Source.class)
            .setParameter("b",id).getResultList();
    }

    List<Unit> units(UUID source) {
        return em.createQuery("from ImportUnit where sourceId=:s order by position",Unit.class)
            .setParameter("s",source).getResultList();
    }

    /** 使引用该单元的待核对候选失效，避免沿用已变更的证据。 */
    void invalidate(UUID unit) {
        em.createNativeQuery("""
            update import_candidate set disposition='invalidated',version=version+1
            where disposition='pending' and id in
            (select candidate_id from import_candidate_source where unit_id=:id)
            """).setParameter("id",unit).executeUpdate();
    }

    BatchView view(UUID id) {
        var b = get(Batch.class,id);
        var rows = new ArrayList<SourceView>();
        for (var s : sources(id)) {
            var units = em.createQuery("""
                select u,r.body from ImportUnit u left join ImportTextRevision r on r.id=u.currentTextRevisionId
                where u.sourceId=:s order by u.position
                """,Object[].class).setParameter("s",s.id).getResultList().stream().map(row -> {
                    Unit u = (Unit)row[0];
                    var error = u.state.equals("failed") ? new ApiError("PARSE_FAILED",
                        "无法读取，请检查格式、加密状态或手工补录",Map.of()) : null;
                    return new UnitView(u.id,u.version,u.locator,(String)row[1],u.state,error,u.currentTextRevisionId);
                }).toList();
            rows.add(new SourceView(s.id,s.assetId == null ? null : files.info(s.assetId),
                s.pastedText,units,s.state,s.state.equals("failed") ? units.getFirst().error() : null));
        }
        return new BatchView(b.id,b.version,b.state,rows);
    }

    void append(UUID batchId, List<Parsed> parsed) {
        int pos = em.createQuery("select coalesce(max(position),0) from ImportSource where batchId=:b",Integer.class)
            .setParameter("b",batchId).getSingleResult();
        for (var input : parsed) {
            Source s = new Source();
            s.batchId = batchId;
            s.assetId = input.file() == null ? null : files.bind(input.file(),"import").id();
            s.pastedText = input.paste();
            s.position = ++pos;
            List<Unit> units = new ArrayList<>();
            for (var part : input.parts()) {
                Unit u = new Unit();
                u.position = units.size()+1;
                u.sourceId = s.id;
                u.locator = part.locator();
                u.origin = s.assetId == null ? "paste" : "local";
                u.state = part.state();
                units.add(u);
            }
            s.summarize(units);
            em.persist(s);
            for (Unit u : units) {
                em.persist(u);
                var text = input.parts().get(u.position-1).text();
                if (text != null) em.persist(u.revise(text,u.origin));
            }
        }
    }

    void attach(UUID candidate, int position, UUID unit) {
        em.createNativeQuery("""
            insert into import_candidate_source(candidate_id,position,unit_id,text_revision_id,locator)
            select :c,:p,id,current_text_revision_id,locator from import_unit where id=:id
            """).setParameter("c",candidate).setParameter("p",position).setParameter("id",unit).executeUpdate();
    }

    List<Evidence> evidence(UUID candidate) {
        var refs = em.createNativeQuery("""
            select unit_id,text_revision_id from import_candidate_source where candidate_id=:id order by position
            """,Object[].class).setParameter("id",candidate).getResultList();
        List<Evidence> sources = new ArrayList<>();
        for (Object row : refs) {
            Object[] pair = (Object[])row;
            var u = get(Unit.class,(UUID)pair[0]);
            sources.add(new Evidence(u.id,u.locator,(UUID)pair[1]));
        }
        return sources;
    }

    List<UUID> candidateIds(UUID batch, UUID cursor, int limit) {
        var query = em.createQuery("select id from ImportCandidate where batchId=:b " +
            (cursor==null ? "" : "and id>:after ")+"order by id",UUID.class).setParameter("b",batch);
        if (cursor!=null) query.setParameter("after",cursor);
        return query.setMaxResults(limit+1).getResultList();
    }

    long pending(UUID batch) {
        return em.createQuery("select count(*) from ImportCandidate where batchId=:id and disposition='pending'",Long.class)
            .setParameter("id",batch).getSingleResult();
    }

    boolean hasCandidate(UUID revision) {
        var count = (Number)em.createNativeQuery("""
            select count(*) from import_candidate_source s join import_candidate c on c.id=s.candidate_id
            where s.text_revision_id=:id and c.disposition <> 'invalidated'
            """).setParameter("id",revision).getSingleResult();
        return count.longValue()!=0;
    }

    void invalidateBatch(UUID id) {
        em.createQuery("update ImportCandidate set disposition='invalidated' where batchId=:b and disposition='pending'")
            .setParameter("b",id).executeUpdate();
    }

    ImportTask byConfirmation(UUID id) {
        return em.createQuery("from ImportTask where confirmationId=:id",ImportTask.class)
            .setParameter("id",id).getResultList().stream().findFirst().orElseThrow(ApiError::missing);
    }

    List<ImportTask> activeTasks() {
        return em.createQuery("from ImportTask where state in ('queued','running') order by updatedAt",
            ImportTask.class).setMaxResults(10).getResultList();
    }
}
