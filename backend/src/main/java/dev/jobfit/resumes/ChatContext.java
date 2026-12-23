package dev.jobfit.resumes;

import static dev.jobfit.resumes.Chat.*;
import static dev.jobfit.resumes.ResumeResults.*;
import dev.jobfit.profile.ResumeMaterials;
import dev.jobfit.resumes.ResumeScope.Material;
import dev.jobfit.shared.api.ApiError;
import jakarta.persistence.EntityManager;
import jakarta.persistence.TypedQuery;
import java.util.*;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

@Component
class ChatContext {
    private static final String HISTORY = """
        select m, case when t.decision='pending' and t.baseRevisionId<>:revision then 'stale' else t.decision end
        from ChatMessage m join ChatTurn t on t.id=m.turnId
        where m.sessionId=:session
        """;
    private static final String COMPLETED_EDITS = """
        and t.intent<>'compress' and exists (select 1 from ResumeTask r where r.id=t.taskId and r.state='completed')
        """;
    private record HistoryMessage(Message message,String suggestionState) {}
    private record HistoryLine(UUID id,UUID turnId,String seq,String role,String text,String suggestionState) {}

    private final EntityManager em;
    private final ResumeMaterials profiles;
    private final ObjectMapper json;
    private final ChatTools tools;
    ChatContext(EntityManager em,ResumeMaterials profiles,ObjectMapper json,ChatTools tools) {
        this.tools=tools;
        this.em=em;
        this.profiles=profiles;
        this.json=json;
    }

    private TypedQuery<HistoryMessage> history(UUID session,UUID revision,String filter) {
        return em.createQuery(HISTORY+filter,HistoryMessage.class)
            .setParameter("session",session).setParameter("revision",revision);
    }

    private Material line(HistoryMessage row,String label) {
        var message=row.message();
        var line=new HistoryLine(message.id,message.turnId,""+message.seq,message.role,
            tools.redact(message.content),row.suggestionState());
        return Material.of(message.id,"message",message.id,label+" · "+message.seq,json.writeValueAsString(line));
    }

    private static int cost(List<Material> rows) {
        return 1536 + rows.stream().mapToInt(m -> m.bytes().length+8).sum();
    }

    ChatInput freeze(Session session,Turn turn,Resume.Language branch,TurnService.Request request,int limit) {
        boolean compress = turn.intent.equals("compress");
        var materials = new ArrayList<Material>();
        var facts = compress || session.global() || (session.pdfDraftId!=null && "regenerate".equals(turn.intent)) ? List.<ResumeMaterials.Fact>of() :
            profiles.facts(org.hibernate.Hibernate.unproxy(branch.resume,Resume.class).itemIds);
        var scope = request.sectionIds()==null ? List.<UUID>of() : request.sectionIds();
        var quotes = request.quotedMessageIds()==null ? List.<UUID>of() : request.quotedMessageIds();
        if (quotes.size()>100 || scope.size()>100 || quotes.stream().anyMatch(Objects::isNull) || scope.stream().anyMatch(Objects::isNull))
            throw ApiError.invalid("引用范围无效");
        var selected = new HashSet<UUID>();
        String recall = "none";
        if (!compress) {
            materials.add(Material.of(turn.id,"user_input",turn.id,"本轮要求",json.writeValueAsString(
                Map.of("language",branch==null?"zh-CN":branch.language,"instruction",turn.requestText,
                    "sources",tools.sources(session.global()?"global_chat":session.pdfDraftId==null?"resume_revise":"pdf_adjust"),
                    "intent",session.global()?"global_chat":turn.intent,"partial",!scope.isEmpty()))));
            if (!session.global()) {
                var base=em.find(Draft.class,turn.baseRevisionId);
                record Heading(UUID id,String title,int length) {}
                var sections=base.body.sections().stream().filter(s -> scope.isEmpty() || scope.contains(s.id()))
                    .map(s -> new Heading(s.id(),tools.redact(s.title()),s.text().length())).toList();
                if (!scope.isEmpty() && scope.size()!=sections.size()) throw ApiError.invalid("段落不属于当前稿");
                var resume=org.hibernate.Hibernate.unproxy(branch.resume,Resume.class);
                var document=new LinkedHashMap<String,Object>();
                document.put("sections",sections);
                document.put("resumeId",resume.id);
                document.put("jobId",resume.jobId);
                document.put("selectedFacts",facts.size());
                if (session.pdfDraftId!=null) {
                    document.put("layout",base.layout);
                    if (scope.isEmpty() && "revise".equals(turn.intent)) document.put("visualCheck",true);
                    document.put("templateId",base.templateId);
                    if (scope.isEmpty()) {
                        var source=em.find(Documents.Final.class,em.find(Documents.Pdf.class,session.pdfDraftId).wordFinalId);
                        document.put("header",base.pdfHeader);
                        document.put("hasPhoto",source.photoAssetId!=null);
                        var templates=new TreeMap<String,UUID>();
                        em.createQuery("from DocumentTemplate where language=:lang and format='pdf' order by versionNo",
                            Documents.Template.class).setParameter("lang",source.language).getResultList()
                            .forEach(t -> templates.put(t.templateKey,t.id));
                        document.put("templates",templates);
                    }
                }
                materials.add(Material.of(base.id,"draft",base.id,"当前稿目录 · 修订 "+base.revisionNo,json.writeValueAsString(document)));
            }
            for (UUID id : quotes) {
                var m = history(session.id,turn.baseRevisionId,"and m.id=:id").setParameter("id",id).getSingleResultOrNull();
                if (m==null) throw ApiError.invalid("只能引用本会话消息");
                if (selected.add(id)) materials.add(line(m,"引用"));
            }
            if (request.recallQuery()!=null && !request.recallQuery().isBlank()) {
                if (request.recallQuery().length()>2000) throw ApiError.invalid("查找内容过长");
                var hits = history(session.id,turn.baseRevisionId,"and locate(lower(:q),lower(m.content))>0 order by m.seq desc")
                    .setParameter("q",request.recallQuery().trim()).setMaxResults(5).getResultList();
                recall = hits.isEmpty()?"no_match":"matched";
                for (var m : hits) if (selected.add(m.message().id)) materials.add(line(m,"找回的消息"));
            }
        }
        if (session.summary!=null)
            materials.add(Material.of(session.id,"summary",session.id,"已压缩至消息 "+session.throughSeq,
                json.writeValueAsString(Map.of("summary",tools.redact(session.summary)))));
        // Leave room for tool instructions and a first page of results.
        int capacity=compress?limit:limit-Math.min(8192,limit/3);
        if (cost(materials)>capacity) throw ApiError.invalid("输入超过模型容量，请缩小段落、资料或引用范围");
        // Skipped requests and compression receipts remain readable, but are not model history.
        var rows = history(session.id,turn.baseRevisionId,COMPLETED_EDITS+"and m.seq>:seq order by m.seq")
            .setParameter("seq",session.throughSeq).setMaxResults(102).getResultList();
        var grouped = new LinkedHashMap<UUID,List<HistoryMessage>>();
        for (var row : rows) grouped.computeIfAbsent(row.message().turnId,k -> new ArrayList<>()).add(row);
        long to = 0;
        for (var group : grouped.values()) {
            var chunk = group.stream().filter(m -> !selected.contains(m.message().id)).map(m -> line(m,compress?"待压缩":"近期消息")).toList();
            if (cost(materials)+cost(chunk)-1536>capacity || selected.size()+chunk.size()>100) {
                if (compress) break;
                throw new ApiError.Failure(409,"COMPRESSION_REQUIRED","当前对话需要先压缩历史消息",Map.of());
            }
            materials.addAll(chunk);
            group.forEach(m -> selected.add(m.message().id));
            to = group.getLast().message().seq;
        }
        if (compress && to==0) throw ApiError.invalid(rows.isEmpty()?"暂无可压缩的对话":"最早一轮超过模型容量，请更换模型");
        if (!compress && session.throughSeq>0) {
            // Short follow-ups can still refer to the last explicit request covered by compression.
            var previous = history(session.id,turn.baseRevisionId,COMPLETED_EDITS+"and m.seq<=:seq order by m.seq desc")
                .setParameter("seq",session.throughSeq).setMaxResults(2).getResultList();
            for (var row : previous.reversed()) {
                if (selected.contains(row.message().id)) continue;
                var material = line(row,"压缩前最后一轮");
                if (selected.size()==100 || cost(materials)+material.bytes().length+8>capacity) break;
                materials.add(material);
                selected.add(row.message().id);
            }
        }
        var ids = materials.stream().filter(m -> m.kind().equals("message")).map(Material::id).toList();
        var context = new Context(limit,cost(materials),ids,compress,recall);
        return new ChatInput(session.id,turn.id,turn.baseRevisionId,session.pdfDraftId,turn.id,scope,facts,materials,context,
            compress?rows.getFirst().message().seq:0,compress?to:0);
    }
}
