package dev.jobfit.shared.agent;

import java.net.http.HttpClient;
import java.time.Duration;
import org.springframework.core.env.Environment;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

/** 为内部 Agent 请求创建共享连接配置的 HTTP 客户端。 */
@Component
public class AgentClients {
    private final String baseUrl;
    private final HttpClient http = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1)
        .connectTimeout(Duration.ofSeconds(4)).build();

    public AgentClients(Environment env) {
        baseUrl = env.getProperty("AGENT_URL","http://127.0.0.1:" + env.getProperty("AGENT_PORT","8000"))
            + "/internal/v1/agent";
    }

    public RestClient withTimeout(Duration timeout) {
        var factory = new JdkClientHttpRequestFactory(http);
        factory.setReadTimeout(timeout);
        return RestClient.builder().baseUrl(baseUrl).requestFactory(factory).build();
    }
}
