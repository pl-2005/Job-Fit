package dev.jobfit.resumes;

import dev.jobfit.profile.ResumeMaterials.Fact;
import dev.jobfit.resumes.ResumeScope.Material;
import java.util.*;

/** 轮次授权清单。后续切换会话、采纳建议或重试均不重新拼接输入。 */
record ChatInput(UUID sessionId,UUID turnId,UUID baseRevisionId,UUID pdfDraftId,UUID instructionId,List<UUID> sectionIds,
                 List<Fact> facts,List<Material> materials,Chat.Context context,long fromSeq,long toSeq) {
    ResumeScope.Snapshot snapshot() { return new ResumeScope.Snapshot(facts,materials,List.of()); }

    Map<String,Object> params() {
        if (toSeq>0) return Map.of("sessionId",sessionId,"fromSeq",""+fromSeq,"toSeq",""+toSeq,
            "inputBudget",context.maxInputTokens(),"reservedOutputTokens",1024,"messageRefIds",context.includedMessageIds());
        if (baseRevisionId==null) return Map.of("sessionId",sessionId,"turnId",turnId,
            "instructionRefId",instructionId,"messageRefIds",context.includedMessageIds(),"inputBudget",context.maxInputTokens());
        var params=new HashMap<String,Object>(Map.of("sessionId",sessionId,"turnId",turnId,"baseRevisionId",baseRevisionId,
            "messageRefIds",context.includedMessageIds(),"factRefIds",facts.stream().map(Fact::id).toList(),
            "instructionRefId",instructionId,"draftRefId",baseRevisionId,
            "budget",Map.of("maxInputTokens",context.maxInputTokens(),"estimatedInputTokens",context.estimatedTokens(),
                "reservedOutputTokens",1024,"includedRefIds",materials.stream().map(Material::id).toList())));
        if (pdfDraftId!=null) params.put("pdfDraftId",pdfDraftId);
        return params;
    }
}
