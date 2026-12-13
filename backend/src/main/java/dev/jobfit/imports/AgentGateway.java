package dev.jobfit.imports;

import dev.jobfit.shared.api.ApiError;
import dev.jobfit.shared.agent.AgentClients;
import java.time.Duration;
import java.util.*;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.JsonNode;

/** 封装导入服务到 Agent 的路由查询、任务调度和结果清理调用。 */
@Component
class AgentGateway {
    private final RestClient client;

    AgentGateway(AgentClients clients) {
        client = clients.withTimeout(Duration.ofSeconds(12));
    }

    Map<String,Object> route(String purpose) {
        try {
            var body = client.get().uri("/routes/{purpose}",purpose).retrieve().body(JsonNode.class);
            var route = new LinkedHashMap<String,Object>();
            for (String field : List.of("providerId","providerName","endpoint","protocol","modelId","modelName","upstreamModelId"))
                route.put(field,body.get(field).asString());
            route.put("configRevision",body.get("configRevision").asInt());
            return route;
        } catch (Exception e) {
            throw new ApiError.Failure(503,"MODEL_UNAVAILABLE","请检查 Agent 服务并在「模型服务」中启用对应模型，或使用本地核对与补录",Map.of());
        }
    }

    JsonNode submit(Map<String,Object> input) {
        return client.post().uri("/executions").body(input).retrieve().body(JsonNode.class);
    }

    JsonNode poll(UUID id) {
        return client.get().uri("/executions/{id}",id).retrieve().body(JsonNode.class);
    }

    void cleanup(UUID id) {
        client.delete().uri("/executions/{id}/payload",id).retrieve().toBodilessEntity();
    }
}
