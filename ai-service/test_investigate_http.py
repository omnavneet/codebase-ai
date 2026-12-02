from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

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
