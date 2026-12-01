package com.codebaseai.backend.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.scheduling.TaskScheduler;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import com.codebaseai.backend.repository.UserRepository;
import com.fasterxml.jackson.databind.ObjectMapper;

@EnabledIfEnvironmentVariable(named = "INDEXING_TEST_DB_URL", matches = ".+")
@SpringBootTest(properties = {
        "spring.datasource.username=postgres",
        "spring.flyway.enabled=true",
        "spring.jpa.hibernate.ddl-auto=validate",
        "app.storage.provider=local",
        "app.jwt.secret=only-for-indexing-integration-tests-0123456789",
        "app.ai-service.internal-token=only-for-indexing-integration-tests-0123456789"
})
@AutoConfigureMockMvc
class UploadTourPostgresTest {
    private static final String ROOT = "src/main/java/com/codebaseai/backend/";
    private static final String CONTROLLER = ROOT + "controller/ProjectController.java";
    private static final String WORKER = ROOT + "service/IndexingWorker.java";
    private static final String PUBLISHER = ROOT + "service/IndexingJobStateService.java";

    @TempDir static Path uploadRoot;
    @Autowired JdbcTemplate jdbc;
    @Autowired IndexingWorker worker;
    @Autowired ProjectService projects;
    @Autowired UserRepository users;
    @Autowired JwtService jwt;
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper mapper;
    @MockitoBean TaskScheduler scheduler;
    @MockitoBean AiServiceClient ai;

    private final UUID owner = UUID.randomUUID();
    private final UUID outsider = UUID.randomUUID();
    private UUID project;

    @DynamicPropertySource
    static void configure(DynamicPropertyRegistry properties) {
        properties.add("spring.datasource.url", () -> System.getenv("INDEXING_TEST_DB_URL"));
        properties.add("app.upload.directory", uploadRoot::toString);
    }

    @BeforeEach
    void createProject() {
        for (UUID user : List.of(owner, outsider)) {
            jdbc.update("INSERT INTO users(id, email, password_hash, is_verified) VALUES (?, ?, 'unused', true)",
                    user, user + "@example.test");
        }
        project = projects.createProject(owner, "Upload workflow").getId();
        when(ai.generateEmbeddings(anyList())).thenAnswer(call ->
                Collections.nCopies(call.<List<String>>getArgument(0).size(), Collections.nCopies(384, 0.5)));
    }

    @AfterEach
    void deleteFixture() {
        jdbc.update("DELETE FROM users WHERE id IN (?, ?)", owner, outsider);
    }

    @Test
    void opensAllThreeOriginalDeclarationsAfterPublishingANewerGeneration() throws Exception {
        var sources = sources();
        publish(sources);
        mvc.perform(get(tour()).header("Authorization", token(outsider))).andExpect(status().isForbidden());
        var json = mvc.perform(get(tour()).header("Authorization", token(owner)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.stops.length()").value(3))
                .andReturn().getResponse().getContentAsString();
        var tour = mapper.readTree(json);
        assertThat(tour.path("generationId").asText()).isEqualTo(activeGeneration().toString());

        var replacement = new LinkedHashMap<>(sources);
        replacement.put(PUBLISHER, sources.get(PUBLISHER).replace("public boolean publish(", "public boolean publishReplacement("));
        publish(replacement);
        assertThat(tour.path("generationId").asText()).isNotEqualTo(activeGeneration().toString());
        mvc.perform(get(tour()).header("Authorization", token(owner)))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.message").value("Upload workflow tour is unavailable for this snapshot"));

        var declarations = List.of("uploadZip(", "processJob(", "publish(");
        int stopIndex = 0;
        for (var source : sources.entrySet()) {
            var stop = tour.path("stops").get(stopIndex);
            assertThat(stop.path("path").asText()).isEqualTo("backend/" + source.getKey());
            String file = mvc.perform(get("/api/projects/{project}/files/{file}/content", project,
                            stop.path("fileId").asText()).header("Authorization", token(owner)))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.content").value(source.getValue()))
                    .andReturn().getResponse().getContentAsString();
            var lines = mapper.readTree(file).path("content").asText().lines().toList();
            int start = stop.path("startLine").asInt();
            int end = stop.path("endLine").asInt();
            assertThat(end).isGreaterThan(start);
            assertThat(lines.get(start - 1)).startsWith("    ").contains(declarations.get(stopIndex++));
            assertThat(lines.get(end - 1)).isEqualTo("    }");
        }
    }

    @Test
    void refusesAnAmbiguousAnchorInThePinnedGeneration() throws Exception {
        var sources = sources();
        String original = sources.get(PUBLISHER);
        sources.put(PUBLISHER, original.substring(0, original.lastIndexOf('}')) + """
                    public <T> boolean publish(T value) { return false; }
                }
                """);
        publish(sources);

        mvc.perform(get(tour()).header("Authorization", token(owner)))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.message").value("Upload workflow tour is unavailable for this snapshot"));
    }

    private Map<String, String> sources() throws IOException {
        Map<String, String> sources = new LinkedHashMap<>();
        for (String path : List.of(CONTROLLER, WORKER, PUBLISHER)) {
            sources.put(path, Files.readString(Path.of(path)));
        }
        return sources;
    }

    private void publish(Map<String, String> sources) throws Exception {
        var archive = new ByteArrayOutputStream();
        try (var zip = new ZipOutputStream(archive)) {
            for (var source : sources.entrySet()) {
                zip.putNextEntry(new ZipEntry("backend/" + source.getKey()));
                zip.write(source.getValue().getBytes(StandardCharsets.UTF_8));
            }
        }
        var file = new MockMultipartFile("file", "workflow.zip", "application/zip", archive.toByteArray());
        mvc.perform(multipart("/api/projects/{project}/upload", project).file(file)
                .header("Authorization", token(owner))).andExpect(status().isAccepted());
        worker.processNextJob();
        assertThat(projects.getProject(project, owner).getLatestJobStatus()).isEqualTo("ready");
    }

    private String tour() {
        return "/api/projects/" + project + "/upload-tour";
    }

    private UUID activeGeneration() {
        return jdbc.queryForObject("SELECT active_generation_id FROM projects WHERE id = ?", UUID.class, project);
    }

    private String token(UUID user) {
        return "Bearer " + jwt.generateAccessToken(users.findById(user).orElseThrow());
    }
}
