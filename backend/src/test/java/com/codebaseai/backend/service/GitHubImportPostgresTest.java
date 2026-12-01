package com.codebaseai.backend.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Collections;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.TaskScheduler;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.web.server.ResponseStatusException;

@EnabledIfEnvironmentVariable(named = "INDEXING_TEST_DB_URL", matches = ".+")
@SpringBootTest(properties = {
        "spring.datasource.username=postgres",
        "spring.flyway.enabled=true",
        "spring.jpa.hibernate.ddl-auto=validate",
        "spring.mail.host=localhost",
        "app.storage.provider=local",
        "app.jwt.secret=only-for-indexing-integration-tests-0123456789",
        "app.ai-service.internal-token=only-for-indexing-integration-tests-0123456789"
})
class GitHubImportPostgresTest {
    @TempDir static Path uploadRoot;
    @Autowired JdbcTemplate jdbc;
    @Autowired IndexingJobService jobs;
    @Autowired ProjectService projects;
    @Autowired IndexingWorker worker;
    @MockitoBean TaskScheduler scheduler;
    @MockitoBean AiServiceClient ai;
    @MockitoBean GitHubArchiveService github;
    private final UUID user = UUID.randomUUID();
    private UUID project;

    @DynamicPropertySource
    static void configure(DynamicPropertyRegistry properties) {
        properties.add("spring.datasource.url", () -> System.getenv("INDEXING_TEST_DB_URL"));
        properties.add("app.upload.directory", uploadRoot::toString);
    }

    @BeforeEach
    void createProject() {
        jdbc.update("INSERT INTO users(id, email, password_hash) VALUES (?, ?, 'unused')", user, user + "@example.test");
        project = projects.createProject(user, "Import fixture").getId();
    }

    @AfterEach
    void deleteFixture() {
        jdbc.update("DELETE FROM users WHERE id = ?", user);
    }

    @Test
    void forbiddenAndBusyImportsLeaveTheQueueEmpty() throws IOException {
        String url = "https://github.com/octocat/Hello-World";
        assertThatThrownBy(() -> projects.importGitHub(project, UUID.randomUUID(), url))
                .isInstanceOfSatisfying(ResponseStatusException.class,
                        ex -> assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN));
        verifyNoInteractions(github);
        when(github.download(url)).thenThrow(new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS));
        assertThatThrownBy(() -> projects.importGitHub(project, user, url))
                .isInstanceOfSatisfying(ResponseStatusException.class,
                        ex -> assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
        assertThat(jobCount()).isZero();
    }

    @Test
    void concurrentSubmissionsRepublishAndRetainReadableSourcesAfterFailure(@TempDir Path dir) throws Exception {
        when(ai.generateEmbeddings(anyList())).thenAnswer(call ->
                Collections.nCopies(call.<List<String>>getArgument(0).size(), Collections.nCopies(384, 0.5)));
        var a = archive(dir, "a".repeat(40), "def alpha():\n    return 1\n");
        var b = archive(dir, "b".repeat(40), "def beta():\n    return 2\n");
        var start = new CyclicBarrier(2);
        Callable<UUID> submit = () -> {
            start.await(10, TimeUnit.SECONDS);
            return jobs.enqueueGitHubArchive(project, user, a).getId();
        };
        var pool = Executors.newFixedThreadPool(2);
        UUID firstJob;
        try {
            var first = pool.submit(submit);
            var second = pool.submit(submit);
            firstJob = first.get(15, TimeUnit.SECONDS);
            assertThat(second.get(15, TimeUnit.SECONDS)).isEqualTo(firstJob);
        } finally {
            pool.shutdownNow();
        }
        assertThat(jobCount()).isOne();
        publish(a);
        var firstResult = projects.searchCode(project, "alpha", user).get(0);
        UUID citation = UUID.fromString((String) firstResult.get("fileId"));
        jobs.enqueueGitHubArchive(project, user, b);
        publish(b);
        assertThat(projects.searchCode(project, "beta", user).get(0).get("content").toString()).contains("def beta");
        assertThat(jobs.enqueueGitHubArchive(project, user, a).getId()).isNotEqualTo(firstJob);
        publish(a);
        var before = projects.searchCode(project, "alpha", user);
        assertThat(before.get(0)).containsEntry("filePath", "src/app.py");
        assertThat(before.get(0).get("content").toString()).contains("def alpha");
        assertThat(before.get(0).get("fileId")).isNotEqualTo(citation.toString());

        var invalid = new GitHubArchiveService.Archive("c".repeat(40), Files.writeString(dir.resolve("bad.zip"), "invalid"));
        jobs.enqueueGitHubArchive(project, user, invalid);
        worker.processNextJob();
        var retained = projects.getProject(project, user);
        assertThat(retained.getLatestJobStatus()).isEqualTo("error");
        assertThat(retained.getStatus()).isEqualTo("ready");
        assertThat(retained.getPublishedCommitSha()).isEqualTo(a.commitSha());
        assertThat(projects.searchCode(project, "alpha", user)).isEqualTo(before);
        assertThat(projects.getFileContent(project, citation, user)).containsEntry("content", "def alpha():\n    return 1\n");
    }

    private int jobCount() {
        return jdbc.queryForObject("SELECT count(*) FROM indexing_jobs WHERE project_id = ?", Integer.class, project);
    }

    private void publish(GitHubArchiveService.Archive expected) {
        worker.processNextJob();
        var result = projects.getProject(project, user);
        assertThat(result.getLatestJobStatus()).isEqualTo("ready");
        assertThat(result.getPublishedCommitSha()).isEqualTo(expected.commitSha());
    }

    private GitHubArchiveService.Archive archive(Path dir, String sha, String content) throws IOException {
        Path file = dir.resolve(sha + ".zip");
        try (var zip = new ZipOutputStream(Files.newOutputStream(file))) {
            zip.putNextEntry(new ZipEntry("example-" + sha + "/src/app.py"));
            zip.write(content.getBytes(StandardCharsets.UTF_8));
        }
        return new GitHubArchiveService.Archive(sha, file);
    }
}
