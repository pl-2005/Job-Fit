package dev.jobfit.resumes;

import static dev.jobfit.resumes.Chat.*;
import static dev.jobfit.resumes.ResumeResults.*;
import dev.jobfit.profile.ResumeMaterials;
import dev.jobfit.resumes.ResumeScope.Material;
import dev.jobfit.shared.api.ApiError;
import jakarta.persistence.EntityManager;
import java.util.*;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

@Component
class ChatContext {
    private final EntityManager em;
    private final ResumeMaterials profiles;
    private final ObjectMapper json;
    ChatContext(EntityManager em,ResumeMaterials profiles,ObjectMapper json) {
        this.em=em;
        this.profiles=profiles;
        this.json=json;
    }

    private Material line(Message m,String label) {
        return Material.of(m.id,"message",m.id,label+" · "+m.seq,json.writeValueAsString(m.view()));
    }

    private static int cost(List<Material> rows) {
        return 1536 + rows.stream().mapToInt(m -> m.bytes().length+8).sum();
    }

    ChatInput freeze(Session session,Turn turn,Resume.Language branch,TurnService.Request request,int limit) {
        boolean compress = turn.intent.equals("compress");
        var materials = new ArrayList<Material>();
        var facts = compress || session.pdfDraftId!=null ? List.<ResumeMaterials.Fact>of() :
            profiles.facts(org.hibernate.Hibernate.unproxy(branch.resume,Resume.class).itemIds);
        var scope = request.sectionIds()==null ? List.<UUID>of() : request.sectionIds();
        var quotes = request.quotedMessageIds()==null ? List.<UUID>of() : request.quotedMessageIds();
        if (quotes.size()>100 || scope.size()>100 || quotes.stream().anyMatch(Objects::isNull) || scope.stream().anyMatch(Objects::isNull))
            throw ApiError.invalid("引用范围无效");
        var selected = new HashSet<UUID>();
        String recall = "none";
        if (!compress) {
            var base = em.find(Draft.class,turn.baseRevisionId);
            var sections = base.body.sections().stream().filter(s -> scope.isEmpty() || scope.contains(s.id())).toList();
            if (!scope.isEmpty() && scope.size()!=sections.size()) throw ApiError.invalid("段落不属于当前稿");
            materials.add(Material.of(turn.id,"user_input",turn.id,"本轮要求",json.writeValueAsString(
                Map.of("language",branch.language,"instruction",turn.requestText,"intent",turn.intent,"partial",!scope.isEmpty()))));
            Object document=session.pdfDraftId==null?new Document(sections):
                Map.of("sections",sections,"layout",base.layout,"templateId",base.templateId);
            materials.add(Material.of(base.id,"draft",base.id,"当前稿 · 修订 "+base.revisionNo,json.writeValueAsString(document)));
            for (var f : facts) materials.add(Material.of(f.id(),"fact",f.revisionId(),"已选资料 · "+f.kind(),json.writeValueAsString(f)));
            for (UUID id : quotes) {
                var m = em.find(Message.class,id);
                if (m==null || !m.sessionId.equals(session.id)) throw ApiError.invalid("只能引用本会话消息");
                if (selected.add(id)) materials.add(line(m,"引用"));
            }
            if (request.recallQuery()!=null && !request.recallQuery().isBlank()) {
                if (request.recallQuery().length()>2000) throw ApiError.invalid("查找内容过长");
                var hits = em.createQuery("from ChatMessage where sessionId=:s and locate(lower(:q),lower(content))>0 order by seq desc",Message.class)
                    .setParameter("s",session.id).setParameter("q",request.recallQuery().trim()).setMaxResults(5).getResultList();
                recall = hits.isEmpty()?"no_match":"matched";
                for (var m : hits) if (selected.add(m.id)) materials.add(line(m,"找回的消息"));
            }
        }
        if (session.summary!=null)
            materials.add(Material.of(session.id,"summary",session.id,"已压缩至消息 "+session.throughSeq,
                json.writeValueAsString(Map.of("summary",session.summary))));
        if (cost(materials)>limit) throw ApiError.invalid("输入超过模型容量，请缩小段落、资料或引用范围");
        // Skipped requests and compression receipts remain readable, but are not model history.
        var rows = em.createQuery("""
            select m from ChatMessage m join ChatTurn t on t.id=m.turnId join ResumeTask r on r.id=t.taskId
            where m.sessionId=:s and m.seq>:seq and t.intent<>'compress' and r.state='completed'
            order by m.seq""",Message.class)
            .setParameter("s",session.id).setParameter("seq",session.throughSeq).setMaxResults(102).getResultList();
        var grouped = new LinkedHashMap<UUID,List<Message>>();
        for (var row : rows) grouped.computeIfAbsent(row.turnId,k -> new ArrayList<>()).add(row);
        long to = 0;
        for (var group : grouped.values()) {
            var chunk = group.stream().filter(m -> !selected.contains(m.id)).map(m -> line(m,compress?"待压缩":"近期消息")).toList();
            if (cost(materials)+cost(chunk)-1536>limit || selected.size()+chunk.size()>100) {
                if (compress) break;
                throw new ApiError.Failure(409,"COMPRESSION_REQUIRED","当前对话需要先压缩历史消息",Map.of());
            }
            materials.addAll(chunk);
            group.forEach(m -> selected.add(m.id));
            to = group.getLast().seq;
        }
        if (compress && to==0) throw ApiError.invalid(rows.isEmpty()?"暂无可压缩的对话":"最早一轮超过模型容量，请更换模型");
        if (!compress && session.throughSeq>0) {
            // Short follow-ups can still refer to the last explicit request covered by compression.
            var previous = em.createQuery("""
                select m from ChatMessage m join ChatTurn t on t.id=m.turnId join ResumeTask r on r.id=t.taskId
                where m.sessionId=:s and m.seq<=:seq and t.intent<>'compress' and r.state='completed'
                order by m.seq desc""",Message.class)
                .setParameter("s",session.id).setParameter("seq",session.throughSeq).setMaxResults(2).getResultList();
            for (var message : previous.reversed()) {
                if (selected.contains(message.id)) continue;
                var material = line(message,"压缩前最后一轮");
                if (selected.size()==100 || cost(materials)+material.bytes().length+8>limit) break;
                materials.add(material);
                selected.add(message.id);
            }
        }
        var ids = materials.stream().filter(m -> m.kind().equals("message")).map(Material::id).toList();
        var context = new Context(limit,cost(materials),ids,compress,recall);
        return new ChatInput(session.id,turn.id,turn.baseRevisionId,session.pdfDraftId,turn.id,scope,facts,materials,context,
            compress?rows.getFirst().seq:0,compress?to:0);
    }
}
