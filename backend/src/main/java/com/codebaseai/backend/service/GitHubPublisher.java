package com.codebaseai.backend.service;

import static org.springframework.http.HttpStatus.*;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Semaphore;

import org.springframework.http.client.reactive.ReactorClientHttpConnector;
import org.springframework.stereotype.Service;
import org.springframework.web.reactive.function.client.WebClient;
import org.springframework.web.server.ResponseStatusException;

import com.fasterxml.jackson.databind.JsonNode;

import reactor.netty.http.client.HttpClient;

@Service
public class GitHubPublisher {
    private final WebClient github;
    private final Semaphore slots = new Semaphore(4);

    public GitHubPublisher(WebClient.Builder builder) {
        github = builder.baseUrl("https://api.github.com")
                .clientConnector(new ReactorClientHttpConnector(HttpClient.create().followRedirect(false)))
                .defaultHeader("User-Agent", "Codebase-AI")
                .codecs(c -> c.defaultCodecs().maxInMemorySize(4 * 1024 * 1024))
                .build();
    }

    public record Source(String repository, String commit, String path, String content) {}
    public record Result(String branch, int number) {}

    public Result publish(Source source, String repository, String commit, String title, String content, String token) {
        if (!source.repository().equals(repository) || !source.commit().equals(commit)) throw stale();
        String path = source.path();
        if (!token.matches("github_pat_[a-zA-Z0-9_]{20,240}")) {
            throw new ResponseStatusException(BAD_REQUEST, "Use a fine-grained GitHub personal access token.");
        }
        if (content.equals(source.content()) || content.indexOf(0) >= 0 || path.contains("\\")
                || path.matches("(?i)\\.github/workflows/.*") ||
                List.of(path.split("/", -1)).stream().anyMatch(p -> p.isBlank() || p.equals(".") || p.equals(".."))) {
            throw new ResponseStatusException(BAD_REQUEST, "Choose a changed text file outside GitHub workflows.");
        }
        if (!slots.tryAcquire()) throw new ResponseStatusException(TOO_MANY_REQUESTS, "Publishing is busy. Try again shortly.");
        String branch = null;
        try {
            var client = github.mutate().defaultHeaders(h -> h.setBearerAuth(token)).build();
            String root = "/repos/" + source.repository();
            JsonNode repo = call(client.get().uri(root));
            String base = repo.path("default_branch").asText("");
            if (!repository.equalsIgnoreCase(repo.path("full_name").asText()) || base.isBlank()
                    || repo.path("private").asBoolean(true) || !repo.at("/permissions/push").asBoolean()) {
                throw new ResponseStatusException(BAD_REQUEST, "Check repository access and token permissions.");
            }
            JsonNode head = call(client.get().uri(root + "/git/ref/heads/{base}", base));
            if (!commit.equals(head.at("/object/sha").asText())) throw stale();
            String tree = oid(call(client.get().uri(root + "/git/commits/" + commit)).path("tree"));
            JsonNode listing = call(client.get().uri(root + "/git/trees/" + tree + "?recursive=1"));
            String mode = null;
            for (JsonNode entry : listing.path("tree")) {
                if (path.equals(entry.path("path").asText()) && blobHash(source.content()).equals(entry.path("sha").asText())) {
                    mode = entry.path("mode").asText();
                    break;
                }
            }
            if (!"100644".equals(mode) && !"100755".equals(mode)) throw stale();

            var change = Map.of("path", path, "type", "blob", "mode", mode, "content", content);
            String updated = oid(call(client.post().uri(root + "/git/trees")
                    .bodyValue(Map.of("base_tree", tree, "tree", List.of(change)))));
            String sha = oid(call(client.post().uri(root + "/git/commits")
                    .bodyValue(Map.of("message", title, "tree", updated, "parents", List.of(commit)))));
            // Identical retries cannot create a second branch or overwrite a user's ref.
            branch = "codebase-ai/" + updated.substring(0, 16);
            if (branch.equals(base)) throw stale();
            call(client.post().uri(root + "/git/refs").bodyValue(Map.of("ref", "refs/heads/" + branch, "sha", sha)));
            int number = call(client.post().uri(root + "/pulls").bodyValue(Map.of(
                    "head", branch, "base", base, "title", title, "draft", true))).path("number").asInt();
            if (number <= 0) throw new IllegalStateException();
            return new Result(branch, number);
        } catch (ResponseStatusException ex) {
            throw ex;
        } catch (RuntimeException ex) {
            // Never propagate provider bodies, request headers or the token to logs or clients.
            throw new ResponseStatusException(BAD_GATEWAY, branch == null
                    ? "GitHub request failed. Check token access and repository permissions."
                    : "Could not confirm the draft. Check " + branch + " and pull requests on GitHub before retrying.");
        } finally {
            slots.release();
        }
    }

    private static JsonNode call(WebClient.RequestHeadersSpec<?> request) {
        return request.exchangeToMono(response -> response.statusCode().is2xxSuccessful()
                ? response.bodyToMono(JsonNode.class) : response.createError())
                .blockOptional(Duration.ofSeconds(8)).orElseThrow();
    }

    private static String oid(JsonNode node) {
        String sha = node.path("sha").asText();
        if (!sha.matches("[a-f0-9]{40}")) throw new IllegalStateException();
        return sha;
    }

    static String blobHash(String text) {
        byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
        try {
            var hash = MessageDigest.getInstance("SHA-1");
            hash.update(("blob " + bytes.length + "\0").getBytes(StandardCharsets.US_ASCII));
            return HexFormat.of().formatHex(hash.digest(bytes));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
    }

    private static ResponseStatusException stale() {
        return new ResponseStatusException(CONFLICT, "Cannot verify this file against the default branch. Refresh the GitHub import and review again.");
    }
}
