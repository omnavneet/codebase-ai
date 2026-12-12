package com.codebaseai.backend.service;

import static org.assertj.core.api.Assertions.*;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.reactive.function.client.ClientResponse;
import org.springframework.web.reactive.function.client.WebClient;
import org.springframework.web.server.ResponseStatusException;

import com.fasterxml.jackson.databind.ObjectMapper;

import reactor.core.publisher.Mono;

class GitHubPublisherTest {
    private final String sha = "a".repeat(40);
    private final String token = "github_pat_" + "x".repeat(30);
    private final GitHubPublisher.Source source = new GitHubPublisher.Source("org/repo", sha, "src/a.js", "hello\n");
    private final List<String> paths = new ArrayList<>();

    private GitHubPublisher publisher(String head, boolean failPull) {
        var mapper = new ObjectMapper();
        return new GitHubPublisher(WebClient.builder().exchangeFunction(request -> {
            assertThat(request.url().getHost()).isEqualTo("api.github.com");
            assertThat(request.headers().getFirst("Authorization")).isEqualTo("Bearer " + token);
            String path = request.url().getPath().substring("/repos/org/repo".length());
            paths.add(path);
            Object body = switch (path) {
                case "" -> Map.of("default_branch", "main", "full_name", "org/repo", "private", false,
                        "permissions", Map.of("push", true));
                case "/git/ref/heads/main" -> Map.of("object", Map.of("sha", head));
                case "/git/commits/" + "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" -> Map.of("tree", Map.of("sha", sha));
                case "/git/trees/" + "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" -> Map.of("tree", List.of(
                        Map.of("path", "src/a.js", "sha", "ce013625030ba8dba906f756967f9e9ca394464a", "mode", "100644")));
                case "/pulls" -> Map.of("number", 17);
                default -> Map.of("sha", sha);
            };
            if (failPull && path.equals("/pulls")) return Mono.error(new RuntimeException(token));
            return Mono.just(ClientResponse.create(HttpStatus.OK).header("Content-Type", "application/json")
                    .body(mapper.valueToTree(body).toString()).build());
        }));
    }

    @Test void publishesOnlyAfterCheckingSource() {
        var result = publisher(sha, false).publish(source, "org/repo", sha, "Edit", "changed", token);
        assertThat(result.number()).isEqualTo(17);
        assertThat(paths).endsWith("/git/trees", "/git/commits", "/git/refs", "/pulls");
    }

    @Test void rejectsWrongTargetAndStaleHeadBeforeWriting() {
        var client = publisher("b".repeat(40), false);
        assertThatThrownBy(() -> client.publish(source, "other/repo", sha, "Edit", "changed", token))
                .isInstanceOf(ResponseStatusException.class);
        assertThat(paths).isEmpty();
        assertThatThrownBy(() -> client.publish(source, "org/repo", sha, "Edit", "changed", token))
                .isInstanceOf(ResponseStatusException.class);
        assertThat(paths).containsExactly("", "/git/ref/heads/main");
    }

    @Test void partialFailureReportsBranchWithoutProviderDetails() {
        assertThatThrownBy(() -> publisher(sha, true).publish(source, "org/repo", sha, "Edit", "changed", token))
                .hasMessageContaining("codebase-ai/").hasMessageNotContaining(token).hasNoCause();
    }
}
