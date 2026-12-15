package dev.jobfit.tasks;

import dev.jobfit.shared.api.ApiError;
import dev.jobfit.shared.agent.AgentClients;
import java.io.IOException;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

/** 通过 SSE 通知客户端任务版本变化，客户端随后读取最新快照。 */
@RestController
class TaskEvents {
    private final JdbcClient db;
    record Event(UUID taskId,String seq,Instant at,String type,UUID unitId,UUID attemptId,Map<String,String> data) {}

    record Item(String title, String text) {}
    record Preview(UUID taskId, UUID unitId, UUID attemptId, long version, List<Item> items) {}
    private final RestClient agent;

    TaskEvents(JdbcClient db, AgentClients clients) {
        this.db = db;
        this.agent = clients.withTimeout(Duration.ofSeconds(1));
    }

    @GetMapping(value="/api/v1/tasks/{id}/events",produces="text/event-stream")
    SseEmitter subscribe(@PathVariable UUID id,@RequestParam(defaultValue="0") long after,
                         @RequestHeader(value="Last-Event-ID",required=false) Long last) {
        long start = last == null ? after : last;
        var current = db.sql("select seq,state from task_events where task_id=? order by seq desc limit 1")
            .param(id).query((rs,n) -> Map.entry(rs.getLong(1),rs.getString(2))).optional().orElseThrow(ApiError::missing);
        if (start < 0 || start > current.getKey()) throw ApiError.invalid("事件游标无效");
        var emitter = new SseEmitter(320000L);
        if (start == current.getKey() && !Set.of("queued","running").contains(current.getValue())) emitter.complete();
        else Thread.startVirtualThread(() -> stream(id,start,emitter));
        return emitter;
    }

    // Preview versions have their own cursor. Only durable state changes advance Last-Event-ID.
    private long previews(UUID id, long after, SseEmitter emitter) throws IOException {
        Preview[] updates;
        try {
            updates = agent.get().uri("/live/{id}?after={after}",id,after).retrieve().body(Preview[].class);
        } catch (RestClientException unavailable) {
            return after;
        }
        if (updates == null || updates.length == 0) return after;
        var running = db.sql("""
            select id,attempt_id from resume_unit where task_id=? and state='running'
            union all select id,attempt_id from application_unit where task_id=? and state='running'
            union all select id,id from import_task where id=? and state='running'
            """).params(id,id,id).query((rs,n) -> Map.entry(rs.getObject(1,UUID.class),rs.getObject(2,UUID.class))).list();
        for (var update : updates) {
            if (id.equals(update.taskId) && running.contains(Map.entry(update.unitId,update.attemptId))) {
                emitter.send(SseEmitter.event().name("preview").data(update));
                after = Math.max(after,update.version);
            }
        }
        return after;
    }

    private boolean supportsPreview(UUID id) {
        return db.sql("""
            select exists(
                select 1 from resume_task where id=? and purpose not in ('word_render','pdf_render','chat_compress')
                union all select 1 from application_task where id=? and purpose<>'application_archive'
                union all select 1 from import_task where id=? and purpose<>'import_parse'
            )
            """).params(id,id,id).query(Boolean.class).single();
    }

    private void stream(UUID id,long cursor,SseEmitter emitter) {
        try {
            boolean live = supportsPreview(id);
            long previewCursor = 0;
            long deadline = System.nanoTime() + Duration.ofMinutes(5).toNanos();
            for (int tick=0; System.nanoTime()<deadline; tick++) {
                var events = db.sql("select seq,at,state from task_events where task_id=? and seq>? order by seq")
                    .params(id,cursor).query((rs,n) -> new Event(id,rs.getString(1),rs.getTimestamp(2).toInstant(),
                        "state",id,id,Map.of("state",rs.getString(3)))).list();
                for (var event : events) {
                    emitter.send(SseEmitter.event().name("state").id(event.seq).data(event));
                    cursor = Long.parseLong(event.seq);
                    // A retry can follow an older terminal event in the same replay batch.
                    if (event == events.getLast() &&
                        !Set.of("queued","running","awaiting_confirmation").contains(event.data.get("state"))) {
                        emitter.complete();
                        return;
                    }
                }
                if (tick%30==0) emitter.send(SseEmitter.event().comment("keep-alive"));
                if (!live) {
                    Thread.sleep(500);
                    continue;
                }
                for (int i=0; i<3; i++) {
                    previewCursor = previews(id,previewCursor,emitter);
                    Thread.sleep(160);
                }
            }
            emitter.complete();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            emitter.complete();
        } catch (IOException | RuntimeException e) {
            emitter.completeWithError(e);
        }
    }
}
