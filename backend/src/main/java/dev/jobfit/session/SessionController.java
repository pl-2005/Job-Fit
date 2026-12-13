package dev.jobfit.session;

import dev.jobfit.shared.api.ApiError;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.Map;
import java.util.Set;
import org.springframework.context.annotation.Bean;
import org.springframework.security.authorization.AuthorizationDecision;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.security.web.csrf.HttpSessionCsrfTokenRepository;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.ObjectMapper;

@RestController
public class SessionController {
    @GetMapping("/api/v1/session")
    Map<String, String> session(CsrfToken token) {
        return Map.of("csrfToken", token.getToken());
    }

    private static boolean local(HttpServletRequest request) {
        String origin = request.getHeader("Origin");
        String host = request.getHeader("Host");
        return Set.of("localhost", "127.0.0.1", "[::1]").contains(request.getServerName())
            && (origin == null || origin.equals(request.getScheme() + "://" + host))
            && !"cross-site".equals(request.getHeader("Sec-Fetch-Site"));
    }

    private static void reject(HttpServletResponse response, ObjectMapper mapper, int status) throws IOException {
        response.setStatus(status);
        response.setContentType("application/json");
        mapper.writeValue(response.getOutputStream(), new ApiError(
            status == 401 ? "SESSION_REQUIRED" : "FORBIDDEN", "请从本机重新打开工作台", Map.of()));
    }

    @Bean
    SecurityFilterChain security(HttpSecurity http, ObjectMapper mapper, org.springframework.core.env.Environment env) throws Exception {
        var businessToken = env.getProperty("BUSINESS_TOKEN","");
        var tokens = new HttpSessionCsrfTokenRepository();
        tokens.setHeaderName("X-CSRF-Token");
        return http.csrf(csrf -> csrf.csrfTokenRepository(tokens))
            .requestCache(cache -> cache.disable())
            .exceptionHandling(errors -> errors
                .authenticationEntryPoint((req, res, ex) -> reject(res, mapper, 401))
                .accessDeniedHandler((req, res, ex) -> reject(res, mapper, 403)))
            .authorizeHttpRequests(auth -> auth
                .requestMatchers(org.springframework.http.HttpMethod.GET,"/internal/v1/business/executions/**")
                .access((a,c) -> new AuthorizationDecision(!businessToken.isBlank() &&
                    !businessToken.equals(env.getProperty("AGENT_TOKEN")) &&
                    ("Bearer " + businessToken).equals(c.getRequest().getHeader("Authorization"))))
                .requestMatchers("/", "/index.html", "/assets/**", "/actuator/health").permitAll()
                .requestMatchers("/api/v1/session").access((a, c) -> new AuthorizationDecision(local(c.getRequest())))
                .requestMatchers("/api/v1/profile", "/api/v1/profile/**", "/api/v1/files/**",
                    "/api/v1/imports/**", "/api/v1/import-text-revisions/**", "/api/v1/tasks/**",
                    "/api/v1/confirmations/**").access((a, c) ->
                    new AuthorizationDecision(local(c.getRequest()) && c.getRequest().isRequestedSessionIdValid()))
                .anyRequest().denyAll())
            .build();
    }
}
