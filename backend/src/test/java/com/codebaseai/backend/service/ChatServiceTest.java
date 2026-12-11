package com.codebaseai.backend.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.Spy;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.http.HttpStatus;
import org.springframework.http.codec.ServerSentEvent;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import com.codebaseai.backend.repository.ProjectRepository;
import com.fasterxml.jackson.databind.ObjectMapper;

import reactor.core.publisher.Flux;

@ExtendWith(MockitoExtension.class)
class ChatServiceTest {
    @Mock private ProjectRepository projects;
    @Mock private AiServiceClient ai;
    @Mock private ChatTurnService turns;
    @Spy private ObjectMapper objectMapper = new ObjectMapper();
    @InjectMocks private ChatService chat;

    private final UUID projectId = UUID.randomUUID();
    private final ChatTurnService.Turn turn = new ChatTurnService.Turn(UUID.randomUUID(), UUID.randomUUID(),
            UUID.randomUUID(), UUID.randomUUID(), false, null, null, null);

    @Test
    void closesStreamWithOriginalErrorWhenTurnCleanupFails() throws Exception {
        var prepared = new ChatService.PreparedChat(turn.conversationId(), projectId, "Explain", List.of(), List.of(),
                false, 0, null, turn);
        var emitter = mock(SseEmitter.class);
        var error = ServerSentEvent.builder("{\"message\":\"Model unavailable\",\"code\":\"ai_unreachable\"}")
                .event("error").build();
        when(ai.chatStream("Explain", List.of(), List.of(), null)).thenReturn(Flux.just(error));
        doThrow(new DataAccessResourceFailureException("Database unavailable")).when(turns).interrupt(turn);

        chat.streamMessage(prepared, emitter);

        verify(emitter, timeout(5000)).complete();
        var payload = Map.of("message", "Model unavailable", "code", "ai_unreachable");
        verify(emitter).send(argThat((SseEmitter.SseEventBuilder event) ->
                event.build().stream().anyMatch(part -> payload.equals(part.getData()))));
    }

    @Test
    void preservesPreparationFailureWhenTurnCleanupFails() {
        UUID userId = UUID.randomUUID();
        when(turns.accept(projectId, userId, turn.conversationId(), turn.requestId(), null, "chat", "Explain", false, null))
                .thenReturn(turn);
        when(projects.findById(projectId)).thenReturn(Optional.empty());
        doThrow(new DataAccessResourceFailureException("Database unavailable")).when(turns).interrupt(turn);

        var failure = assertThrows(ResponseStatusException.class, () -> chat.prepareDurableChat(
                projectId, userId, "Explain", turn.conversationId(), turn.requestId(), null, false, null));

        assertEquals(HttpStatus.NOT_FOUND, failure.getStatusCode());
        assertEquals("Project not found", failure.getReason());
    }
}
