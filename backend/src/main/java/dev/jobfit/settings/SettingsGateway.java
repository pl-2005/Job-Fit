package dev.jobfit.settings;

import dev.jobfit.shared.agent.AgentClients;
import dev.jobfit.shared.api.ApiError;
import java.time.Duration;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;
import tools.jackson.databind.JsonNode;

/** 将模型设置请求转发给 Agent，并转换上游错误响应。 */
@Component
class SettingsGateway {
    private final RestClient client;

    SettingsGateway(AgentClients clients) {
        client = clients.withTimeout(Duration.ofSeconds(105));
    }

    // The Agent owns idempotency and storage. Never write a key-bearing request to the business database.
    JsonNode exchange(HttpMethod method, String path, UUID key, JsonNode input) {
        var request = client.method(method).uri("/settings" + path);
        if (key != null) request.header("Idempotency-Key",key.toString());
        if (input != null) request.contentType(MediaType.APPLICATION_JSON).body(input);
        try {
            return request.retrieve().body(JsonNode.class);
        } catch (RestClientResponseException e) {
            if (e.getStatusCode().is4xxClientError() || e.getStatusCode().value()==503) {
                var error = e.getResponseBodyAs(JsonNode.class);
                if (error != null && error.has("code") && error.has("message"))
                    throw new ApiError.Failure(e.getStatusCode().value(),error.get("code").asString(),
                        error.get("message").asString(),Map.of());
            }
            throw unavailable();
        } catch (RestClientException e) {
            throw unavailable();
        }
    }

    private ApiError.Failure unavailable() {
        return new ApiError.Failure(503,"AGENT_UNAVAILABLE","无法访问模型配置，请检查 Agent 和数据库连接",Map.of());
    }
}
