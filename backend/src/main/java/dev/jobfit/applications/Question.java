package dev.jobfit.applications;

import dev.jobfit.shared.api.*;
import jakarta.persistence.*;
import java.util.*;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

@Entity(name="InterviewQuestion")
@Table(name="interview_question")
class Question {
    @Id UUID id=UUID.randomUUID();
    UUID roundId,attemptId;
    Integer resultPos;
    int version;
    String topic,question,answerSummary,evaluation,suggestedAnswer;
    @JdbcTypeCode(SqlTypes.JSON) List<String> followUps=List.of();

    @Embeddable
    record Source(UUID textRevisionId,int startOffset,int endOffset,Integer followUpIndex) {
        Source mapped(Integer target) { return new Source(textRevisionId,startOffset,endOffset,target); }
    }
    @ElementCollection
    @CollectionTable(name="question_source",joinColumns=@JoinColumn(name="question_id"))
    List<Source> sources=new ArrayList<>();

    record View(UUID id,UUID roundId,int version,String topic,String question,List<String> followUps,
                String answerSummary,String evaluation,String suggestedAnswer,List<?> sources) {}
    record Citation(UUID textRevisionId,Map<String,Integer> locator,Integer followUpIndex) {}
    View view() {
        return new View(id,roundId,version,topic,question,followUps,answerSummary,evaluation,suggestedAnswer,
            sources.stream().map(s -> new Citation(s.textRevisionId,Map.of("startOffset",s.startOffset,
                "endOffset",s.endOffset),s.followUpIndex)).toList());
    }

    void apply(Changes c) {
        c.allow("expectedVersion","topic","question","followUps","answerSummary","evaluation","suggestedAnswer");
        topic=c.text("topic",topic,160);
        question=c.text("question",question,10000);
        if (question==null) throw ApiError.invalid("请填写问题");
        answerSummary=c.text("answerSummary",answerSummary,20000);
        evaluation=c.text("evaluation",evaluation,20000);
        suggestedAnswer=c.text("suggestedAnswer",suggestedAnswer,20000);
        if (c.fields().containsKey("followUps")) {
            var next=Records.lines(c.fields().get("followUps"));
            var mapped=new LinkedHashSet<Source>();
            for (var s:sources) {
                if (s.followUpIndex==null) mapped.add(s);
                else {
                    int i=next.indexOf(followUps.get(s.followUpIndex));
                    if (i<0 && next.size()==followUps.size() && !followUps.contains(next.get(s.followUpIndex)))
                        i=s.followUpIndex;
                    if (i>=0) mapped.add(s.mapped(i));
                }
            }
            sources.clear();
            sources.addAll(mapped);
            followUps=next;
        }
        version++;
    }
}
