package com.codebaseai.backend.service;

import java.io.IOException;
import java.nio.channels.AsynchronousFileChannel;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.time.Duration;
import java.util.concurrent.Semaphore;
import java.util.concurrent.atomic.AtomicLong;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.buffer.DataBuffer;
import org.springframework.core.io.buffer.DataBufferUtils;
import org.springframework.http.HttpStatus;
import org.springframework.http.client.reactive.ReactorClientHttpConnector;
import org.springframework.stereotype.Service;
import org.springframework.util.unit.DataSize;
import org.springframework.web.reactive.function.client.WebClient;
import org.springframework.web.reactive.function.client.WebClientException;
import org.springframework.web.server.ResponseStatusException;

import reactor.core.publisher.Mono;
import reactor.netty.http.client.HttpClient;

@Service
public class GitHubArchiveService {
    private static final Pattern REPOSITORY_URL = Pattern.compile(
            "(?i:https://github\\.com)/([A-Za-z0-9][A-Za-z0-9-]{0,38})/([A-Za-z0-9._-]{1,104})/?");
    private static final Pattern COMMIT = Pattern.compile("[0-9a-f]{40}");

    private final WebClient client;
    private final long maxBytes;
    private final Duration timeout;
    private final Semaphore downloads;

    public GitHubArchiveService(WebClient.Builder builder,
            @Value("${spring.servlet.multipart.max-file-size:50MB}") DataSize maxArchiveSize,
            @Value("${app.github.import-timeout:60s}") Duration timeout,
            @Value("${app.github.max-concurrent-downloads:2}") int maxConcurrentDownloads) {
        if (maxConcurrentDownloads < 1) throw new IllegalArgumentException("max-concurrent-downloads must be positive");
        this.downloads = new Semaphore(maxConcurrentDownloads);
        this.client = builder.clientConnector(new ReactorClientHttpConnector(HttpClient.create().followRedirect(false)))
                .defaultHeader("User-Agent", "Codebase-AI")
                .codecs(codecs -> codecs.defaultCodecs().maxInMemorySize(1024))
                .build();
        this.maxBytes = maxArchiveSize.toBytes();
        this.timeout = timeout;
    }

    public record Archive(String commitSha, Path path, String repository) implements AutoCloseable {
        public Archive(String commitSha, Path path) { this(commitSha, path, null); }

        @Override
        public void close() throws IOException {
            Files.deleteIfExists(path);
        }
    }

    public Archive download(String url) throws IOException {
        String repository = repositoryPath(url);
        if (!downloads.tryAcquire()) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "GitHub imports are busy. Try again shortly.");
        }
        try {
            return downloadRepository(repository);
        } finally {
            downloads.release();
        }
    }

    private Archive downloadRepository(String repository) throws IOException {
        Path path = Files.createTempFile("github-import-", ".zip");
        try (var channel = AsynchronousFileChannel.open(path, StandardOpenOption.WRITE)) {
            return get("https://api.github.com/repos/" + repository + "/commits/HEAD", "application/vnd.github.sha")
                    .bodyToMono(String.class)
                    .map(String::trim)
                    .filter(sha -> COMMIT.matcher(sha).matches())
                    .switchIfEmpty(Mono.error(new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                            "GitHub did not return a valid commit SHA")))
                    .flatMap(sha -> writeArchive(repository, sha, channel).thenReturn(new Archive(sha, path, repository)))
                    .timeout(timeout, Mono.error(new ResponseStatusException(HttpStatus.GATEWAY_TIMEOUT,
                            "GitHub import timed out")))
                    .onErrorMap(WebClientException.class, e -> new ResponseStatusException(
                            HttpStatus.BAD_GATEWAY, "Could not read the repository from GitHub", e))
                    .block();
        } catch (RuntimeException | IOException ex) {
            Files.deleteIfExists(path);
            throw ex;
        }
    }

    private String repositoryPath(String url) {
        Matcher match = REPOSITORY_URL.matcher(url == null ? "" : url.trim());
        if (match.matches()) {
            String name = match.group(2);
            if (name.endsWith(".git")) name = name.substring(0, name.length() - 4);
            if (!name.isEmpty() && name.length() <= 100 && !name.equals(".") && !name.equals("..")) {
                return match.group(1) + "/" + name;
            }
        }
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter a public https://github.com/owner/repository URL");
    }

    private Mono<Void> writeArchive(String repository, String sha, AsynchronousFileChannel channel) {
        AtomicLong received = new AtomicLong();
        var body = get("https://codeload.github.com/" + repository + "/zip/" + sha, "application/zip")
                .bodyToFlux(DataBuffer.class)
                .map(buffer -> {
                    if (received.addAndGet(buffer.readableByteCount()) > maxBytes) {
                        DataBufferUtils.release(buffer);
                        throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE,
                                "GitHub archive exceeds the upload size limit");
                    }
                    return buffer;
                });
        return DataBufferUtils.write(body, channel)
                .doOnNext(DataBufferUtils::release)
                .doOnDiscard(DataBuffer.class, DataBufferUtils::release)
                .then();
    }

    private WebClient.ResponseSpec get(String url, String accept) {
        return client.get().uri(url).header("Accept", accept).retrieve()
                .onStatus(status -> status.value() != 200, response -> Mono.just(switch (response.statusCode().value()) {
                    case 404 -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Public GitHub repository not found");
                    case 409, 422 -> new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                            "The repository has no importable commit");
                    case 403, 429 -> new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                            "GitHub declined the request. Try again later.");
                    default -> new ResponseStatusException(HttpStatus.BAD_GATEWAY, "GitHub could not serve this repository");
                }));
    }
}
