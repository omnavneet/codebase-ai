import asyncio
import threading
from unittest.mock import patch

import httpx
import pytest
from fastapi.testclient import TestClient
from groq import Groq
from starlette.requests import Request

from test_agent import make_agent


@pytest.mark.parametrize(("iterations", "retry_after"), [(4, "17"), (1, None),
                                                        (1, "Fri, 04 Dec 2026 12:00:00 GMT")])
def test_sync_investigation_preserves_provider_429(monkeypatch, iterations, retry_after):
    # main creates the model services at import time. This test only needs routing.
    with patch("dotenv.load_dotenv"), patch("embedding_service.EmbeddingService"), patch("chat_service.ChatService"):
        import main

    class ProviderError(Exception):
        status_code = 429
        headers = {"Retry-After": retry_after} if retry_after else {}

    def rate_limit(**kwargs):
        raise ProviderError("private provider detail")

    agent = make_agent()
    agent.max_iterations = iterations
    monkeypatch.setattr(agent.client.chat.completions, "create", rate_limit)
    monkeypatch.setattr(main, "agent", agent)
    monkeypatch.setenv("AI_SERVICE_INTERNAL_TOKEN", "test-token")
    response = TestClient(main.app).post("/agent/investigate", headers={"X-Internal-Token": "test-token"},
                                         json={"question": "Where?", "project_id": "p"})
    assert response.status_code == 429
    assert response.headers.get("Retry-After") == retry_after
    assert "private provider detail" not in response.text


@pytest.mark.parametrize("iterations", [4, 1])
def test_stream_rejects_a_provider_completion_cut_short(monkeypatch, iterations):
    with patch("dotenv.load_dotenv"), patch("embedding_service.EmbeddingService"), patch("chat_service.ChatService"):
        import main

    def complete(_request):
        return httpx.Response(200, json={
            "id": "test-completion",
            "created": 1,
            "model": "test-model",
            "object": "chat.completion",
            "choices": [{
                "index": 0,
                "finish_reason": "length",
                "message": {"role": "assistant", "content": "Partial provider answer"},
            }],
        })

    agent = make_agent()
    agent.max_iterations = iterations
    monkeypatch.setattr(main, "agent", agent)
    monkeypatch.setenv("AI_SERVICE_INTERNAL_TOKEN", "test-token")
    with httpx.Client(transport=httpx.MockTransport(complete)) as client:
        agent.client = Groq(api_key="test-key", http_client=client)
        response = TestClient(main.app).post("/agent/investigate/stream",
                                             headers={"X-Internal-Token": "test-token"},
                                             json={"question": "Where?", "project_id": "p"})

    assert response.status_code == 200
    assert "event: error\n" in response.text
    assert "event: done\n" not in response.text
    assert "Partial provider answer" not in response.text


def test_agent_stream_cancels_worker_when_starlette_handles_disconnect():
    with patch("dotenv.load_dotenv"), patch("embedding_service.EmbeddingService"), patch("chat_service.ChatService"):
        import main

    disconnected = threading.Event()

    def investigate(emit, cancel_event):
        emit({"type": "status", "message": "Waiting for the model"})
        if cancel_event.wait(2):
            disconnected.set()
        return {"answer": "Finished"}

    async def stream_then_disconnect():
        first_chunk = asyncio.Event()
        scope = {"type": "http", "asgi": {"spec_version": "2.3"}}

        async def receive():
            await first_chunk.wait()
            return {"type": "http.disconnect"}

        async def send(message):
            if message["type"] == "http.response.body":
                first_chunk.set()

        response = main._run_agent_stream(investigate, Request(scope, receive))
        await asyncio.wait_for(response(scope, receive, send), timeout=3)

    asyncio.run(stream_then_disconnect())
    assert disconnected.wait(1)
