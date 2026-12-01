package com.codebaseai.backend.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.asyncDispatch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashMap;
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
import org.springframework.http.HttpStatus;
import org.springframework.http.codec.ServerSentEvent;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.TaskScheduler;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.web.server.ResponseStatusException;

import com.codebaseai.backend.repository.UserRepository;
import com.fasterxml.jackson.databind.ObjectMapper;

import reactor.core.publisher.Flux;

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
class ChatAttachmentPostgresTest {
    @TempDir static Path uploadRoot;
    @Autowired JdbcTemplate jdbc;
    @Autowired UserRepository users;
    @Autowired JwtService jwt;
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper mapper;
    @MockitoBean TaskScheduler scheduler;
    @MockitoBean AiServiceClient ai;

    private final UUID owner = UUID.randomUUID();
    private final UUID outsider = UUID.randomUUID();
    private final UUID project = UUID.randomUUID();
    private final UUID otherProject = UUID.randomUUID();
    private final UUID conversation = UUID.randomUUID();
    private final List<Double> embedding = Collections.nCopies(384, 1.0);

    @DynamicPropertySource
    static void configure(DynamicPropertyRegistry properties) {
        properties.add("spring.datasource.url", () -> System.getenv("INDEXING_TEST_DB_URL"));
        properties.add("app.upload.directory", uploadRoot::toString);
    }

    @BeforeEach
    void createFixture() {
        for (UUID user : List.of(owner, outsider)) {
            jdbc.update("INSERT INTO users(id, email, password_hash, is_verified) VALUES (?, ?, 'unused', true)",
                    user, user + "@example.test");
        }
        jdbc.update("INSERT INTO projects(id, user_id, name, status) VALUES (?, ?, 'Fixture', 'ready'), (?, ?, 'Other', 'ready')",
                project, owner, otherProject, outsider);
        jdbc.update("INSERT INTO conversations(id, project_id) VALUES (?, ?)", conversation, project);
    }

    @AfterEach
    void deleteFixture() {
        jdbc.update("DELETE FROM users WHERE id IN (?, ?)", owner, outsider);
    }

    @Test
    void retriesAndRegeneratesAgainstTheAttachedGenerationAfterPublication() throws Exception {
        UUID originalGeneration = publish(project);
        UUID original = file(project, originalGeneration, "sample.py", "header\r\nold one\r\nold two\r\nlast\r\n");
        UUID supplemental = file(project, originalGeneration, "support.py", "old supporting code");
        addChunk(supplemental, "old supporting code");
        UUID requestId = UUID.randomUUID();
        Map<String, Object> selected = selection(original, 2, 3);

        when(ai.generateEmbeddings(anyList())).thenReturn(List.of(embedding));
        when(ai.chat(anyString(), anyList(), anyList(), any()))
                .thenThrow(new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Try again"))
                .thenReturn(Map.of("answer", "from the pinned version"));
        when(ai.chatStream(anyString(), anyList(), anyList(), any())).thenReturn(Flux.just(
                ServerSentEvent.builder("{\"t\":\"regenerated answer\"}").event("token").build(),
                ServerSentEvent.builder("{}").event("done").build()));

        mvc.perform(message(owner, false, requestId, selected, null)).andExpect(status().isBadGateway());
        UUID newerGeneration = publish(project);
        UUID newer = file(project, newerGeneration, "sample.py", "header\nnew one\nnew two\nlast\n");
        addChunk(newer, "new supporting code");

        mvc.perform(message(owner, false, requestId, selected, null)).andExpect(status().isOk())
                .andExpect(jsonPath("$.citations[0].file_id").value(original.toString()))
                .andExpect(jsonPath("$.citations[0].content").value("old one\nold two"))
                .andExpect(jsonPath("$.citations[0].start_line").value(2))
                .andExpect(jsonPath("$.citations[0].end_line").value(3))
                .andExpect(jsonPath("$.citations[1].file_id").value(supplemental.toString()));
        mvc.perform(message(owner, false, requestId, selection(original, 2, 4), null))
                .andExpect(status().isConflict());
        mvc.perform(message(owner, false, requestId, null, null)).andExpect(status().isConflict());
        clearInvocations(ai);
        mvc.perform(message(owner, false, requestId, selected, null)).andExpect(status().isOk())
                .andExpect(jsonPath("$.answer").value("from the pinned version"));
        verifyNoInteractions(ai);

        UUID userMessage = jdbc.queryForObject("SELECT user_message_id FROM chat_runs WHERE request_id = ?",
                UUID.class, requestId);
        mvc.perform(get("/api/projects/{project}/conversations/{conversation}/messages", project, conversation)
                .header("Authorization", token(owner))).andExpect(status().isOk())
                .andExpect(jsonPath("$[0].attachment.fileId").value(original.toString()));

        var streamed = mvc.perform(message(owner, true, UUID.randomUUID(), null, userMessage))
                .andExpect(request().asyncStarted()).andReturn();
        mvc.perform(asyncDispatch(streamed)).andExpect(status().isOk())
                .andExpect(content().string(containsString(original.toString())))
                .andExpect(content().string(containsString("old supporting code")))
                .andExpect(content().string(containsString("regenerated answer")));
        assertThat(jdbc.queryForObject("SELECT count(*) FROM chat_messages WHERE conversation_id = ?",
                Integer.class, conversation)).isEqualTo(2);

        mvc.perform(message(owner, false, UUID.randomUUID(), selection(newer, 2, 3), null))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.citations[0].file_id").value(newer.toString()))
                .andExpect(jsonPath("$.citations[0].content").value("new one\nnew two"));
    }

    @Test
    void rejectsInvalidSelectionsBeforePersistingAQuestionOrCallingAi() throws Exception {
        UUID published = publish(project);
        UUID file = file(project, published, "sample.py", "short\n" + "x".repeat(2001));
        UUID foreign = file(otherProject, publish(otherProject), "foreign.py", "secret");
        UUID staged = file(project, UUID.randomUUID(), "staged.py", "unpublished");

        for (Map<String, Object> invalid : List.of(selection(file, 0, 1), selection(file, 2, 1),
                selection(file, 1, 3), selection(file, 2, 2), Map.<String, Object>of("fileId", file))) {
            mvc.perform(message(owner, false, UUID.randomUUID(), invalid, null)).andExpect(status().isBadRequest());
        }
        for (UUID inaccessible : List.of(foreign, staged, UUID.randomUUID())) {
            mvc.perform(message(owner, true, UUID.randomUUID(), selection(inaccessible, 1, 1), null))
                    .andExpect(status().isNotFound());
        }
        mvc.perform(message(outsider, false, UUID.randomUUID(), selection(file, 1, 1), null))
                .andExpect(status().isForbidden());
        assertThat(jdbc.queryForObject("SELECT count(*) FROM chat_messages WHERE conversation_id = ?",
                Integer.class, conversation)).isZero();
        verifyNoInteractions(ai);
    }

    @Test
    void rejectsFractionalAndStringLineNumbers() throws Exception {
        UUID file = file(project, publish(project), "sample.py", "first line\n");
        for (Object start : List.of(1.5, "1")) {
            mvc.perform(message(owner, false, UUID.randomUUID(), Map.of("fileId", file, "startLine", start, "endLine", 1), null))
                    .andExpect(status().isBadRequest());
        }
        verifyNoInteractions(ai);
    }

    private MockHttpServletRequestBuilder message(UUID user, boolean stream, UUID requestId,
            Map<String, Object> attachment, UUID replyTo) throws Exception {
        Map<String, Object> body = new LinkedHashMap<>(Map.of("content", "What do these lines do?", "requestId", requestId));
        if (attachment != null) body.put("attachment", attachment);
        if (replyTo != null) body.put("replyToMessageId", replyTo);
        return post("/api/projects/{project}/conversations/{conversation}/messages" + (stream ? "/stream" : ""),
                project, conversation).header("Authorization", token(user))
                .contentType("application/json").content(mapper.writeValueAsString(body));
    }

    private Map<String, Object> selection(UUID file, int start, int end) {
        return Map.of("fileId", file, "startLine", start, "endLine", end);
    }

    private UUID publish(UUID projectId) {
        UUID generation = UUID.randomUUID();
        jdbc.update("INSERT INTO published_generations(project_id, generation_id) VALUES (?, ?)", projectId, generation);
        jdbc.update("UPDATE projects SET active_generation_id = ? WHERE id = ?", generation, projectId);
        return generation;
    }

    private UUID file(UUID projectId, UUID generation, String path, String source) throws Exception {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO files(id, project_id, generation_id, path, content_hash) VALUES (?, ?, ?, ?, 'hash')",
                id, projectId, generation, path);
        Path stored = uploadRoot.resolve(".generations").resolve(projectId.toString()).resolve(generation.toString()).resolve(path);
        Files.createDirectories(stored.getParent());
        Files.writeString(stored, source);
        return id;
    }

    private void addChunk(UUID fileId, String source) {
        jdbc.update("INSERT INTO chunks(project_id, file_id, content, start_line, end_line, embedding) VALUES (?, ?, ?, 1, 1, ?::vector)",
                project, fileId, source, Arrays.toString(embedding.toArray()));
    }

    private String token(UUID user) {
        return "Bearer " + jwt.generateAccessToken(users.findById(user).orElseThrow());
    }
}
