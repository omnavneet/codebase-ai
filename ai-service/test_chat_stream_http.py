import json
from unittest.mock import patch

import httpx
import pytest
from fastapi.testclient import TestClient
from groq import Groq

from chat_service import ChatService


@pytest.mark.parametrize(("finish_reason", "terminal_event"), [(None, "error"), ("stop", "done"), ("length", "done")])
def test_chat_stream_requires_a_provider_finish_reason(monkeypatch, finish_reason, terminal_event):
    with patch("dotenv.load_dotenv"), patch("embedding_service.EmbeddingService"), patch("chat_service.ChatService"):
        import main

    def event(delta, reason=None):
        chunk = {
            "id": "test-completion", "model": "test-model", "created": 0, "object": "chat.completion.chunk",
            "choices": [{"index": 0, "delta": delta, "finish_reason": reason}],
        }
        return f"data: {json.dumps(chunk)}\n\n"

    body = event({"content": "Answer text"})
    if finish_reason is not None:
        body += event({}, finish_reason) + "data: [DONE]\n\n"

    transport = httpx.MockTransport(lambda _: httpx.Response(
        200, text=body, headers={"Content-Type": "text/event-stream"}))
    with Groq(api_key="test-key", http_client=httpx.Client(transport=transport)) as provider:
        service = ChatService.__new__(ChatService)
        service.client = provider
        service.model = "test-model"
        monkeypatch.setattr(main, "chat_service", service)
        monkeypatch.setenv("AI_SERVICE_INTERNAL_TOKEN", "test-token")
        response = TestClient(main.app).post("/chat/stream", headers={"X-Internal-Token": "test-token"},
                                             json={"question": "Where?", "context": []})

    assert response.status_code == 200
    assert response.text.startswith('event: token\ndata: {"t": "Answer text"}\n\n')
    assert [line for line in response.text.splitlines() if line.startswith("event:")] == [
        "event: token", f"event: {terminal_event}",
    ]
