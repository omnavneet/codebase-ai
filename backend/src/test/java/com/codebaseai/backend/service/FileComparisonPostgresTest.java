package com.codebaseai.backend.service;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.TaskScheduler;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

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
class FileComparisonPostgresTest {
    @TempDir static Path uploadRoot;
    @Autowired JdbcTemplate jdbc;
    @Autowired UserRepository users;
    @Autowired JwtService jwt;
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper mapper;
    @MockitoBean TaskScheduler scheduler;

    private final UUID owner = UUID.randomUUID();
    private final UUID outsider = UUID.randomUUID();
    private final UUID project = UUID.randomUUID();
    private final UUID otherProject = UUID.randomUUID();

    @DynamicPropertySource
    static void configure(DynamicPropertyRegistry properties) {
        properties.add("spring.datasource.url", () -> System.getenv("INDEXING_TEST_DB_URL"));
        properties.add("app.upload.directory", uploadRoot::toString);
    }

    @BeforeEach
    void createProjects() {
        for (UUID user : List.of(owner, outsider)) {
            jdbc.update("INSERT INTO users(id, email, password_hash, is_verified) VALUES (?, ?, 'unused', true)",
                    user, user + "@example.test");
        }
        jdbc.update("INSERT INTO projects(id, user_id, name) VALUES (?, ?, 'Fixture'), (?, ?, 'Other')",
                project, owner, otherProject, outsider);
    }

    @AfterEach
    void deleteFixture() {
        jdbc.update("DELETE FROM users WHERE id IN (?, ?)", owner, outsider);
    }

    @Test
    void comparesExactPathsInOneGenerationAndKeepsReturnedFilesReadableAfterPublication() throws Exception {
        UUID original = publish(project);
        UUID edited = file(project, original, "src/edited.py", "old hash", "old source\n");
        UUID deleted = file(project, original, "src/deleted.py", "deleted hash", "deleted source\n");
        UUID untouched = file(project, original, "src/untouched.py", "same hash", "same source\n");

        UUID current = publish(project);
        UUID currentEdited = file(project, current, "src/edited.py", "new hash", "new source\n");
        file(project, current, "src/Deleted.py", "deleted hash", "deleted source\n");
        UUID currentUntouched = file(project, current, "src/untouched.py", "same hash", "same source\n");

        var request = compare(owner, List.of(edited, deleted, untouched));
        mvc.perform(request).andExpect(status().isOk())
                .andExpect(jsonPath("$.currentGenerationId").value(current.toString()))
                .andExpect(jsonPath("$.files.length()").value(3))
                .andExpect(jsonPath("$.files[0].status").value("CHANGED"))
                .andExpect(jsonPath("$.files[0].path").value("src/edited.py"))
                .andExpect(jsonPath("$.files[0].originalGenerationId").value(original.toString()))
                .andExpect(jsonPath("$.files[0].originalFileId").value(edited.toString()))
                .andExpect(jsonPath("$.files[0].currentFileId").value(currentEdited.toString()))
                .andExpect(jsonPath("$.files[1].status").value("REMOVED"))
                .andExpect(jsonPath("$.files[1].originalFileId").value(deleted.toString()))
                .andExpect(jsonPath("$.files[1].currentFileId").doesNotExist())
                .andExpect(jsonPath("$.files[2].status").value("UNCHANGED"))
                .andExpect(jsonPath("$.files[2].currentFileId").value(currentUntouched.toString()));

        file(project, publish(project), "src/edited.py", "later hash", "later source\n");
        assertContent(edited, "old source\n");
        assertContent(currentEdited, "new source\n");
        assertContent(deleted, "deleted source\n");
    }

    @Test
    void returnsNoMetadataForMissingLegacyForeignAndStagedFiles() throws Exception {
        publish(project);
        UUID legacy = file(project, null, "legacy.py", "legacy", null);
        UUID staged = file(project, UUID.randomUUID(), "staged.py", "staged", null);
        UUID foreign = file(otherProject, publish(otherProject), "foreign.py", "foreign", null);
        List<UUID> ids = List.of(UUID.randomUUID(), legacy, foreign, staged);

        var result = mvc.perform(compare(owner, ids)).andExpect(status().isOk())
                .andExpect(jsonPath("$.files.length()").value(4));
        for (int index = 0; index < ids.size(); index++) {
            String entry = "$.files[" + index + "]";
            result.andExpect(jsonPath(entry + ".requestedFileId").value(ids.get(index).toString()))
                    .andExpect(jsonPath(entry + ".status").value("VERSION_UNAVAILABLE"))
                    .andExpect(jsonPath(entry + ".path").doesNotExist())
                    .andExpect(jsonPath(entry + ".originalGenerationId").doesNotExist())
                    .andExpect(jsonPath(entry + ".originalFileId").doesNotExist())
                    .andExpect(jsonPath(entry + ".currentFileId").doesNotExist());
        }
        mvc.perform(compare(outsider, ids)).andExpect(status().isForbidden());
        mvc.perform(compare(owner, List.of())).andExpect(status().isBadRequest());
        mvc.perform(compare(owner, Collections.nCopies(201, staged))).andExpect(status().isBadRequest());
    }

    private MockHttpServletRequestBuilder compare(UUID user, List<UUID> ids) throws Exception {
        return post("/api/projects/{project}/files/comparisons", project).header("Authorization", token(user))
                .contentType("application/json").content(mapper.writeValueAsString(Map.of("fileIds", ids)));
    }

    private void assertContent(UUID id, String expected) throws Exception {
        mvc.perform(get("/api/projects/{project}/files/{file}/content", project, id)
                .header("Authorization", token(owner))).andExpect(status().isOk())
                .andExpect(jsonPath("$.content").value(expected));
    }

    private UUID publish(UUID projectId) {
        UUID generation = UUID.randomUUID();
        jdbc.update("INSERT INTO published_generations(project_id, generation_id) VALUES (?, ?)", projectId, generation);
        jdbc.update("UPDATE projects SET active_generation_id = ? WHERE id = ?", generation, projectId);
        return generation;
    }

    private UUID file(UUID projectId, UUID generation, String path, String hash, String content) throws Exception {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO files(id, project_id, generation_id, path, content_hash) VALUES (?, ?, ?, ?, ?)",
                id, projectId, generation, path, hash);
        if (content != null) {
            Path stored = uploadRoot.resolve(".generations").resolve(projectId.toString()).resolve(generation.toString()).resolve(path);
            Files.createDirectories(stored.getParent());
            Files.writeString(stored, content);
        }
        return id;
    }

    private String token(UUID user) {
        return "Bearer " + jwt.generateAccessToken(users.findById(user).orElseThrow());
    }
}
