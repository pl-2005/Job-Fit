package dev.jobfit.resumes;

import dev.jobfit.shared.api.ApiError;
import jakarta.persistence.EntityManager;
import java.util.*;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

/** Read-only projections for the local, single-profile workspace. Never accept SQL or session ids from the model. */
@Component
class ChatTools {
    static final int BUDGET=8;
    private final JdbcClient db;
    private final EntityManager em;
    private final ObjectMapper json;

    ChatTools(JdbcClient db,EntityManager em,ObjectMapper json) {
        this.db=db;
        this.em=em;
        this.json=json;
    }

    private static final Map<String,Set<String>> TOOLS=Map.of(
        "search_history",Set.of("global_chat","resume_revise","pdf_adjust"),
        "read_draft",Set.of("global_chat","resume_revise","pdf_adjust"),
        "selected_facts",Set.of("resume_revise"),
        "search_workspace",Set.of("global_chat","resume_revise","pdf_adjust"));

    private static final Map<String,String> SOURCES=Map.ofEntries(
        Map.entry("overview","""
            select current_date as today,(select count(*) from resume) as resumes,
                (select count(*) from application) as applications,
                (select count(*) from interview_round where position is not null) as interviews,
                (select count(*) from interview_question q join interview_round i on q.round_id=i.id
                    where i.position is not null) as questions,
                (select jsonb_object_agg(kind,total) from
                    (select kind,count(*) total from profile_item where archived_at is null and kind<>'reference'
                        group by kind) counts) as profile_by_kind,
                (select jsonb_object_agg(status,total) from
                    (select status,count(*) total from job group by status) counts) as jobs_by_status"""),
        Map.entry("imports","""
            select b.created_at,b.state,c.kind,c.disposition,count(c.id) as candidates
            from import_batch b left join import_candidate c on c.batch_id=b.id
            group by b.id,c.kind,c.disposition order by b.created_at desc,c.kind,c.disposition"""),
        Map.entry("profile","""
            select i.kind,r.id as revision,r.revision_no,r.source_kind,r.created_at,
                case when i.kind='identity' then jsonb_build_object('headline',r.data->'headline')
                when i.kind='proper_name' and r.data->>'confirmed'='false' then r.data-'translated'
                else r.data-'url' end as data
            from profile_item i join profile_item_revision r on r.id=i.current_revision_id
            where i.archived_at is null and i.kind<>'reference' order by r.created_at desc,r.id"""),
        Map.entry("companies","""
            select c.id,c.name,c.notes,(select count(*) from job j where j.company_id=c.id) as jobs
            from company c order by c.name"""),
        Map.entry("jobs","""
            select j.id,c.name as company,j.title,j.location,j.status,j.notes,j.updated_at
            from job j join company c on c.id=j.company_id order by j.updated_at desc,j.id"""),
        Map.entry("jd","""
            select j.id as job_id,c.name as company,j.title,d.revision_no,d.id=j.current_jd_revision_id as current,
                d.created_at,d.body
            from job_jd_revision d join job j on j.id=d.job_id join company c on c.id=j.company_id
            order by d.created_at desc,d.id"""),
        Map.entry("analyses","""
            select a.id as analysis_id,r.id as resume_id,r.title,c.name as company,j.title as job,
                a.analysis_no,a.language_hint,a.evidence_version,a.scope,a.created_at,
                a.id=r.current_analysis_id as current,
                (select count(*) from job_requirement q where q.analysis_id=a.id) as requirements
            from job_analysis a join resume r on r.id=a.resume_id
            left join job j on j.id=r.job_id left join company c on c.id=j.company_id
            order by a.created_at desc,a.id"""),
        Map.entry("requirements","""
            select a.resume_id,r.title,a.analysis_no,a.id=r.current_analysis_id as current,q.category,q.quote,q.gap,
                q.needs_review,(select jsonb_agg(e.explanation) from requirement_evidence e where e.requirement_id=q.id) as evidence
            from job_requirement q join job_analysis a on a.id=q.analysis_id join resume r on r.id=a.resume_id
            order by a.created_at desc,a.id,q.position"""),
        Map.entry("resumes","""
            select r.id,r.title,r.job_id,c.name as company,j.title as job,l.id as language_id,l.language,
                l.current_revision_id,l.current_revision_id is not null as has_draft,r.version,r.updated_at
            from resume r join resume_language l on l.resume_id=r.id left join job j on j.id=r.job_id
            left join company c on c.id=j.company_id order by r.updated_at desc,l.id"""),
        Map.entry("resume_items","""
            select r.id as resume_id,r.title,s.position,i.id as item_id,i.kind,
                coalesce(v.data->>'title',v.data->>'label',v.data->>'original',i.kind) as item_title,v.id as revision_id
            from resume_item_selection s join resume r on r.id=s.resume_id
            join profile_item i on i.id=s.item_id join profile_item_revision v on v.id=i.current_revision_id
            where i.archived_at is null and i.kind<>'reference'
            order by r.updated_at desc,r.id,s.position"""),
        Map.entry("versions","""
            select l.resume_id,r.title,l.language,d.id,d.revision_no,d.origin,d.pdf_draft_id,d.template_id,
                d.layout,d.gaps,d.created_at,d.id=coalesce(p.current_revision_id,l.current_revision_id) as current,
                v.page_count,v.issues,f.format,f.version_no,f.confirmed_at
            from draft_revision d join resume_language l on l.id=d.language_id join resume r on r.id=l.resume_id
            left join pdf_draft p on p.id=d.pdf_draft_id left join pdf_preview v on v.revision_id=d.id
            left join document_final f on f.revision_id=d.id
            order by d.created_at desc,d.id,f.version_no desc"""),
        Map.entry("sections","""
            select l.resume_id,r.title,l.language,d.id as revision,d.revision_no,d.origin,d.created_at,
                d.pdf_draft_id,d.layout,d.id=coalesce(p.current_revision_id,l.current_revision_id) as current,s.section
            from draft_revision d join resume_language l on l.id=d.language_id join resume r on r.id=l.resume_id
            left join pdf_draft p on p.id=d.pdf_draft_id
            cross join lateral jsonb_array_elements(d.body->'sections') with ordinality s(section,pos)
            order by d.created_at desc,d.id,s.pos"""),
        Map.entry("applications","""
            select a.id as application_id,j.id as job_id,c.name as company,j.title,j.location,j.status,a.applied_on,
                a.channel,a.notes,a.version,
                (select jsonb_agg(jsonb_build_object('format',f.format,'language',f.language,'version',f.version_no,
                    'source',f.source_kind) order by f.format,f.language) from application_file f
                    where f.application_id=a.id) as files
            from application a join job j on j.id=a.job_id join company c on c.id=j.company_id
            order by a.applied_on desc,a.id"""),
        Map.entry("rounds","""
            select i.id as round_id,j.id as job_id,c.name as company,j.title,i.position,i.version,i.interviewed_on,
                i.types,i.mode,i.result,i.feedback,i.preparation,
                (select count(*) from interview_material m where m.round_id=i.id and not m.removed) as materials,
                (select count(*) from interview_question q where q.round_id=i.id) as questions
            from interview_round i join job j on j.id=i.job_id join company c on c.id=j.company_id
            where i.position is not null order by i.interviewed_on desc nulls last,i.id"""),
        Map.entry("questions","""
            select q.id as question_id,j.id as job_id,c.name as company,j.title,i.position,i.interviewed_on,
                q.topic,q.question,q.follow_ups,q.answer_summary,q.evaluation,q.suggested_answer
            from interview_question q join interview_round i on i.id=q.round_id join job j on j.id=i.job_id
            join company c on c.id=j.company_id where i.position is not null
            order by i.interviewed_on desc nulls last,q.id"""),
        Map.entry("interview_materials","""
            select i.id as round_id,c.name as company,j.title,i.position,i.interviewed_on,m.id as material_id,
                m.kind,m.title,m.version,m.text_revision_id is not null as has_text,a.mime_type,a.byte_size
            from interview_material m join interview_round i on i.id=m.round_id join job j on j.id=i.job_id
            join company c on c.id=j.company_id left join file_asset a on a.id=m.asset_id
            where not m.removed and i.position is not null
            order by i.interviewed_on desc nulls last,m.id"""),
        Map.entry("interview_text","""
            select c.name as company,j.title,i.position,i.interviewed_on,m.title,m.kind,t.id as text_revision_id,t.body
            from interview_material m join interview_text t on t.id=m.text_revision_id
            join interview_round i on i.id=m.round_id join job j on j.id=i.job_id join company c on c.id=j.company_id
            where not m.removed and i.position is not null order by i.interviewed_on desc nulls last,t.id""")
    );

    private static final Pattern PRIVATE=Pattern.compile(
        "(?i)https?://\\S+|[\\w.+-]{1,128}@[\\w.-]+|(?<!\\d)(?:\\+?86[- ]?)?1[3-9]\\d[- ]?\\d{4}[- ]?\\d{4}(?!\\d)"
        +"|(?<!\\d)\\d{15,19}[xX]?(?!\\d)|(?:微信号?|电话|地址|密码|密钥|token|password|api[_ -]?key)\\s*[:：=]\\s*[^\\s,，;；]+|sk-[\\w-]{10,}");

    record Log(UUID attempt,String name,String source,int hits,java.time.Instant at) {}

    List<Log> calls(UUID task) {
        return db.sql("select * from chat_tool_call where task_id=? order by created_at").param(task)
            .query((rs,i) -> new Log(rs.getObject("attempt_id",UUID.class),rs.getString("tool_name"),
                rs.getString("source"),rs.getInt("hits"),rs.getTimestamp("created_at").toInstant())).list();
    }

    List<String> personal() {
        var values=new ArrayList<String>();
        for (String raw:db.sql("""
            select r.data::text from profile_item i join profile_item_revision r on r.id=i.current_revision_id
            where i.kind='identity' and i.archived_at is null""").query(String.class).list()) {
            var identity=json.readTree(raw);
            for (var key:List.of("nameZh","nameEn","location")) values.add(identity.path(key).asString(""));
            for (var key:List.of("links","contacts"))
                for (var item:identity.path(key)) values.add(item.path("value").asString(""));
        }
        values.removeIf(String::isBlank);
        return values;
    }

    String redact(String s,List<String> personal) {
        if (s==null) return null;
        for (var token:personal) s=s.replace(token,"[已隐藏]");
        return PRIVATE.matcher(s).replaceAll("[已隐藏]");
    }

    private Object clean(Object value,List<String> personal) {
        if (value instanceof Map<?,?> map) {
            var result=new LinkedHashMap<String,Object>();
            map.forEach((k,v) -> result.put(k.toString(),clean(v,personal)));
            return result;
        }
        if (value instanceof List<?> list) return list.stream().map(v -> clean(v,personal)).toList();
        if (!(value instanceof String s) || s.matches("(?i)[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}")) return value;
        return redact(s,personal);
    }

    private static int number(Map<String,Object> args,String key,int fallback,int min,int max) {
        if (args.getOrDefault(key,fallback) instanceof Integer n && n>=min && n<=max) return n;
        throw ApiError.invalid("查询范围无效");
    }

    Map<String,Object> invoke(ResumeTask.Unit unit,EvidenceTools.Request request) {
        var task=unit.task;
        var input=task.chatInput;
        if (!Set.of("global_chat","resume_revise","pdf_adjust").contains(task.purpose) ||
            !unit.id.equals(request.unitId()) || !task.id.equals(request.taskId()) ||
            !input.turnId().equals(request.roundId()) || request.callId()==null) throw ApiError.missing();
        var allowed=TOOLS.get(request.name());
        if (allowed==null) throw ApiError.invalid("工具或检索来源无效");
        if (!allowed.contains(task.purpose)) throw ApiError.invalid("工具在本次对话不可用");
        int count=db.sql("select count(*) from chat_tool_call where attempt_id=?").param(unit.attemptId).query(Integer.class).single();
        if (count>=BUDGET) throw new ApiError.Failure(409,"BUDGET_EXHAUSTED","本轮查询次数已用完",Map.of());
        var args=request.arguments();
        if (args==null || !Set.of("query","offset","limit","sectionIds","source","start","revisionId").containsAll(args.keySet()) ||
            !(args.getOrDefault("query","") instanceof String query) || query.length()>160)
            throw ApiError.invalid("查询参数无效");
        int limit=number(args,"limit",5,1,10), offset=number(args,"offset",0,0,100000);
        int start=number(args,"start",0,0,1000000);
        UUID revisionId=null;
        if (args.get("revisionId") instanceof String raw) {
            try { revisionId=UUID.fromString(raw); } catch (IllegalArgumentException e) { throw ApiError.invalid("稿件修订标识无效"); }
        } else if (args.containsKey("revisionId")) throw ApiError.invalid("稿件修订标识无效");
        var personal=personal();
        var matches=new ArrayList<Object>();
        var turn=em.find(Chat.Turn.class,input.turnId());
        var name=request.name();
        String category="";
        if ("read_draft".equals(name)) {
            if (!(args.getOrDefault("sectionIds",List.of()) instanceof List<?> ids) || ids.size()>10 ||
                ids.stream().anyMatch(id -> !(id instanceof String)))
                throw ApiError.invalid("段落范围无效");
            ResumeResults.Draft base;
            if (input.baseRevisionId()!=null) {
                if (revisionId!=null && !revisionId.equals(input.baseRevisionId()))
                    throw ApiError.invalid("只能读取本轮当前稿");
                base=em.find(ResumeResults.Draft.class,input.baseRevisionId());
            } else {
                if (revisionId==null) throw ApiError.invalid("读取稿件正文需要修订标识");
                base=em.find(ResumeResults.Draft.class,revisionId);
            }
            if (base==null) throw ApiError.missing();
            var rows=base.body.sections().stream()
                .filter(s -> input.sectionIds().isEmpty() || input.sectionIds().contains(s.id()))
                .filter(s -> ids.isEmpty() || ids.contains(s.id().toString()))
                .map(s -> clean(json.convertValue(s,Map.class),personal))
                .filter(s -> contains(s,query)).skip(offset).limit(limit+1).toList();
            matches.addAll(rows);
        } else if ("selected_facts".equals(name)) {
            input.facts().stream().map(f -> clean(json.convertValue(f,Map.class),personal))
                .filter(f -> contains(f,query)).skip(offset).limit(limit+1).forEach(matches::add);
        } else {
            JdbcClient.StatementSpec statement;
            if ("search_history".equals(name)) {
                statement=db.sql("""
                    select row_to_json(h)::text from (
                        select m.seq,m.role,m.content as text from chat_message m join chat_turn t on t.id=m.turn_id
                        join resume_task r on r.id=t.task_id where m.session_id=? and m.seq<? and t.intent<>'compress'
                        and r.state='completed' order by m.seq desc) h""").params(input.sessionId(),turn.position);
            } else if ("search_workspace".equals(name) && args.get("source") instanceof String source && SOURCES.containsKey(source)) {
                if ("sections".equals(source) && !input.sectionIds().isEmpty()) throw ApiError.invalid("已限定段落范围");
                category=source;
                statement=db.sql("select row_to_json(h)::text from ("+SOURCES.get(source)+") h");
            } else throw ApiError.invalid("工具或检索来源无效");
            try (var rows=statement.query(String.class).stream()) {
                rows.map(raw -> clean(json.readValue(raw,Map.class),personal)).filter(row -> contains(row,query))
                    .skip(offset).limit(limit+1).forEach(matches::add);
            }
        }
        boolean more=matches.size()>limit;
        if (more) matches.removeLast();
        // Bound large source texts. Return an explicit continuation instead of pretending a fragment is a full record.
        var page=new ArrayList<Object>();
        for (var row:matches) {
            String raw=json.writeValueAsString(row);
            if (raw.length()<=3200 && start==0) page.add(row);
            else {
                int from=Math.min(start,raw.length());
                int to=Math.min(from+3200,raw.length());
                if (to<raw.length() && Character.isHighSurrogate(raw.charAt(to-1))) to--;
                if (from<raw.length() && Character.isLowSurrogate(raw.charAt(from))) from--;
                page.add(Map.of("fragment",raw.substring(from,to),"nextStart",to==raw.length()?0:to));
            }
        }
        db.sql("insert into chat_tool_call(task_id,attempt_id,call_id,tool_name,hits,source) values(?,?,?,?,?,?)")
            .params(task.id,unit.attemptId,request.callId(),name,page.size(),category).update();
        return Map.of("callId",request.callId(),"remaining",BUDGET-count-1,"data",Map.of("matches",page,"more",more));
    }

    private boolean contains(Object row,String query) {
        if (query.isBlank()) return true;
        var haystack=json.writeValueAsString(row).toLowerCase(Locale.ROOT);
        for (var term:query.strip().toLowerCase(Locale.ROOT).split("\\s+"))
            if (!haystack.contains(term)) return false;
        return true;
    }
}
