package dev.jobfit.shared.agent;

import dev.jobfit.shared.api.ApiError;
import java.time.Duration;
import java.util.*;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.JsonNode;

/** 供导入与简历任务共享的执行网关。 */
@Component
public class AgentGateway {
    private final RestClient client;

    AgentGateway(AgentClients clients) {
        client = clients.withTimeout(Duration.ofSeconds(12));
    }

    public Map<String,Object> route(String purpose) {
        try {
            var body = client.get().uri("/routes/{purpose}",purpose).retrieve().body(JsonNode.class);
            var route = new LinkedHashMap<String,Object>();
            for (String field : List.of("providerId","providerName","endpoint","protocol","modelId","modelName","upstreamModelId"))
                route.put(field,body.get(field).asString());
            route.put("configRevision",body.get("configRevision").asInt());
            if (body.hasNonNull("maxInputTokens")) route.put("maxInputTokens",body.get("maxInputTokens").asInt());
            if (body.path("imageVision").asBoolean(false)) route.put("imageVision",true);
            if (body.path("pdfVision").asBoolean(false)) route.put("pdfVision",true);
            return route;
        } catch (Exception e) {
            throw new ApiError.Failure(503,"MODEL_UNAVAILABLE","请检查 Agent 连接和「模型服务」中的用途绑定及能力验证",Map.of());
        }
    }

    public static void checkRevision(Map<String,Object> route, Integer expected) {
        if (expected != null && (route == null || !expected.equals(route.get("configRevision"))))
            throw new ApiError.Failure(409,"MODEL_ROUTE_CHANGED","目标模型配置已更新，请按页面显示的模型重新发送",Map.of());
    }

    public JsonNode submit(Map<String,Object> input) {
        return client.post().uri("/executions").body(input).retrieve().body(JsonNode.class);
    }

    public JsonNode poll(UUID id) {
        return client.get().uri("/executions/{id}",id).retrieve().body(JsonNode.class);
    }

    public void cleanup(UUID id) {
        client.delete().uri("/executions/{id}/payload",id).retrieve().toBodilessEntity();
    }
}
