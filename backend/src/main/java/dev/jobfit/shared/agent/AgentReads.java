package dev.jobfit.shared.agent;

import dev.jobfit.shared.api.ApiError;
import java.io.IOException;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/** Only named, scoped projections can use the policy. A missing grant never implies workspace access. */
@Component
public class AgentReads {
    private final JsonNode agents;

    AgentReads(ObjectMapper json) throws IOException {
        var policy=json.readTree(new ClassPathResource("7.4-agent-read-policy.json").getContentAsByteArray());
        if (!"active".equals(policy.path("status").asString(""))) throw new IllegalStateException("Inactive agent policy");
        agents=policy.path("agents");
    }

    public boolean allows(String purpose,String tool,String scope) {
        var agent=agents.path(purpose);
        return "common".equals(agent.path("deny").asString("")) &&
            (scope.equals(agent.path("default").path(tool).asString("")) ||
             scope.equals(agent.path("onDemand").path(tool).asString("")));
    }

    public void require(String purpose,String tool,String scope) {
        if (!allows(purpose,tool,scope)) throw ApiError.invalid("本次任务没有该读取权限");
    }
}
