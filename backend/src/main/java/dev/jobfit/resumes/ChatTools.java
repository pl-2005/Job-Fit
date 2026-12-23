package dev.jobfit.resumes;

import dev.jobfit.shared.api.ApiError;
import dev.jobfit.shared.agent.AgentReads;
import dev.jobfit.shared.agent.WorkspaceWrite;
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

    private final PdfVision vision;
    private final AgentReads reads;
    private final PhotoTools photos;
    private final dev.jobfit.imports.DocumentReader documents;

    ChatTools(JdbcClient db,EntityManager em,ObjectMapper json,PdfVision vision,AgentReads reads,PhotoTools photos,dev.jobfit.imports.DocumentReader documents) {
        this.documents=documents;
        this.photos=photos;
        this.reads=reads;
        this.vision=vision;
        this.db=db;
        this.em=em;
        this.json=json;
    }

    private static final Map<String,Set<String>> TOOLS=Map.of(
        "write_tools",Set.of("global_chat"),
        "list_photos",Set.of("global_chat","resume_revise","pdf_adjust"),
        "read_photo",Set.of("global_chat","resume_revise","pdf_adjust"),
        "search_history",Set.of("global_chat","resume_revise","pdf_adjust"),
        "read_draft",Set.of("global_chat","resume_revise","pdf_adjust"),
        "selected_facts",Set.of("resume_revise","pdf_adjust"),
        "read_preview",Set.of("pdf_adjust"),
        "render_preview",Set.of("pdf_adjust"),
        "search_workspace",Set.of("global_chat","resume_revise","pdf_adjust"));

    private static final Map<String,String> SOURCES=Map.ofEntries(
        Map.entry("overview","""
            select current_date as today,(select count(*) from resume) as resumes,
                (select count(*) from application) as applications,
                (select count(*) from interview_round where position is not null) as interviews,
                (select count(*) from interview_question q join interview_round i on q.round_id=i.id
                    where i.position is not null) as questions,
                (select jsonb_object_agg(kind,total) from
                    (select kind,count(*) total from profile_item where archived_at is null
                        group by kind) counts) as profile_by_kind,
                (select jsonb_object_agg(status,total) from
                    (select status,count(*) total from job group by status) counts) as jobs_by_status"""),
        Map.entry("imports","""
            select b.id batch_id,b.version,b.created_at,b.state,c.id,c.version candidate_version,c.conflict_revision_id,
                (select jsonb_agg(jsonb_build_object('source_id',s.id,'unit_id',u.id,'version',u.version,'state',u.state))
                 from import_source s left join import_unit u on u.source_id=s.id
                 where s.batch_id=b.id and s.removed_at is null) units,c.kind,c.disposition,c.decision,
                coalesce(c.corrected,c.extracted) as data,c.applied_revision_id
            from import_batch b left join import_candidate c on c.batch_id=b.id
            order by b.created_at desc,b.id,c.id"""),
        Map.entry("import_text","""
            select s.batch_id,u.id,u.locator,t.body,t.revision_no from import_source s
            join import_unit u on u.source_id=s.id join import_text_revision t on t.id=u.current_text_revision_id
            where s.removed_at is null and u.state='ready' order by s.position,u.position"""),
        Map.entry("profile_history","""
            select i.id item_id,i.kind,i.archived_at,r.id revision,r.revision_no,r.created_at,r.data
            from profile_item i join profile_item_revision r on r.item_id=i.id order by r.created_at desc,r.id"""),
        Map.entry("settings","select version,avatar_photo_id,display_defaults from profile"),
        Map.entry("tasks","""
            select * from (
                select t.id,t.version,u.id unit_id,t.purpose,t.state,t.updated_at,u.error_code from resume_task t left join resume_unit u on t.id=u.task_id
                union all select id,version,null::uuid,purpose,state,updated_at,error_code from import_task
                union all select t.id,t.version,u.id unit_id,t.purpose,t.state,t.updated_at,u.error_code from application_task t
                    left join application_unit u on t.id=u.task_id
            ) tasks order by updated_at desc,id"""),
        Map.entry("archives","""
            select a.job_id,a.applied_on,f.id,f.format,f.language,f.version_no,f.asset_id
            from application_file f join application a on a.id=f.application_id order by a.applied_on desc,f.id"""),
        Map.entry("layouts","""
            select l.resume_id,d.id,d.template_id,t.template_key,d.layout,v.page_count,v.issues
            from draft_revision d join resume_language l on l.id=d.language_id
            join pdf_draft p on p.current_revision_id=d.id join document_template t on t.id=d.template_id
            left join pdf_preview v on v.revision_id=d.id order by d.created_at desc,d.id"""),
        Map.entry("identity","""
            select i.id item_id,i.kind,r.id as revision,r.revision_no,r.created_at,r.data
            from profile_item i join profile_item_revision r on r.id=i.current_revision_id
            where i.archived_at is null and i.kind='identity' order by r.created_at desc,r.id"""),
        Map.entry("profile","""
            select i.id item_id,i.kind,r.id as revision,r.revision_no,r.source_kind,r.created_at,
                r.data
            from profile_item i join profile_item_revision r on r.id=i.current_revision_id
            where i.archived_at is null order by r.created_at desc,r.id"""),
        Map.entry("companies","""
            select c.id,c.version,c.name,c.website,c.notes,(select count(*) from job j where j.company_id=c.id) as jobs
            from company c order by c.name"""),
        Map.entry("jobs","""
            select j.id,j.version,j.url,j.company_id,c.name as company,c.notes company_notes,j.title,j.location,j.status,j.notes,j.updated_at
            from job j join company c on c.id=j.company_id order by j.updated_at desc,j.id"""),
        Map.entry("jd","""
            select j.id as job_id,d.id jd_revision_id,c.name as company,j.title,d.revision_no,d.id=j.current_jd_revision_id as current,
                d.created_at,d.body
            from job_jd_revision d join job j on j.id=d.job_id join company c on c.id=j.company_id
            order by d.created_at desc,d.id"""),
        Map.entry("analyses","""
            select r.job_id,a.id as analysis_id,r.id as resume_id,r.title,c.name as company,j.title as job,
                a.analysis_no,a.language_hint,a.evidence_version,a.scope,a.created_at,
                a.id=r.current_analysis_id as current,
                (select count(*) from job_requirement q where q.analysis_id=a.id) as requirements
            from job_analysis a join resume r on r.id=a.resume_id
            left join job j on j.id=r.job_id left join company c on c.id=j.company_id
            order by a.created_at desc,a.id"""),
        Map.entry("requirements","""
            select r.job_id,a.resume_id,r.title,a.analysis_no,a.id=r.current_analysis_id as current,q.category,q.quote,q.gap,
                q.needs_review,(select jsonb_agg(e.explanation) from requirement_evidence e where e.requirement_id=q.id) as evidence
            from job_requirement q join job_analysis a on a.id=q.analysis_id join resume r on r.id=a.resume_id
            order by a.created_at desc,a.id,q.position"""),
        Map.entry("resumes","""
            select r.id,r.photo_id,r.display_options,r.title,r.job_id,c.name as company,j.title as job,l.id as language_id,l.language,
                l.current_revision_id,l.current_revision_id is not null as has_draft,r.version,r.updated_at
            from resume r join resume_language l on l.resume_id=r.id left join job j on j.id=r.job_id
            left join company c on c.id=j.company_id order by r.updated_at desc,l.id"""),
        Map.entry("resume_items","""
            select r.id as resume_id,r.title,s.position,i.id as item_id,i.kind,
                coalesce(v.data->>'title',v.data->>'label',v.data->>'original',i.kind) as item_title,v.id as revision_id,v.data
            from resume_item_selection s join resume r on r.id=s.resume_id
            join profile_item i on i.id=s.item_id join profile_item_revision v on v.id=i.current_revision_id
            where i.archived_at is null
            order by r.updated_at desc,r.id,s.position"""),
        Map.entry("versions","""
            select l.resume_id,l.id language_id,r.title,l.language,d.id,d.revision_no,d.origin,d.pdf_draft_id,d.template_id,
                d.pdf_header,d.layout,d.gaps,d.created_at,d.id=coalesce(p.current_revision_id,l.current_revision_id) as current,
                v.id preview_id,v.page_count,v.issues,f.id final_id,f.format,f.version_no,f.confirmed_at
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
                (select jsonb_agg(jsonb_build_object('archiveId',f.id,'format',f.format,'language',f.language,'version',f.version_no,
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
            select q.id as question_id,q.version,q.round_id,j.id as job_id,c.name as company,j.title,i.position,i.interviewed_on,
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
            select j.id as job_id,c.name as company,j.title,i.position,i.interviewed_on,m.title,m.kind,t.id as text_revision_id,t.body
            from interview_material m join interview_text t on t.id=m.text_revision_id
            join interview_round i on i.id=m.round_id join job j on j.id=i.job_id join company c on c.id=j.company_id
            where not m.removed and i.position is not null order by i.interviewed_on desc nulls last,t.id""")
    );

    private static final Pattern SECRET=Pattern.compile(
        "(?i)(?:密码|密钥|token|password|api[_ -]?key)\\s*[:：=]\\s*[^\\s,，;；]+|sk-[\\w-]{10,}");

    record Log(UUID attempt,String name,String source,int hits,java.time.Instant at) {}

    List<Log> calls(UUID task) {
        return db.sql("select * from chat_tool_call where task_id=? order by created_at").param(task)
            .query((rs,i) -> new Log(rs.getObject("attempt_id",UUID.class),rs.getString("tool_name"),
                rs.getString("source"),rs.getInt("hits"),rs.getTimestamp("created_at").toInstant())).list();
    }

    String redact(String s) {
        return s==null?null:SECRET.matcher(s).replaceAll("[已隐藏]");
    }

    private Object clean(Object value) {
        if (value instanceof Map<?,?> map) {
            var result=new LinkedHashMap<String,Object>();
            map.forEach((k,v) -> result.put(k.toString(),clean(v)));
            return result;
        }
        if (value instanceof List<?> list) return list.stream().map(v -> clean(v)).toList();
        if (!(value instanceof String s) || s.matches("(?i)[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}")) return value;
        return redact(s);
    }

    private static int number(Map<String,Object> args,String key,int fallback,int min,int max) {
        if (args.getOrDefault(key,fallback) instanceof Integer n && n>=min && n<=max) return n;
        throw ApiError.invalid("查询范围无效");
    }

    List<String> sources(String purpose) {
        var names=new HashSet<>(SOURCES.keySet());
        if ("job_analyze".equals(purpose)) names.addAll(List.of("company_jobs","jd_history"));
        if (purpose.startsWith("interview_")) names.add("current_round");
        return names.stream().filter(name -> {
            var source=WorkspaceSources.source(purpose,name);
            return reads.allows(purpose,source.tool(),source.scope()) &&
                (!"profile".equals(name) || reads.allows(purpose,"read_identity","workspace"));
        }).sorted().toList();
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
        int count=db.sql("select count(*) from chat_tool_call where attempt_id=? and tool_name<>'read_photo'").param(unit.attemptId).query(Integer.class).single();
        if (count>=BUDGET && !"read_photo".equals(request.name())) throw new ApiError.Failure(409,"BUDGET_EXHAUSTED","本轮查询次数已用完",Map.of());
        var args=request.arguments();
        if ("write_tools".equals(request.name())) {
            if (args==null || !args.keySet().equals(Set.of("module")) || !(args.get("module") instanceof String module))
                throw ApiError.invalid("请选择业务模块");
            var catalog=WorkspaceWrite.catalog(module);
            var data=new LinkedHashMap<String,Object>();
            data.put("tools",catalog);
            if ("resumes".equals(module))
                data.put("templates",db.sql("select id,language,format,template_key from document_template").query().listOfRows());
            log(unit,request,module,catalog.size(),List.of());
            return Map.of("callId",request.callId(),"remaining",BUDGET-count-1,"data",data);
        }
        if (Set.of("list_photos","read_photo").contains(request.name())) {
            reads.require(task.purpose,"read_photo","workspace");
            if (args==null) throw ApiError.invalid("照片查询参数无效");
            Map<String,Object> data;
            int hits;
            if ("list_photos".equals(request.name())) {
                if (!Set.of("offset","limit","query").containsAll(args.keySet()) ||
                    !(args.getOrDefault("query","") instanceof String query) || query.length()>160)
                    throw ApiError.invalid("照片查询范围无效");
                data=photos.list(query,number(args,"offset",0,0,100000),number(args,"limit",10,1,10));
                hits=((List<?>)data.get("matches")).size();
            } else {
                if (!args.keySet().equals(Set.of("photoId")) || !(args.get("photoId") instanceof String id) ||
                    !(Boolean.TRUE.equals(task.route.get("imageVision")) || Boolean.TRUE.equals(task.route.get("pdfVision"))))
                    throw ApiError.invalid("查看照片需要照片编号和视觉模型");
                if (!db.sql("""
                    select exists(select 1 from chat_tool_call where attempt_id=? and tool_name='list_photos'
                        and jsonb_exists(targets,?))
                    """).params(unit.attemptId,id).query(Boolean.class).single())
                    throw ApiError.invalid("请先列出本轮照片");
                try { data=photos.read(UUID.fromString(id)); }
                catch (IllegalArgumentException ex) { throw ApiError.invalid("照片编号无效"); }
                hits=1;
            }
            log(unit,request,"photos",hits,(List<?>)data.getOrDefault("matches",List.of()));
            int cost="read_photo".equals(request.name())?0:1;
            return Map.of("callId",request.callId(),"remaining",BUDGET-count-cost,"data",data);
        }
        if ("read_preview".equals(request.name()) || "render_preview".equals(request.name())) {
            reads.require(task.purpose,"read_preview","current");
            var result=vision.run(task,request.name(),args);
            db.sql("insert into chat_tool_call(task_id,attempt_id,call_id,tool_name,hits,source) values(?,?,?,?,?,?)")
                .params(task.id,unit.attemptId,request.callId(),request.name(),result.pageCount(),"pdf").update();
            return Map.of("callId",request.callId(),"remaining",BUDGET-count-1,"data",result);
        }
        if (args==null || !Set.of("query","offset","limit","sectionIds","source","start","revisionId").containsAll(args.keySet()) ||
            !(args.getOrDefault("query","") instanceof String query) || query.length()>160)
            throw ApiError.invalid("查询参数无效");
        int limit=number(args,"limit",5,1,10), offset=number(args,"offset",0,0,100000);
        int start=number(args,"start",0,0,1000000);
        UUID revisionId=null;
        if (args.get("revisionId") instanceof String raw) {
            try { revisionId=UUID.fromString(raw); } catch (IllegalArgumentException e) { throw ApiError.invalid("稿件修订标识无效"); }
        } else if (args.containsKey("revisionId")) throw ApiError.invalid("稿件修订标识无效");
        var matches=new ArrayList<Object>();
        var turn=em.find(Chat.Turn.class,input.turnId());
        var name=request.name();
        String category="";
        if ("read_draft".equals(name)) {
            if (!(args.getOrDefault("sectionIds",List.of()) instanceof List<?> ids) || ids.size()>10 ||
                ids.stream().anyMatch(id -> !(id instanceof String)))
                throw ApiError.invalid("段落范围无效");
            reads.require(task.purpose,"read_resume",input.baseRevisionId()==null?"workspace":"current");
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
                .map(s -> clean(json.convertValue(s,Map.class)))
                .filter(s -> contains(s,query)).skip(offset).limit(limit+1).toList();
            matches.addAll(rows);
        } else if ("selected_facts".equals(name)) {
            reads.require(task.purpose,"read_selection","current");
            input.facts().stream().map(f -> clean(json.convertValue(f,Map.class)))
                .filter(f -> contains(f,query)).skip(offset).limit(limit+1).forEach(matches::add);
        } else {
            JdbcClient.StatementSpec statement;
            if ("search_history".equals(name)) {
                reads.require(task.purpose,"read_chat","session");
                statement=db.sql("""
                    select row_to_json(h)::text from (
                        select m.seq,m.role,m.content as text,m.turn_id as "turnId",
                            case when t.decision='pending' and t.base_revision_id<>? then 'stale' else t.decision end as "suggestionState"
                        from chat_message m join chat_turn t on t.id=m.turn_id
                        join resume_task r on r.id=t.task_id where m.session_id=? and m.seq<? and t.intent<>'compress'
                        and r.state='completed' order by m.seq desc) h""").params(input.baseRevisionId(),input.sessionId(),turn.position);
            } else if ("search_workspace".equals(name) && args.get("source") instanceof String source && SOURCES.containsKey(source)) {
                if (Set.of("sections","versions").contains(source) && !input.sectionIds().isEmpty()) throw ApiError.invalid("已限定段落范围");
                if (!sources(task.purpose).contains(source)) throw ApiError.invalid("该来源不在本轮读取范围");
                category=source;
                var ctx=resumeContext(task);
                statement=statement(ctx,source);
            } else throw ApiError.invalid("工具或检索来源无效");
            try (var rows=statement.query(String.class).stream()) {
                rows.map(this::workspaceRow).filter(row -> contains(row,query))
                    .skip(offset).limit(limit+1).forEach(matches::add);
            }
        }
        var data=page(matches,limit,start);
        log(unit,request,category,matches.size(),matches);
        return Map.of("callId",request.callId(),"remaining",BUDGET-count-1,"data",data);
    }

    private void log(ResumeTask.Unit unit,EvidenceTools.Request request,String source,int hits,List<?> rows) {
        var targets=new LinkedHashMap<UUID,String>();
        if (("global_chat".equals(unit.task.purpose) || "photos".equals(source)) && !source.isEmpty())
            for (var row:rows) if (row instanceof Map<?,?> m)
                for (var field:List.of("id","item_id","application_id","question_id","material_id","round_id","job_id",
                        "language_id","pdf_draft_id","batch_id","company_id"))
                    if (m.get(field)!=null) {
                        var label=new StringJoiner(" · ");
                        for (var key:List.of("company","name","title","label","kind","question","purpose","channel","position"))
                            if (m.get(key)!=null) label.add(m.get(key).toString());
                        var text=label.toString();
                        targets.put(UUID.fromString(m.get(field).toString()),text.substring(0,Math.min(text.length(),160)));
                    }
        db.sql("insert into chat_tool_call(task_id,attempt_id,call_id,tool_name,hits,source,targets) values(?,?,?,?,?,?,?::jsonb)")
            .params(unit.task.id,unit.attemptId,request.callId(),request.name(),hits,source,json.writeValueAsString(targets)).update();
    }

    private Map<String,Object> page(ArrayList<Object> matches,int limit,int start) {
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
        return Map.of("matches",page,"more",more);
    }

    WorkspaceSources.Context resumeContext(ResumeTask task) {
        UUID job=task.resumeId==null?null:db.sql("select job_id from resume where id=?").param(task.resumeId)
            .query(UUID.class).optional().orElse(null);
        return new WorkspaceSources.Context(task.purpose,task.resumeId,job,null,null);
    }

    private JdbcClient.StatementSpec statement(WorkspaceSources.Context ctx,String source) {
        if (!sources(ctx.purpose()).contains(source)) throw ApiError.invalid("该来源不在本轮读取范围");
        var grant=WorkspaceSources.source(ctx.purpose(),source);
        var key=switch(source) {
            case "company_jobs" -> "jobs";
            case "jd_history" -> "jd";
            case "current_round" -> "rounds";
            default -> source;
        };
        var sql="select row_to_json(h)::text from ("+SOURCES.get(key)+") h";
        if (grant.predicate()==null) return db.sql(sql);
        return db.sql(sql+" where "+grant.predicate()).param("resume",ctx.resume()).param("job",ctx.job())
            .param("batch",ctx.batch()).param("round",ctx.round());
    }

    private Object workspaceRow(String raw) {
        var row=json.readValue(raw,new tools.jackson.core.type.TypeReference<Map<String,Object>>() {});
        if (row.remove("asset_id") instanceof String id) {
            var text=documents.archiveText(UUID.fromString(id));
            row.put("body",text.isBlank()?"未提取到可读正文":text);
        }
        return clean(row);
    }

    Map<String,Object> context(WorkspaceSources.Context ctx,Map<String,Object> args) {
        if (args==null || !Set.of("source","query","limit","offset","start").containsAll(args.keySet())
            || !(args.get("source") instanceof String source) || !(args.getOrDefault("query","") instanceof String query)
            || query.length()>160) throw ApiError.invalid("查询参数无效");
        if ("catalog".equals(source)) return Map.of("sources",sources(ctx.purpose()));
        int limit=number(args,"limit",3,1,10),offset=number(args,"offset",0,0,100000);
        int start=number(args,"start",0,0,1000000);
        var matches=new ArrayList<Object>();
        try (var rows=statement(ctx,source).query(String.class).stream()) {
            rows.map(this::workspaceRow).filter(row -> contains(row,query)).skip(offset).limit(limit+1).forEach(matches::add);
        }
        return page(matches,limit,start);
    }

    Map<String,Object> interviewProfile(EvidenceTools.Request request,String purpose) {
        reads.require(purpose,"read_profile","workspace");
        reads.require(purpose,"read_identity","workspace");
        var args=request.arguments();
        if (request.callId()==null || args==null || !args.keySet().equals(Set.of("source","query")) ||
            !"profile".equals(args.get("source")) || !(args.get("query") instanceof String query) ||
            query.isBlank() || query.length()>80) throw ApiError.invalid("需要个人资料关键词");
        try (var rows=db.sql("select json_build_object('kind',kind,'data',data)::text from ("+SOURCES.get("profile")+") h")
                .query(String.class).stream()) {
            var matches=rows.map(raw -> clean(json.readValue(raw,Map.class)))
                .filter(row -> contains(row,query) && json.writeValueAsString(row).length()<=3200).limit(4).toList();
            return Map.of("callId",request.callId(),"remaining",0,"data",
                Map.of("matches",matches.stream().limit(3).toList(),"more",matches.size()>3));
        }
    }

    private boolean contains(Object row,String query) {
        if (query.isBlank()) return true;
        var haystack=json.writeValueAsString(row).toLowerCase(Locale.ROOT);
        if (row instanceof Map<?,?> data && "identity".equals(data.get("kind")))
            haystack+=" 个人信息 基本信息 姓名 所在地 求职意向 联系方式 手机 电话 邮箱 链接 email phone";
        for (var term:query.strip().toLowerCase(Locale.ROOT).split("\\s+"))
            if (!haystack.contains(term)) return false;
        return true;
    }
}
