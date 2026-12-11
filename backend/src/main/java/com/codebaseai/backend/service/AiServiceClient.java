package com.codebaseai.backend.service;

import java.time.Duration;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

import org.springframework.core.ParameterizedTypeReference;
import org.springframework.core.codec.DecodingException;
import org.springframework.http.HttpStatus;
import org.springframework.http.codec.ServerSentEvent;
import org.springframework.stereotype.Service;
import org.springframework.web.reactive.function.client.ExchangeStrategies;
import org.springframework.web.reactive.function.client.WebClient;
import org.springframework.web.reactive.function.client.WebClientException;
import org.springframework.web.reactive.function.client.WebClientResponseException;
import org.springframework.web.server.ResponseStatusException;

import com.codebaseai.backend.config.AppProperties;
import com.codebaseai.backend.dto.DirectCallersResponse;

import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;

import lombok.extern.slf4j.Slf4j;

@Slf4j
@Service
public class AiServiceClient {

    private final AppProperties properties;

    private final WebClient webClient;

    public AiServiceClient(AppProperties properties) {
        this.properties = properties;
        // Batched embedding responses can exceed Spring's 256 KB codec buffer limit.
        ExchangeStrategies strategies = ExchangeStrategies.builder()
                .codecs(configurer -> configurer
                        .defaultCodecs()
                        .maxInMemorySize(properties.getAiService().getMaxInMemoryBytes()))
                .build();
        this.webClient = WebClient.builder()
                .exchangeStrategies(strategies)
                .build();
    }

    private String baseUrl() {
        return properties.getAiService().getUrl();
    }

    private String internalToken() {
        return properties.getAiService().getInternalToken();
    }

    private <T> T requireResponse(Mono<T> response, Duration timeout, String call) {
        try {
            return response.blockOptional(timeout)
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                            "The AI service call '" + call + "' returned no response body"));
        } catch (WebClientResponseException.TooManyRequests e) {
            throw e;
        } catch (WebClientException | DecodingException | IllegalStateException e) {
            log.error("AI service call '{}' failed", call, e);
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                    "The AI service call '" + call + "' failed or timed out", e);
        }
    }

    private record EmbeddingResponse(List<List<Double>> embeddings) {}

    public List<List<Double>> generateEmbeddings(List<String> texts) {
        Map<String, Object> request = Map.of("texts", texts);

        EmbeddingResponse response = requireResponse(
                webClient.post()
                        .uri(baseUrl() + "/embed")
                        .header("X-Internal-Token", internalToken())
                        .bodyValue(request)
                        .retrieve()
                        .bodyToMono(EmbeddingResponse.class),
                Duration.ofSeconds(properties.getAiService().getTimeoutSeconds()),
                "embed");

        List<List<Double>> embeddings = response.embeddings();
        if (embeddings == null || embeddings.size() != texts.size() || embeddings.stream().anyMatch(Objects::isNull)) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "The AI service returned invalid embeddings");
        }
        return embeddings;
    }

    public DirectCallersResponse directCallers(UUID projectId, UUID fileId, UUID declarationId) {
        return requireResponse(webClient.get()
                        .uri(baseUrl() + "/projects/{projectId}/files/{fileId}/symbols/{declarationId}/callers",
                                projectId, fileId, declarationId)
                        .header("X-Internal-Token", internalToken())
                        .retrieve()
                        .bodyToMono(DirectCallersResponse.class),
                Duration.ofSeconds(properties.getAiService().getTimeoutSeconds()), "direct callers");
    }
    
    public Map<String, Object> chat(
            String question, List<Map<String, Object>> context, List<Map<String, String>> history,
            String instructions) {
        Map<String, Object> request = new HashMap<>();
        request.put("question", question);
        request.put("context", context);
        request.put("history", history);
        if (instructions != null && !instructions.trim().isEmpty()) {
            request.put("instructions", instructions.trim());
        }

        return requireResponse(
                webClient.post()
                        .uri(baseUrl() + "/chat")
                    .header("X-Internal-Token", internalToken())
                    .bodyValue(request)
                    .retrieve()
                    .bodyToMono(Map.class),
                Duration.ofSeconds(properties.getAiService().getTimeoutSeconds()),
                "chat");
    }

    /**
     * Stream a RAG answer from the AI service as Server-Sent Events.
     * Events carry JSON payloads with the event names "token", "done" or
     * "error" (emitted by the Python service).
     */
    public Flux<ServerSentEvent<String>> chatStream(
            String question, List<Map<String, Object>> context, List<Map<String, String>> history,
            String instructions) {
        Map<String, Object> request = new HashMap<>();
        request.put("question", question);
        request.put("context", context);
        request.put("history", history);
        if (instructions != null && !instructions.trim().isEmpty()) {
            request.put("instructions", instructions.trim());
        }

        return webClient.post()
                .uri(baseUrl() + "/chat/stream")
            .header("X-Internal-Token", internalToken())
                .bodyValue(request)
                .retrieve()
                .bodyToFlux(new ParameterizedTypeReference<ServerSentEvent<String>>() {});
    }

    /**
     * Relay one of the AI service's agent {@code /stream} endpoints as an SSE
     * flux of {@code step}/{@code status} events followed by a terminal
     * {@code done}/{@code error}.
     *
     * @param path the AI-service path, e.g. {@code /agent/investigate/stream}
     */
    public Flux<ServerSentEvent<String>> streamAgent(String path, Map<String, Object> request) {
        return webClient.post()
                .uri(baseUrl() + path)
                .header("X-Internal-Token", internalToken())
                .bodyValue(request)
                .retrieve()
                .bodyToFlux(new ParameterizedTypeReference<ServerSentEvent<String>>() {});
    }

    /**
     * Run a bounded agent investigation for a project. The agent can take
     * multiple LLM round-trips, so this uses a generous timeout.
     */
    public Map<String, Object> investigate(String question, String projectId, String instructions) {
        Map<String, Object> request = new HashMap<>();
        request.put("question", question);
        request.put("project_id", projectId);
        if (instructions != null && !instructions.trim().isEmpty()) {
            request.put("instructions", instructions.trim());
        }
        return callAgent("/agent/investigate", request);
    }

    /** Explain a file (or symbol) with the fixed pipeline (one model call). */
    public Map<String, Object> explainCode(String filePath, String projectId, String symbol) {
        Map<String, Object> request = new HashMap<>();
        request.put("file_path", filePath);
        request.put("project_id", projectId);
        if (symbol != null && !symbol.isBlank()) {
            request.put("symbol", symbol);
        }
        return callAgent("/agent/explain-code", request);
    }

    /** Investigate a reported issue and find the root cause and fix. */
    public Map<String, Object> debug(String issueDescription, String projectId, String stackTrace, String filePath) {
        Map<String, Object> request = new HashMap<>();
        request.put("issue_description", issueDescription);
        request.put("project_id", projectId);
        if (stackTrace != null && !stackTrace.isBlank()) {
            request.put("stack_trace", stackTrace);
        }
        if (filePath != null && !filePath.isBlank()) {
            request.put("file_path", filePath);
        }
        return callAgent("/agent/debug", request);
    }

    private Map<String, Object> callAgent(String path, Map<String, Object> request) {
        return requireResponse(
                webClient.post()
                        .uri(baseUrl() + path)
                    .header("X-Internal-Token", internalToken())
                        .bodyValue(request)
                        .retrieve()
                        .bodyToMono(Map.class),
                Duration.ofSeconds(properties.getAiService().getAgentTimeoutSeconds()),
                path);
    }
}
