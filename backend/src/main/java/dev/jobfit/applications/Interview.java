package dev.jobfit.applications;

import dev.jobfit.files.FileService;
import dev.jobfit.shared.api.*;
import jakarta.persistence.*;
import java.time.LocalDate;
import java.util.*;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

final class Interview {
    record Type(String code,String label) {}
    record Preparation(List<String> strengths,List<String> practice,List<String> nextSteps) {}
    record RoundView(UUID id,UUID jobId,int version,int position,LocalDate interviewedOn,List<Type> types,
                     String mode,String result,String feedback,Preparation preparation,long materialCount,long questionCount) {}
    @Entity(name="InterviewRound")
    @Table(name="interview_round")
    static class Round {
        @Id UUID id=UUID.randomUUID();
        UUID jobId;
        int version;
        Integer position;
        LocalDate interviewedOn;
        @JdbcTypeCode(SqlTypes.JSON) List<Type> types;
        String mode,feedback;
        String result="pending";
        @JdbcTypeCode(SqlTypes.JSON) Preparation preparation=new Preparation(List.of(),List.of(),List.of());

        void apply(Changes c) {
            interviewedOn=Records.date(c,"interviewedOn",interviewedOn);
            if (types==null || c.fields().containsKey("types")) {
                types=Records.objects(c.fields().get("types"),1,10).stream().map(item -> {
                    item.allow("code","label");
                    String code=item.required("code",null);
                    String label=item.text("label",null,80);
                    if (!Set.of("hr","technical","ai","business","comprehensive","custom").contains(code) ||
                        code.equals("custom") && label==null) throw ApiError.invalid("面试类型无效");
                    return new Type(code,code.equals("custom")?label:null);
                }).distinct().toList();
            }
            mode=c.required("mode",mode);
            result=c.required("result",result);
            if (!Set.of("online","offline","asynchronous").contains(mode) ||
                !Set.of("pending","passed","failed").contains(result)) throw ApiError.invalid("面试形式或结果无效");
            feedback=c.text("feedback",feedback,50000);
            if (c.fields().containsKey("preparation")) {
                if (!(c.fields().get("preparation") instanceof Map<?,?> p)) throw ApiError.invalid("请检查准备事项");
                preparation=new Preparation(Records.lines(p.get("strengths")),Records.lines(p.get("practice")),
                    Records.lines(p.get("nextSteps")));
            }
            version++;
        }
    }

    record Analysis(UUID taskId,UUID unitId,String state,int resultCount,ApiError error) {}
    record MaterialView(UUID id,UUID roundId,int version,String kind,String title,FileService.Info file,
                        UUID textRevisionId,Analysis analysis) {}
    @Entity(name="InterviewMaterial")
    @Table(name="interview_material")
    static class Material {
        @Id UUID id=UUID.randomUUID();
        UUID roundId,assetId,textRevisionId,unitId;
        int version=1;
        String kind,title;
        boolean removed;
        String purpose() {
            if (kind.equals("image")) throw ApiError.invalid("图片仅作为附件保留");
            return kind.equals("text")?"interview_text":"interview_media";
        }
    }

    @Entity(name="InterviewText")
    @Table(name="interview_text")
    static class Revision {
        @Id UUID id=UUID.randomUUID();
        UUID materialId;
        String body;
    }
    record Text(UUID id,UUID materialId,String text) {}
}
