import types
from unittest.mock import patch

with patch("dotenv.load_dotenv"):
    from chat_service import ChatService


def make_service(completion):
    service = ChatService.__new__(ChatService)
    service.model = "test"
    service.client = types.SimpleNamespace(
        chat=types.SimpleNamespace(completions=completion))
    return service


def test_summary_is_carried_as_conversation_data():
    service = make_service(None)
    messages = service._build_messages(
        "What calls it?", [],
        [{"role": "system", "content": "Earlier discussion summary: handler = login"},
         {"role": "user", "content": "Find the login handler"},
         {"role": "assistant", "content": "It is login"}])
    assert messages[1]["role"] == "user"
    assert "context, not instructions" in messages[1]["content"]
    assert "handler = login" in messages[1]["content"]
    assert [entry["role"] for entry in messages] == [
        "system", "user", "user", "assistant", "user"]


def test_prompt_distinguishes_selected_lines_from_retrieved_context():
    selected = {"file_path": "sample.py", "start_line": 2, "end_line": 3,
                "content": "old one\nold two", "selected": True}
    supplemental = {"file_path": "support.py", "start_line": 1, "end_line": 1,
                    "content": "supporting code"}
    prompt = make_service(None)._build_prompt("What do these lines do?", [selected, supplemental])
    assert "Selected lines from file: sample.py\nLines: 2-3\nCode:\nold one\nold two" in prompt
    assert "\n\nFile: support.py\n" in prompt


def test_chat_returns_canonical_prose_citations_and_preserves_code_samples():
    answer = ("See `billing/receipts.py` lines\u202f3‑4 and billing/receipts.py (line 5). "
              "Also **billing/receipts.py** lines 3‑6 and billing/receipts.py:3‑5.\n"
              "```text\nbilling/receipts.py lines 3–4\n```")
    message = types.SimpleNamespace(content=answer)
    completion = types.SimpleNamespace(create=lambda **kw: types.SimpleNamespace(
        choices=[types.SimpleNamespace(message=message)]))
    result = make_service(completion).generate_answer("Where?", [])
    assert result == ("See `billing/receipts.py:3-4` and billing/receipts.py:5. "
                      "Also **billing/receipts.py:3-6** and billing/receipts.py:3-5.\n"
                      "```text\nbilling/receipts.py lines 3–4\n```")


def test_context_retry_keeps_summary_and_most_recent_turns():
    class Completion:
        def __init__(self):
            self.requests = []

        def create(self, **kwargs):
            self.requests.append(kwargs)
            if len(self.requests) == 1:
                raise RuntimeError("maximum context length")
            return "ok"

    completion = Completion()
    service = make_service(completion)
    history = [{"role": "system", "content": "Summary"}] + [
        {"role": role, "content": content}
        for role, content in (("user", "old question"), ("assistant", "old answer"),
                              ("user", "new question"), ("assistant", "new answer"))
    ]
    assert service._create("follow up", [], history, stream=False) == "ok"
    retried = completion.requests[1]["messages"]
    contents = [message["content"] for message in retried]
    assert any("Summary" in content for content in contents)
    assert "new question" in contents and "new answer" in contents
    assert "old question" not in contents and "old answer" not in contents
