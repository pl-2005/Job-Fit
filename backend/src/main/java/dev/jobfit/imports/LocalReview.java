package dev.jobfit.imports;

import java.util.*;
import dev.jobfit.shared.api.ApiError;

// Explicit offline path for labeled notes. Never send text or infer missing facts.
final class LocalReview {
    static List<Candidates.Proposal> from(UUID unit,String text) {
        List<Candidates.Proposal> result = new ArrayList<>();
        for (String line : text.lines().toList()) {
            if (line.isBlank()) continue;
            if (line.length()>10000 || result.size()>=500) throw ApiError.invalid("请拆分较长的原文后核对");
            String[] pair = line.strip().split("[:：\\t]",2);
            String label = pair.length==2 ? pair[0].strip() : "";
            String value = pair.length==2 ? pair[1].strip() : pair[0].strip();
            if (value.isBlank()) continue;
            String kind = switch(label) {
                case "姓名","中文姓名" -> "identity";
                case "技能","技术栈" -> "skill";
                case "教育","教育经历" -> "education";
                case "工作","实习","工作经历" -> "work";
                case "项目","项目经历" -> "project";
                case "作品" -> "portfolio";
                default -> "summary";
            };
            if (kind.equals("skill")) {
                for (String skill : value.split("[、,，;；]")) if (!skill.isBlank())
                    result.add(new Candidates.Proposal(kind,Map.of("label",skill.strip()),List.of(unit)));
            } else {
                Map<String,Object> data = switch(kind) {
                    case "identity" -> Map.of("nameZh",value);
                    case "summary" -> Map.of("text",Set.of("简介","个人简介").contains(label) ? value : line.strip());
                    default -> Map.of("title",value);
                };
                result.add(new Candidates.Proposal(kind,data,List.of(unit)));
            }
        }
        return result;
    }
}
