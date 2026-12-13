package dev.jobfit.imports;

import dev.jobfit.shared.api.ApiError;
import java.net.http.HttpClient;
import java.time.Duration;
import java.util.*;
import org.springframework.core.env.Environment;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.JsonNode;

@Component
class AgentGateway {
    private final RestClient client;
    private final Environment env;

    AgentGateway(Environment env) {
        this.env = env;
        var factory = new JdkClientHttpRequestFactory(HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1)
            .connectTimeout(Duration.ofSeconds(4)).build());
        factory.setReadTimeout(Duration.ofSeconds(12));
        client = RestClient.builder().baseUrl(env.getProperty("AGENT_URL",
            "http://127.0.0.1:"+env.getProperty("AGENT_PORT","8000"))+"/internal/v1/agent")
            .requestFactory(factory).defaultHeader("Authorization","Bearer "+env.getProperty("AGENT_TOKEN","")).build();
    }

    Map<String,Object> route(String purpose) {
        String token = env.getProperty("AGENT_TOKEN",""), reverse = env.getProperty("BUSINESS_TOKEN","");
        try {
            if (token.isBlank() || reverse.isBlank() || token.equals(reverse)) throw new IllegalStateException();
            var body = client.get().uri("/routes/{purpose}",purpose).retrieve().body(JsonNode.class);
            var route = new LinkedHashMap<String,Object>();
            for (String field : List.of("providerId","providerName","endpoint","protocol","modelId","modelName","upstreamModelId"))
                route.put(field,body.get(field).asString());
            route.put("configRevision",body.get("configRevision").asInt());
            return route;
        } catch (Exception e) {
            throw new ApiError.Failure(503,"MODEL_UNAVAILABLE","请检查 Agent、服务令牌和对应模型配置，或使用本地核对与补录",Map.of());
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
