package dev.jobfit.resumes;

import static dev.jobfit.resumes.ResumeResults.*;
import jakarta.persistence.*;
import java.time.Instant;
import java.util.*;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

final class Chat {
    @Entity(name="ChatSession") @Table(name="chat_session")
    static class Session {
        @Id UUID id = UUID.randomUUID();
        UUID languageId;
        UUID pdfDraftId;
        static final UUID GLOBAL = new UUID(0,0);
        boolean global() { return languageId==null; }
        UUID target() { return global()?GLOBAL:pdfDraftId==null?languageId:pdfDraftId; }
        String title = "新对话";
        Instant updatedAt = Instant.now();
        long lastSeq,readSeq,replySeq,throughSeq;
        UUID latestTaskId;
        String summary;
    }

    record Latest(UUID id,UUID taskId,String state) {}
    record SessionView(UUID id,String targetKind,UUID targetId,String title,Instant updatedAt,
                       Latest latestTurn,String lastReadSeq,boolean hasUnreadReply) {}

    @Entity(name="ChatMessage") @Table(name="chat_message")
    static class Message {
        @Id UUID id = UUID.randomUUID();
        UUID sessionId,turnId;
        long seq;
        String role,content;
        Line view() { return new Line(id,turnId,""+seq,role,content); }
    }
    record Line(UUID id,UUID turnId,String seq,String role,String text) {}
    record Patch(UUID sectionId,Section before,Section after,Integer beforePosition,Integer afterPosition) {}
    record LayoutChange(Map<String,Integer> before,Map<String,Integer> after,
                        Documents.Header headerBefore,Documents.Header headerAfter,
                        UUID templateBefore,UUID templateAfter) {
        LayoutChange reverse() {
            return new LayoutChange(after,before,headerAfter,headerBefore,templateAfter,templateBefore);
        }
    }
    record Suggestion(UUID id,List<Patch> patches,String state,UUID baseRevisionId,LayoutChange layoutChange) {}
    record Context(int maxInputTokens,int estimatedTokens,List<UUID> includedMessageIds,
                   boolean compressionPending,String recallStatus) {}
    record View(UUID id,UUID sessionId,UUID baseRevisionId,UUID taskId,String intent,List<Suggestion> suggestions,
                String state,String requestText,Context context,List<Gap> gaps,WorkspacePlans.Summary workspace) {}

    @Entity(name="ChatTurn") @Table(name="chat_turn")
    static class Turn {
        @Id UUID id = UUID.randomUUID();
        UUID sessionId,taskId,baseRevisionId,suggestionId,acceptedId;
        long position;
        String intent,requestText,decision;
        Instant decidedAt;
        @JdbcTypeCode(SqlTypes.JSON) Context contextMeta;
        @JdbcTypeCode(SqlTypes.JSON) WorkspacePlans.Plan workspacePlan;
        @JdbcTypeCode(SqlTypes.JSON) LayoutChange layoutChange;
        @JdbcTypeCode(SqlTypes.JSON) List<Patch> patches = List.of();
        @JdbcTypeCode(SqlTypes.JSON) List<Reference> refs = List.of();
        @JdbcTypeCode(SqlTypes.JSON) List<Gap> gaps = List.of();

        View view(String state,UUID current) {
            boolean stale = "pending".equals(decision) && !baseRevisionId.equals(current);
            var suggestions = suggestionId==null ? List.<Suggestion>of() :
                List.of(new Suggestion(suggestionId,patches,stale?"stale":decision,baseRevisionId,layoutChange));
            return new View(id,sessionId,baseRevisionId,taskId,intent,suggestions,state,requestText,contextMeta,gaps,
                workspacePlan==null?null:workspacePlan.summary());
        }
    }
}
