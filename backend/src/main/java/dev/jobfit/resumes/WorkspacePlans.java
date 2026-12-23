package dev.jobfit.resumes;

import dev.jobfit.shared.agent.WorkspaceWrite;
import dev.jobfit.shared.api.ApiError;
import java.util.*;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/** Plans run only when the verified global reply commits, or on a browser decision.
 * A model never gets an apply, confirm or undo endpoint. */
@Component
class WorkspacePlans {
    record Plan(String state,List<WorkspaceWrite> writes,List<WorkspaceWrite> undo,List<UUID> taskIds,Map<String,String> targets) {
        Summary summary() {
            return new Summary(state,writes,writes.stream().map(w -> w.check().label()).toList(),!undo.isEmpty(),taskIds,targets);
        }
    }
    record Summary(String state,List<WorkspaceWrite> writes,List<String> labels,boolean canUndo,List<UUID> taskIds,Map<String,String> targets) {}
    private final Map<String,WorkspaceWrite.Handler> handlers=new HashMap<>();
    private final JdbcClient db;
    private final ObjectMapper json;

    WorkspacePlans(List<WorkspaceWrite.Handler> modules,JdbcClient db,ObjectMapper json) {
        for (var module:modules) handlers.put(module.module(),module);
        this.db=db;
        this.json=json;
    }

    private static final Pattern UNCERTAIN=Pattern.compile(
        "不|别|禁止|勿|无需|先看|先别|如果|假设|建议|示例|举例|预览|模拟|如何|怎么|能否|是否|可以吗|能不能|会怎样|只读|只查|请问|为什么|曾经|上次|了吗|哪些|什么|确认后|等我|暂缓|[?？]|批量|全部|所有|每个|"
        +"(?i)\\b(no|not|never|if|could|would|should|how|preview|example|all|don't)\\b");
    private static final Pattern CREATE=Pattern.compile("新增|添加|新建|创建|录入|记录一|登记|(?i)\\b(add|create|record)\\b");
    private static final Pattern UPDATE=Pattern.compile("修改|更改|改成|改为|改到|更新|设置|设为|换成|设成|重命名|补充|调整|标记|(?i)\\b(update|change|set|rename|edit)\\b");

    static boolean direct(String instruction, WorkspaceWrite w) {
        if (!w.check().reversible() || UNCERTAIN.matcher(instruction).find()) return false;
        boolean create=w.name().startsWith("create_");
        if (!(create?CREATE:UPDATE).matcher(instruction).find()) return false;
        var v=w.values();
        if (!create && v.entrySet().stream().anyMatch(e -> e.getValue()==null)) return false;
        if (!create && v.containsKey("jd") && !instruction.matches("(?is).*(jd|职位描述|岗位描述).*")) return false;
        if (v.containsKey("avatarPhotoId") && !instruction.matches("(?is).*(头像|avatar).*")) return false;
        if (v.containsKey("displayDefaults") && !instruction.matches("(?s).*(展示|偏好|显示).*")) return false;
        if (v.containsKey("body") || v.containsKey("files") || v.containsKey("followUps") ||
            v.containsKey("itemIds") && !create || v.containsKey("position") || w.name().equals("edit_material"))
            return false;
        if (!create && v.get("data") instanceof Map<?,?> data &&
                (data.containsKey("contacts") || data.containsKey("links") || data.containsKey("facts"))) return false;
        if (!create && v.keySet().stream().allMatch(k -> k.startsWith("expected"))) return false;
        return switch(w.name()) {
            case "create_company","update_company" -> instruction.contains("公司") || instruction.toLowerCase().contains("company");
            case "create_job","update_job" -> instruction.matches("(?is).*(职位|岗位|招聘|jd|job).*");
            case "create_resume","update_resume" -> instruction.matches("(?is).*(简历|resume).*");
            case "rename_photo" -> instruction.matches("(?is).*(照片|图片|photo).*");
            case "update_settings" -> instruction.matches("(?is).*(头像|展示|偏好|avatar).*");
            case "edit_pdf" -> instruction.toLowerCase().contains("pdf");
            case "create_round","update_round" -> instruction.contains("面试");
            case "create_question","update_question" -> instruction.matches("(?s).*(题|问题).*");
            case "update_application" -> instruction.contains("投递");
            case "create_item","update_item" -> instruction.matches("(?s).*(个人|资料|经历|技能|姓名|简介|求职意向|教育|项目|专名|所在地).*");
            default -> false;
        };
    }

    String submit(Chat.Turn turn,UUID attempt,JsonNode proposed) {
        if (!proposed.isArray() || proposed.isEmpty() || proposed.size()>100 || proposed.toString().length()>200000)
            throw ApiError.invalid("请核对写入数量和内容");
        var writes=List.of(json.treeToValue(proposed,WorkspaceWrite[].class));
        var targets=new LinkedHashMap<String,String>();
        for (var w:writes) {
            var spec=w.check();
            boolean declared=db.sql("""
                select exists(select 1 from chat_tool_call where attempt_id=? and tool_name='write_tools' and source=?)
                """).params(attempt,spec.module()).query(Boolean.class).single();
            if (!declared) throw ApiError.invalid("本轮未加载对应的写入工具");
            if (w.id()!=null) {
                String id=w.id().toString();
                var label=db.sql("""
                    select targets->>? from chat_tool_call where attempt_id=? and tool_name in ('search_workspace','list_photos')
                        and jsonb_exists(targets,?) order by created_at desc limit 1
                    """).params(id,attempt,id).query(String.class).optional()
                    .orElseThrow(() -> ApiError.invalid("请先查询写入目标"));
                targets.put(id,label);
            }
        }
        var plan=new Plan("pending",writes,List.of(),List.of(),targets);
        if (writes.size()==1 && direct(turn.requestText,writes.getFirst())) plan=execute(plan);
        save(turn,plan);
        return message(plan);
    }

    private Plan execute(Plan plan) {
        var undo=new ArrayList<WorkspaceWrite>();
        var tasks=new ArrayList<UUID>();
        for (var w:plan.writes) {
            if ("undo".equals(plan.state) && "delete_resume".equals(w.name())) {
                db.sql("select id from resume where id=? for update").param(w.id()).query(UUID.class).optional()
                    .orElseThrow(ApiError::missing);
                if (db.sql("""
                    select exists(select 1 from resume_task where resume_id=?)
                        or exists(select 1 from resume_language where resume_id=? and current_revision_id is not null)
                    """).params(w.id(),w.id()).query(Boolean.class).single())
                    throw new ApiError.Failure(409,"RESUME_CHANGED","这份简历已有后续任务或草稿，不能撤销创建",Map.of());
            }
            var inverse=handlers.get(w.check().module()).apply(UUID.randomUUID(),w,tasks);
            if (inverse!=null) undo.addFirst(inverse);
        }
        return new Plan("applied",plan.writes,undo.size()==plan.writes.size()?undo:List.of(),tasks,plan.targets);
    }

    void decide(Chat.Turn turn,String action) {
        var p=turn.workspacePlan;
        if (p==null) throw ApiError.missing();
        if ("pending".equals(p.state) && "confirm".equals(action)) save(turn,execute(p));
        else if ("pending".equals(p.state) && "reject".equals(action)) save(turn,new Plan("rejected",p.writes,List.of(),List.of(),p.targets));
        else if ("applied".equals(p.state) && !p.undo.isEmpty() && "undo".equals(action)) {
            execute(new Plan("undo",p.undo,List.of(),List.of(),p.targets));
            save(turn,new Plan("undone",p.writes,List.of(),List.of(),p.targets));
        } else throw new ApiError.Failure(409,"PLAN_CHANGED","操作状态已变化，请刷新",Map.of());
    }

    static String message(Plan p) {
        String prefix=switch(p.state) {
            case "pending" -> "待你确认，尚未执行";
            case "applied" -> "已执行";
            case "undone" -> "已撤销";
            default -> "已取消";
        };
        return prefix+" · "+String.join("、",p.summary().labels());
    }

    private void save(Chat.Turn turn,Plan p) {
        turn.workspacePlan=p;
        var audit=p.writes.stream().map(w -> Map.of("tool",w.name(),"target",Objects.toString(w.id(),""))).toList();
        db.sql("insert into workspace_write_event(turn_id,state,operations) values(?,?,?::jsonb)")
            .params(turn.id,p.state,json.writeValueAsString(audit)).update();
    }
}
