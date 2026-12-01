package com.codebaseai.backend.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.core.io.buffer.DataBuffer;
import org.springframework.core.io.buffer.DefaultDataBufferFactory;
import org.springframework.http.HttpStatus;
import org.springframework.util.unit.DataSize;
import org.springframework.web.reactive.function.client.ClientResponse;
import org.springframework.web.reactive.function.client.ExchangeFunction;
import org.springframework.web.reactive.function.client.WebClient;
import org.springframework.web.server.ResponseStatusException;

import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.core.publisher.Sinks;

class GitHubArchiveServiceTest {
    private static final String REPO = "https://github.com/octocat/Hello-World";
    private static final String SHA = "7fd1a60b01f91b314f59955a4e4d4e80d8edf11d";

    private GitHubArchiveService reader(ExchangeFunction github, Duration timeout) {
        return new GitHubArchiveService(WebClient.builder().exchangeFunction(github), DataSize.ofBytes(6), timeout, 2);
    }

    @Test
    void downloadsTheResolvedCommitAndRemovesTheTemporaryFileOnClose() throws Exception {
        List<String> requests = new ArrayList<>();
        var reader = reader(request -> {
            requests.add(request.url().toString());
            if ("api.github.com".equals(request.url().getHost())) {
                assertThat(request.headers().getFirst("Accept")).isEqualTo("application/vnd.github.sha");
                return Mono.just(ClientResponse.create(HttpStatus.OK).body(SHA).build());
            }
            return Mono.just(ClientResponse.create(HttpStatus.OK).body("bytes!").build());
        }, Duration.ofSeconds(3));

        Path saved;
        try (var archive = reader.download(REPO + ".git/")) {
            saved = archive.path();
            assertThat(archive.commitSha()).isEqualTo(SHA);
            assertThat(Files.readString(saved)).isEqualTo("bytes!");
        }
        assertThat(saved).doesNotExist();
        assertThat(requests).containsExactly("https://api.github.com/repos/octocat/Hello-World/commits/HEAD",
                "https://codeload.github.com/octocat/Hello-World/zip/" + SHA);
    }

    @ParameterizedTest
    @ValueSource(strings = {"http://github.com/o/r", "https://github.com.example/o/r",
            "https://user@github.com/o/r", "https://github.com:443/o/r", "https://github.com/o/r?ref=x",
            "https://github.com/o/r#branch", "https://github.com/o/r/tree/main", "https://github.com/o/%2e%2e",
            "https://github.com/o/..", "https://github.com/o/.git"})
    void rejectsInvalidUrlsBeforeSendingRequests(String url) {
        var reader = reader(request -> { throw new AssertionError(request.url()); }, Duration.ofSeconds(3));
        assertThatThrownBy(() -> reader.download(url)).isInstanceOfSatisfying(ResponseStatusException.class,
                error -> assertThat(error.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST));
    }

    @Test
    void rejectsRedirectsAndUnusableCommitResponses() {
        for (ClientResponse response : List.of(
                ClientResponse.create(HttpStatus.FOUND).header("Location", "https://example.com/elsewhere").build(),
                ClientResponse.create(HttpStatus.OK).body("main").build())) {
            var reader = reader(request -> {
                assertThat(request.url().getHost()).isEqualTo("api.github.com");
                return Mono.just(response);
            }, Duration.ofSeconds(3));
            assertThatThrownBy(() -> reader.download(REPO)).isInstanceOfSatisfying(ResponseStatusException.class,
                    ex -> assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.BAD_GATEWAY));
        }
    }

    @Test
    void limitsActualArchiveBytesAcrossChunksWithoutAContentLength() {
        var buffers = DefaultDataBufferFactory.sharedInstance;
        var archive = ClientResponse.create(HttpStatus.OK).body(
                Flux.just(buffers.wrap(new byte[4]), buffers.wrap(new byte[3]))).build();
        var reader = reader(request -> Mono.just("api.github.com".equals(request.url().getHost())
                ? ClientResponse.create(HttpStatus.OK).body(SHA).build() : archive), Duration.ofSeconds(3));
        assertThatThrownBy(() -> reader.download(REPO)).isInstanceOfSatisfying(ResponseStatusException.class,
                ex -> assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.PAYLOAD_TOO_LARGE));
    }

    @Test
    void rejectsOverflowBeforeContactingGitHubAndReusesCapacityAfterFailure() throws Exception {
        var entered = new CountDownLatch(2);
        var release = Sinks.empty();
        var requests = new AtomicInteger();
        var reader = reader(request -> {
            requests.incrementAndGet();
            if ("api.github.com".equals(request.url().getHost())) {
                return Mono.just(ClientResponse.create(HttpStatus.OK).body(SHA).build());
            }
            if (entered.getCount() > 0) {
                entered.countDown();
                return release.asMono().thenReturn(ClientResponse.create(HttpStatus.NOT_FOUND).build());
            }
            return Mono.just(ClientResponse.create(HttpStatus.OK).body("ok").build());
        }, Duration.ofSeconds(15));
        var pool = Executors.newFixedThreadPool(2);
        try {
            Runnable download = () -> assertThatThrownBy(() -> reader.download(REPO))
                    .isInstanceOfSatisfying(ResponseStatusException.class,
                            ex -> assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND));
            var first = pool.submit(download);
            var second = pool.submit(download);
            assertThat(entered.await(5, TimeUnit.SECONDS)).isTrue();
            for (int i = 0; i < 4; i++) {
                assertThatThrownBy(() -> reader.download(REPO).close())
                        .isInstanceOfSatisfying(ResponseStatusException.class,
                                ex -> assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
            }
            assertThat(requests).hasValue(4);
            release.tryEmitEmpty();
            first.get(5, TimeUnit.SECONDS);
            second.get(5, TimeUnit.SECONDS);
            try (var archive = reader.download(REPO)) {
                assertThat(Files.readString(archive.path())).isEqualTo("ok");
            }
        } finally {
            release.tryEmitEmpty();
            pool.shutdownNow();
        }
    }

    @Test
    void cancelsAStalledArchiveAtTheDeadlineAndReleasesCapacity() throws Exception {
        AtomicBoolean cancelled = new AtomicBoolean();
        var archive = ClientResponse.create(HttpStatus.OK)
                .body(Flux.<DataBuffer>never().doOnCancel(() -> cancelled.set(true))).build();
        ExchangeFunction github = request -> {
            if ("api.github.com".equals(request.url().getHost())) {
                return Mono.just(ClientResponse.create(HttpStatus.OK).body(SHA).build());
            }
            return Mono.just(cancelled.get() ? ClientResponse.create(HttpStatus.OK).body("ok").build() : archive);
        };
        var reader = new GitHubArchiveService(WebClient.builder().exchangeFunction(github),
                DataSize.ofBytes(6), Duration.ofSeconds(1), 1);
        assertThatThrownBy(() -> reader.download(REPO)).isInstanceOfSatisfying(ResponseStatusException.class,
                ex -> assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.GATEWAY_TIMEOUT));
        assertThat(cancelled).isTrue();
        try (var retry = reader.download(REPO)) {
            assertThat(Files.readString(retry.path())).isEqualTo("ok");
        }
    }
}
