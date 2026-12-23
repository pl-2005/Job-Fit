package dev.jobfit.shared.agent;

import dev.jobfit.shared.api.*;
import java.util.*;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.core.type.TypeReference;

/** The server owns the tool catalogue, execution tier and inverse commands. */
public record WorkspaceWrite(String name, UUID id, Map<String,Object> values) {
    public record Spec(String module,String label,String target,String fields,boolean reversible) {}
    private static final Map<String,Spec> tools=new LinkedHashMap<>();
    private static void tool(String module,String name,String label,String target,String fields,boolean reversible) {
        tools.put(name,new Spec(module,label,target,fields,reversible));
    }
    static {
        tool("profile","create_item","新增资料","","kind data",true);
        tool("profile","update_item","修改资料","item_id","expectedRevisionId data",true);
        tool("profile","archive_item","归档资料","item_id","expectedRevisionId",false);
        tool("profile","update_settings","修改头像或展示偏好","","expectedVersion avatarPhotoId displayDefaults",true);
        tool("profile","add_photo","添加已上传照片","","fileId label",false);
        tool("profile","rename_photo","修改照片标签","id","expectedLabel label",true);
        tool("profile","archive_photo","归档照片","id","expectedLabel",false);
        tool("jobs","create_company","新建公司","","name website notes",true);
        tool("jobs","update_company","修改公司","id","expectedVersion name website notes",true);
        tool("jobs","delete_company","删除公司","id","expectedVersion",false);
        tool("jobs","create_job","新建职位","","companyId title location url notes jd",true);
        tool("jobs","update_job","修改职位或 JD","id","expectedVersion companyId title location url notes jd status",true);
        tool("jobs","delete_job","删除职位","id","expectedVersion",false);
        tool("resumes","create_resume","新建简历","","title jobId languages photoId itemIds displayOptions",true);
        tool("resumes","update_resume","修改简历配置","id","expectedVersion title photoId itemIds displayOptions",true);
        tool("resumes","delete_resume","删除简历","id","expectedVersion",false);
        tool("resumes","edit_draft","修改简历正文","language_id","expectedRevisionId body",true);
        tool("resumes","finalize_word","确认 Word 定稿","language_id","expectedRevisionId templateId",false);
        tool("resumes","create_pdf","创建 PDF 草稿","","wordFinalId templateId",false);
        tool("resumes","edit_pdf","调整 PDF","pdf_draft_id","expectedRevisionId header layout body templateId",true);
        tool("resumes","finalize_pdf","确认 PDF 定稿","pdf_draft_id","expectedRevisionId previewId",false);
        tool("interviews","create_application","登记投递","job_id","appliedOn channel notes files",false);
        tool("interviews","update_application","修改投递","application_id","expectedVersion appliedOn channel notes files",true);
        tool("interviews","delete_application","删除投递","application_id","expectedVersion",false);
        tool("interviews","create_round","新增面试","job_id","position interviewedOn mode types result feedback preparation",true);
        tool("interviews","update_round","修改面试","round_id","expectedVersion position interviewedOn mode types result feedback preparation",true);
        tool("interviews","delete_round","删除面试","round_id","expectedVersion",false);
        tool("interviews","add_material","添加面试素材","round_id","kind title fileId text",false);
        tool("interviews","edit_material","修改文字素材","material_id","expectedVersion text",true);
        tool("interviews","remove_material","移除面试素材","material_id","expectedVersion",false);
        tool("interviews","create_question","新增题卡","round_id","topic question followUps answerSummary evaluation suggestedAnswer",true);
        tool("interviews","update_question","修改题卡","question_id","expectedVersion topic question followUps answerSummary evaluation suggestedAnswer",true);
        tool("interviews","delete_question","删除题卡","question_id","expectedVersion",false);
        tool("interviews","merge_questions","合并题卡","round_id","sources merged sourceMappings",false);
        tool("imports","create_import","新建导入","","fileIds pastedText",false);
        tool("imports","change_sources","修改导入来源","batch_id","expectedVersion addFileIds addPastedText removeSourceIds",false);
        tool("imports","edit_unit","校正导入文本","batch_id","unitId expectedVersion action text",false);
        tool("imports","edit_candidate","核对导入候选","batch_id","candidateId expectedVersion decision corrected expectedConflictRevisionId fieldPaths",false);
        tool("imports","apply_import","应用导入","batch_id","expectedVersion choices",false);
        tool("imports","local_import","本地解析","batch_id","expectedVersion unitIds",false);
        tool("imports","discard_import","丢弃导入","batch_id","expectedVersion",false);
        tool("tasks","create_task","创建业务任务","","purpose batchId unitIds resumeId jdRevisionId expectedJdRevisionId analysisId languages roundId materialIds",false);
        tool("tasks","task_action","操作任务单元","id","unitId expectedVersion action answers",false);
    }

    public static Map<String,Spec> catalog(String module) {
        var result=new LinkedHashMap<String,Spec>();
        tools.forEach((name,spec) -> { if (spec.module.equals(module)) result.put(name,spec); });
        if (result.isEmpty()) throw ApiError.invalid("未知业务模块");
        return result;
    }

    public Spec check() {
        var spec=tools.get(name);
        if (spec==null || values==null || values.isEmpty() || spec.target.isEmpty()!=(id==null) ||
            !Arrays.asList(spec.fields.split(" ")).containsAll(values.keySet()))
            throw ApiError.invalid("写入工具、目标或字段无效");
        for (var field:spec.fields.split(" "))
            if (Set.of("expectedVersion","expectedRevisionId","expectedLabel").contains(field) && values.get(field)==null)
                throw ApiError.invalid("缺少目标版本");
        return spec;
    }

    public Changes changes() { return new Changes(values); }

    public static WorkspaceWrite delete(String name, UUID id,int version) {
        return new WorkspaceWrite(name,id,Map.of("expectedVersion",version));
    }

    public WorkspaceWrite restore(ObjectMapper json,Object previous,int version) {
        var data=json.convertValue(previous,new TypeReference<Map<String,Object>>(){});
        var undo=new LinkedHashMap<String,Object>();
        values.keySet().forEach(k -> undo.put(k,data.get(k)));
        undo.put("expectedVersion",version);
        return new WorkspaceWrite(name,id,undo);
    }

    public interface Handler {
        String module();
        WorkspaceWrite apply(UUID key, WorkspaceWrite change,List<UUID> tasks);
    }
}
