package dev.jobfit.resumes;

import static dev.jobfit.resumes.ResumeResults.*;
import static dev.jobfit.resumes.Chat.*;
import dev.jobfit.shared.api.ApiError;
import jakarta.persistence.*;
import java.time.Instant;
import java.util.*;
import org.springframework.stereotype.Service;

@Service
class RevisionService {
    private final EntityManager em;
    private final PdfRevisions pdfs;
    RevisionService(EntityManager em,PdfRevisions pdfs) { this.em = em; this.pdfs=pdfs; }

    UUID current(Session session,boolean lock) {
        return session.pdfDraftId==null?branch(session.languageId,lock).currentRevisionId:
            pdfs.get(session.pdfDraftId,lock).currentRevisionId;
    }

    static ApiError.Failure conflict() {
        return new ApiError.Failure(409,"REVISION_CONFLICT","当前稿或建议已变化，请核对最新正文和修改前后差异",Map.of());
    }

    Resume.Language branch(UUID id,boolean lock) {
        var b = em.find(Resume.Language.class,id,lock ? LockModeType.PESSIMISTIC_WRITE : LockModeType.NONE);
        if (b==null || b.currentRevisionId==null) throw ApiError.missing();
        return b;
    }

    static void validate(Document body) {
        if (body==null || body.sections()==null || body.sections().isEmpty() || body.sections().size()>100)
            throw ApiError.invalid("请保留 1 至 100 个段落");
        var ids = new HashSet<UUID>();
        for (var s : body.sections())
            if (s==null || s.id()==null || !ids.add(s.id()) || s.text()==null || s.text().length()>30000 ||
                s.title()!=null && (s.title().isBlank() || s.title().length()>160))
                throw ApiError.invalid("请核对段落标识、标题和正文长度");
    }

    private static List<UUID> ids(Document body) {
        return body.sections().stream().map(Section::id).toList();
    }

    // Positions refer to the complete before/after snapshots, never an intermediate list.
    static Document apply(Document base,List<Patch> patches) {
        var order = ids(base);
        var touched = new HashSet<UUID>();
        var fixed = new TreeMap<Integer,Section>();
        for (var p : patches) {
            var id = p.sectionId();
            int i = order.indexOf(id);
            if (id==null || !touched.add(id) || !Objects.equals(i<0?null:base.sections().get(i),p.before()) ||
                p.beforePosition()!=null && (i<0 || p.beforePosition()!=i+1) ||
                p.after()==null && (i<0 || p.afterPosition()!=null)) throw conflict();
            if (p.after()!=null) {
                int pos = p.afterPosition()==null ? i+1 : p.afterPosition();
                if (!id.equals(p.after().id()) || pos<1 || fixed.put(pos,p.after())!=null) throw conflict();
            }
        }
        var result = new ArrayList<>(base.sections().stream().filter(s -> !touched.contains(s.id())).toList());
        fixed.forEach((pos,s) -> {
            if (pos>result.size()+1) throw conflict();
            result.add(pos-1,s);
        });
        var body = new Document(result);
        validate(body);
        if (body.equals(base)) throw ApiError.invalid("正文没有变化");
        return body;
    }

    private static String restore(String before,String after,String now) {
        if (Objects.equals(before,after)) return now;
        if (!Objects.equals(after,now)) throw conflict();
        return before;
    }

    private static UUID at(List<UUID> order,int index) {
        return index<0 || index>=order.size()?null:order.get(index);
    }

    // Validate only the neighbours of a moved/inserted section and its original gap.
    private static List<UUID> reverseOrder(Document current,Document accepted,Document base,List<Patch> patches) {
        var order = new ArrayList<>(ids(current));
        var after = ids(accepted);
        var before = ids(base);
        if (before.equals(after)) return order;
        var moved = new HashSet<UUID>();
        for (var p : patches) {
            if (p.before()!=null && p.after()!=null && p.afterPosition()==null) continue;
            var id = p.sectionId();
            moved.add(id);
            if (p.after()==null) continue;
            int now = order.indexOf(id);
            int original = after.indexOf(id);
            if (now<0 || !Objects.equals(at(order,now-1),at(after,original-1)) ||
                !Objects.equals(at(order,now+1),at(after,original+1))) throw conflict();
        }
        order.removeAll(moved);
        for (int i=0;i<before.size();i++) {
            if (!moved.contains(before.get(i))) continue;
            int next=i+1;
            while (next<before.size() && moved.contains(before.get(next))) next++;
            int slot=i==0?0:order.indexOf(before.get(i-1))+1;
            if ((i>0 && slot==0) || !Objects.equals(at(order,slot),at(before,next))) throw conflict();
            order.add(slot,before.get(i));
        }
        return order;
    }

    private static Document undo(Document current,Document accepted,Document base,List<Patch> patches) {
        var rows = new LinkedHashMap<UUID,Section>();
        current.sections().forEach(s -> rows.put(s.id(),s));
        var order = reverseOrder(current,accepted,base,patches);
        for (var p : patches) {
            var s = rows.get(p.sectionId());
            var a = p.after();
            var b = p.before();
            if (a==null || b==null) {
                if (!Objects.equals(s,a)) throw conflict();
                if (b==null) rows.remove(p.sectionId());
                else rows.put(p.sectionId(),b);
            } else {
                if (s==null) throw conflict();
                rows.put(s.id(),new Section(s.id(),restore(b.title(),a.title(),s.title()),restore(b.text(),a.text(),s.text())));
            }
        }
        return new Document(order.stream().map(rows::get).toList());
    }

    private static void copy(Draft draft,Reference ref) {
        draft.refs.computeIfAbsent(ref.factRevisionId(),k -> new References()).sectionRefs.add(ref);
    }

    private UUID append(Resume.Language branch,Draft prior,Document body,String origin,List<Reference> refs,List<Gap> gaps,
                        LayoutChange layout) {
        validate(body);
        var next = new Draft();
        next.languageId = branch.id;
        next.origin = origin;
        next.revisionNo = prior.revisionNo+1;
        next.body = body;
        var keep = new HashSet<UUID>();
        for (var row : body.sections())
            if (prior.body.sections().stream().anyMatch(s -> s.id().equals(row.id()) && s.text().equals(row.text())))
                keep.add(row.id());
        refs.forEach(r -> keep.remove(r.sectionId()));
        prior.refs.values().forEach(v -> v.sectionRefs.stream().filter(r -> keep.contains(r.sectionId())).forEach(r -> copy(next,r)));
        refs.forEach(r -> copy(next,r));
        var ids = ids(body);
        next.gaps = gaps.stream().filter(g -> g.sectionId()==null || ids.contains(g.sectionId())).distinct().toList();
        if (prior.pdfDraftId!=null) {
            next.templateId=prior.templateId;
            next.layout=prior.layout;
            next.pdfHeader=prior.pdfHeader;
            if (layout!=null) {
                if (layout.headerAfter()!=null) {
                    if (!prior.pdfHeader.equals(layout.headerBefore())) throw conflict();
                    next.pdfHeader=layout.headerAfter();
                    if ("accepted".equals(origin)) next.pdfHeader.checkSelection(prior.pdfHeader,em);
                }
                if (layout.templateAfter()!=null) {
                    if (!prior.templateId.equals(layout.templateBefore())) throw conflict();
                    next.templateId=layout.templateAfter();
                }
                var updated=new HashMap<>(prior.layout);
                layout.after().forEach((k,v) -> {
                    if (v.equals(layout.before().get(k))) return;
                    if (!updated.get(k).equals(layout.before().get(k))) throw conflict();
                    updated.put(k,v);
                });
                next.layout=PdfRevisions.layout(updated);
            }
            pdfs.publish(pdfs.get(prior.pdfDraftId,true),next);
        } else {
            em.persist(next);
            branch.currentRevisionId = next.id;
        }
        org.hibernate.Hibernate.unproxy(branch.resume,Resume.class).updatedAt = Instant.now();
        return next.id;
    }

    record Edit(UUID expectedRevisionId,Document body) {}
    void edit(UUID id,Edit edit) {
        var b = branch(id,true);
        if (!b.currentRevisionId.equals(edit.expectedRevisionId)) throw conflict();
        var current = em.find(Draft.class,b.currentRevisionId);
        if (!current.body.equals(edit.body)) append(b,current,edit.body,"manual",List.of(),current.gaps,null);
    }

    record Decision(String action,UUID expectedRevisionId) {}
    void decide(Turn t,Session session,Decision command) {
        var current = em.find(Draft.class,current(session,true));
        var b = branch(session.languageId,false);
        if (!"reject".equals(command.action) && !current.id.equals(command.expectedRevisionId)) throw conflict();
        if ("revert".equals(command.action)) {
            if (!"accepted".equals(t.decision)) throw conflict();
            var prior = em.find(Draft.class,t.baseRevisionId);
            var accepted = em.find(Draft.class,t.acceptedId);
            var body = undo(current.body,accepted.body,prior.body,t.patches);
            var touched = t.patches.stream().map(Patch::sectionId).toList();
            var refs = prior.refs.values().stream().flatMap(v -> v.sectionRefs.stream())
                .filter(r -> touched.contains(r.sectionId()) && body.sections().stream().anyMatch(s ->
                    s.id().equals(r.sectionId()) && prior.body.sections().stream().anyMatch(p ->
                        p.id().equals(s.id()) && p.text().equals(s.text())))).toList();
            var gaps = new ArrayList<>(current.gaps);
            gaps.removeIf(g -> t.gaps.contains(g) && !prior.gaps.contains(g));
            prior.gaps.stream().filter(g -> touched.contains(g.sectionId())).forEach(gaps::add);
            var change=t.layoutChange;
            append(b,current,body,"reverted",refs,gaps,change==null?null:change.reverse());
            t.decision = "reverted";
        } else {
            if (!"pending".equals(t.decision)) throw conflict();
            if ("reject".equals(command.action)) t.decision = "rejected";
            else if ("accept".equals(command.action)) {
                if (!current.id.equals(t.baseRevisionId)) throw conflict();
                var gaps = new ArrayList<>(current.gaps);
                gaps.addAll(t.gaps);
                var body=t.patches.isEmpty()?current.body:apply(current.body,t.patches);
                t.acceptedId = append(b,current,body,"accepted",t.refs,gaps,t.layoutChange);
                t.decision = "accepted";
            } else throw ApiError.invalid("无效建议操作");
        }
        t.decidedAt = Instant.now();
    }
}
