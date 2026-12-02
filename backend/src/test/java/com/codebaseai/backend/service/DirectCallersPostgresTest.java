package com.codebaseai.backend.service;

import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.nio.file.Path;
import java.util.List;
import java.util.UUID;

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
import org.springframework.transaction.annotation.Transactional;

import com.codebaseai.backend.repository.UserRepository;
import com.codebaseai.backend.dto.DirectCallersResponse;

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
@Transactional
class DirectCallersPostgresTest {
    @TempDir static Path uploadRoot;
    @Autowired JdbcTemplate jdbc;
    @Autowired UserRepository users;
    @Autowired JwtService jwt;
    @Autowired MockMvc mvc;
    @MockitoBean TaskScheduler scheduler;
    @MockitoBean AiServiceClient aiService;

    @DynamicPropertySource
    static void configure(DynamicPropertyRegistry properties) {
        properties.add("spring.datasource.url", () -> System.getenv("INDEXING_TEST_DB_URL"));
        properties.add("app.upload.directory", uploadRoot::toString);
    }

    @Test
    void exposesHistoricalDeclarationsAndRejectsUnauthorizedOrUnpublishedIdsBeforeResolution() throws Exception {
        UUID owner = UUID.randomUUID();
        UUID outsider = UUID.randomUUID();
        for (UUID user : List.of(owner, outsider)) {
            jdbc.update("INSERT INTO users(id, email, password_hash, is_verified) VALUES (?, ?, 'unused', true)",
                    user, user + "@example.test");
        }
        UUID project = project(owner);
        UUID original = UUID.randomUUID();
        UUID replacement = UUID.randomUUID();
        for (UUID generation : List.of(original, replacement)) {
            jdbc.update("INSERT INTO published_generations(project_id, generation_id) VALUES (?, ?)", project, generation);
        }
        jdbc.update("UPDATE projects SET active_generation_id = ? WHERE id = ?", replacement, project);
        UUID originalFile = file(project, original);
        UUID declaration = declaration(project, originalFile);
        UUID stagedFile = file(project, UUID.randomUUID());
        UUID stagedDeclaration = declaration(project, stagedFile);
        UUID replacementFile = file(project, replacement);
        UUID foreignFile = file(project(outsider), UUID.randomUUID());

        String files = "/api/projects/" + project + "/files/";
        String symbols = files + originalFile + "/symbols";
        mvc.perform(get(symbols).header("Authorization", token(owner))).andExpect(status().isOk())
                .andExpect(jsonPath("$[0].id").value(declaration.toString()))
                .andExpect(jsonPath("$[0].name").value("run"))
                .andExpect(jsonPath("$[0].startLine").value(1));
        mvc.perform(get(symbols + "/" + declaration + "/callers").header("Authorization", token(outsider)))
                .andExpect(status().isForbidden());
        mvc.perform(get(files + foreignFile + "/symbols").header("Authorization", token(owner)))
                .andExpect(status().isNotFound());
        mvc.perform(get(files + stagedFile + "/symbols/" + stagedDeclaration + "/callers")
                .header("Authorization", token(owner))).andExpect(status().isNotFound());
        mvc.perform(get(files + replacementFile + "/symbols/" + declaration + "/callers")
                .header("Authorization", token(owner))).andExpect(status().isNotFound());
        verifyNoInteractions(aiService);

        var site = new DirectCallersResponse.Site(originalFile, "app.py", 2, 5, "run()", "run", "test_run", null);
        when(aiService.directCallers(project, originalFile, declaration)).thenReturn(
                new DirectCallersResponse(original, "complete", List.of(site), List.of(), 0, false));
        mvc.perform(get(symbols + "/" + declaration + "/callers").header("Authorization", token(owner)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.generationId").value(original.toString()))
                .andExpect(jsonPath("$.callers[0].fileId").value(originalFile.toString()))
                .andExpect(jsonPath("$.callers[0].line").value(2));
    }

    private UUID project(UUID user) {
        UUID project = UUID.randomUUID();
        jdbc.update("INSERT INTO projects(id, user_id, name) VALUES (?, ?, 'Fixture')", project, user);
        return project;
    }

    private UUID file(UUID project, UUID generation) {
        UUID file = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO files(id, project_id, generation_id, path, language, content_hash, size_bytes)
                VALUES (?, ?, ?, 'app.py', 'python', 'fixture', 0)
                """,
                file, project, generation);
        return file;
    }

    private UUID declaration(UUID project, UUID file) {
        return jdbc.queryForObject("""
                INSERT INTO code_symbols(project_id, file_id, name, kind, start_line, end_line)
                VALUES (?, ?, 'run', 'function', 1, 2) RETURNING id
                """, UUID.class, project, file);
    }

    private String token(UUID user) {
        return "Bearer " + jwt.generateAccessToken(users.findById(user).orElseThrow());
    }
}
