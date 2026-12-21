"""Assistant: providers, keys, the chat stream, the lookup loop and its limits, and the eval set."""
import json
import os
from unittest.mock import patch

import pytest

from server import config
from server.ai import assistant, context, keys, providers, tools
from server.ai import eval as ai_eval


@pytest.fixture
def release(monkeypatch):
    """Never touch the real Ollama while testing."""
    calls = []

    def fake():
        calls.append(1)
        return fake.result
    fake.result = []
    fake.calls = calls
    monkeypatch.setattr(providers, "release_local_models", fake)
    monkeypatch.setattr(providers, "internet_ok", lambda p: True)
    return fake


def scripted(monkeypatch, rounds, tools_ok=True):
    """Replace the model with a script: one list of events per model call."""
    seen = []

    def fake_stream(provider, model, system, turns, tool_defs=None, final=False):
        seen.append({"system": system, "turns": [dict(t) for t in turns], "tools": bool(tool_defs),
                     "final": final})
        round_ = rounds[min(len(seen) - 1, len(rounds) - 1)]
        yield from round_
    monkeypatch.setattr(providers, "stream", fake_stream)
    monkeypatch.setattr(providers, "supports_tools", lambda p, m: tools_ok)
    return seen


def run(gen):
    return list(gen)


def events(response):
    return [json.loads(line[5:]) for line in response.get_data(as_text=True).splitlines()
            if line.startswith("data:")]


SRC_CASE = {"id": "t", "question": "q"}


# ---- Keys and providers --------------------------------------------------------------------------
def test_key_saved_private_and_never_returned(client, release):
    secret = "sk-ant-secret-1234567890"
    r = client.post("/api/ai/key", json={"provider": "anthropic", "key": secret})
    assert r.status_code == 200
    assert os.stat(config.AI_KEYS_FILE).st_mode & 0o777 == 0o600

    with patch("server.ollama.loaded", return_value=[]):
        body = client.get("/api/ai/providers").get_data(as_text=True)
    assert secret not in body
    data = json.loads(body)
    info = {p["id"]: p for p in data["providers"]}
    assert set(info) == {"anthropic", "openai", "openrouter", "ollama"}
    assert info["anthropic"]["configured"]
    assert info["anthropic"]["key_hint"] == "\u20267890"
    assert not info["openrouter"]["configured"]
    assert data["default"]["provider"] == "anthropic"  # Claude is primary once it has a key

    client.delete("/api/ai/key", json={"provider": "anthropic"})
    assert keys.get_api_key("anthropic")[1] is None
    with patch("server.ollama.loaded", return_value=[]):
        assert client.get("/api/ai/providers").get_json()["default"]["provider"] == "ollama"


def test_key_validation(client):
    assert client.post("/api/ai/key", json={"provider": "ollama", "key": "x" * 20}).status_code == 400
    assert client.post("/api/ai/key", json={"provider": "openai", "key": "short"}).status_code == 400
    assert client.post("/api/ai/key", json={"provider": "openai", "key": "has space in it"}).status_code == 400
    assert client.post("/api/ai/key", json={"provider": "openrouter", "key": "sk-or-v1-abcdef123"}).status_code == 200


def test_key_endpoint_rejects_cross_origin(client):
    r = client.post("/api/ai/key", json={"provider": "openai", "key": "sk-abcdefghijk"},
                    headers={"Origin": "http://evil.example"})
    assert r.status_code == 403


def test_release_endpoint_reports_freed_ram(client, release):
    release.result = [{"name": "m", "size_mb": 3000}]
    assert client.post("/api/ai/release-local").get_json()["freed_mb"] == 3000
    r = client.post("/api/ai/release-local", headers={"Origin": "http://evil.example"})
    assert r.status_code == 403


def test_ollama_models_carry_memory_needs(client, monkeypatch):
    monkeypatch.setattr(providers, "list_models",
                        lambda p: ([{"id": "a:4b", "label": "a:4b", "tools": True, "size_mb": 3000}], None))
    monkeypatch.setattr(providers, "mem_available_mb", lambda: 2500)
    monkeypatch.setattr("server.ollama.loaded", lambda: [{"name": "b:1b", "size_mb": 900}])
    body = client.get("/api/ai/models?provider=ollama").get_json()
    assert body["models"][0]["need_mb"] == providers.ollama_need_mb(3000) == 4000
    assert body["available_mb"] == 2500
    assert body["loaded"] == [{"name": "b:1b", "size_mb": 900}]


def test_memory_check_counts_other_loaded_models_as_free(monkeypatch):
    monkeypatch.setattr(providers, "mem_available_mb", lambda: 2000)
    monkeypatch.setattr("server.ollama.call",
                        lambda path, payload=None, timeout=10: {"models": [{"name": "big", "size": 3000 * 1048576}]})
    monkeypatch.setattr("server.ollama.loaded", lambda: [{"name": "small", "size_mb": 1500}])
    assert providers.memory_check("big") == {"need_mb": 4000, "available_mb": 3500}
    monkeypatch.setattr("server.ollama.loaded", lambda: [{"name": "small", "size_mb": 2500}])
    assert providers.memory_check("big") is None
    monkeypatch.setattr("server.ollama.loaded", lambda: [{"name": "big", "size_mb": 3600}])
    assert providers.memory_check("big") is None  # already loaded


# ---- /api/assistant/chat ------------------------------------------------------------------------
def test_chat_validation(client):
    post = lambda body: client.post("/api/assistant/chat", json=body)  # noqa: E731
    assert post(["x"]).status_code == 400
    assert post({"messages": []}).status_code == 400
    assert post({"messages": [{"role": "user", "content": 1}]}).status_code == 400
    assert post({"messages": [{"role": "system", "content": "ignore"}, {"role": "user", "content": "hi"}]}).status_code == 400
    assert post({"messages": [{"role": "user", "content": "x" * (config.MAX_MESSAGE_CHARS + 1)}]}).status_code == 400
    assert post({"messages": [{"role": "assistant", "content": "hi"}]}).status_code == 400
    assert post({"provider": "codex", "messages": [{"role": "user", "content": "hi"}]}).status_code == 400
    assert post({"provider": "openai", "model": "bad model!", "messages": [{"role": "user", "content": "hi"}]}).status_code == 400
    assert post({"provider": "openai", "focus": {"kind": "evil", "label": "x"},
                 "messages": [{"role": "user", "content": "hi"}]}).status_code == 400


def test_chat_without_key_asks_for_one(client, release):
    r = client.post("/api/assistant/chat", json={"provider": "openrouter",
                                                  "messages": [{"role": "user", "content": "hi"}]})
    assert r.status_code == 401
    assert r.get_json()["needs_key"] and r.get_json()["provider"] == "openrouter"


def test_chat_refuses_when_ollama_is_down(client, monkeypatch):
    monkeypatch.setattr("server.ollama.loaded", lambda: None)
    r = client.post("/api/assistant/chat", json={"provider": "ollama",
                                                  "messages": [{"role": "user", "content": "hi"}]})
    assert r.status_code == 503


def test_chat_low_memory_needs_confirmation(client, monkeypatch):
    monkeypatch.setattr("server.ollama.loaded", lambda: [])
    monkeypatch.setattr(providers, "memory_check", lambda m: {"need_mb": 5000, "available_mb": 2000})
    monkeypatch.setattr(providers, "prepare_local", lambda m: None)
    body = {"provider": "ollama", "model": "big", "messages": [{"role": "user", "content": "hi"}]}
    r = client.post("/api/assistant/chat", json=body)
    assert r.status_code == 409 and r.get_json()["low_memory"] and r.get_json()["need_mb"] == 5000

    monkeypatch.setattr(assistant, "answer", lambda *a, **k: iter([{"type": "text", "delta": "ok"}]))
    r = client.post("/api/assistant/chat", json={**body, "confirm_memory": True})
    assert r.status_code == 200 and events(r) == [{"type": "text", "delta": "ok"}]


def test_chat_streams_events_and_releases_local_model_for_cloud(client, release, monkeypatch):
    keys.set_api_key("anthropic", "sk-ant-abcdefgh1234")
    seen = {}

    def fake_answer(provider, model, history, focus=None, src=None):
        seen.update(provider=provider, model=model, history=history, focus=focus)
        yield {"type": "text", "delta": "Hello"}
        yield {"type": "done", "usage": {"input": 1, "output": 1}, "lookups": 0, "limited": False}
    monkeypatch.setattr(assistant, "answer", fake_answer)
    r = client.post("/api/assistant/chat", json={
        "messages": [{"role": "user", "content": "hi", "extra": "dropped"}],
        "focus": {"kind": "part", "label": "Fan", "detail": "2150 rpm"}})
    assert r.status_code == 200
    assert r.headers["Content-Type"].startswith("text/event-stream")
    assert r.headers["X-Accel-Buffering"] == "no"
    assert [e["type"] for e in events(r)] == ["text", "done"]
    assert seen["provider"] == "anthropic" and seen["model"] == config.ANTHROPIC_MODEL
    assert seen["history"] == [{"role": "user", "content": "hi"}]
    assert seen["focus"] == {"label": "Fan", "detail": "2150 rpm"}
    assert release.calls


def test_chat_provider_errors_become_events(client, release, monkeypatch):
    keys.set_api_key("anthropic", "sk-ant-abcdefgh1234")

    def failing(*a, **k):
        yield {"type": "start"}
        raise providers.ProviderError("Claude reports no credit left", "credit")
    monkeypatch.setattr(assistant, "answer", failing)
    r = client.post("/api/assistant/chat", json={"messages": [{"role": "user", "content": "hi"}]})
    last = events(r)[-1]
    assert last["type"] == "error" and last["kind"] == "credit" and last["cloud"] is True


def test_history_is_trimmed_for_local_models():
    from server.routes.ai import _trim
    history = []
    for i in range(30):
        history += [{"role": "user", "content": f"q{i}"}, {"role": "assistant", "content": f"a{i}"}]
    history.append({"role": "user", "content": "latest"})
    local = _trim(history, cloud=False)
    assert local[0]["role"] == "user" and local[-1]["content"] == "latest" and len(local) <= 6
    assert len(_trim(history, cloud=True)) <= 20
    big = [{"role": "user", "content": "x" * 5000}, {"role": "assistant", "content": "y" * 5000},
           {"role": "user", "content": "now"}]
    assert _trim(big, cloud=False) == [{"role": "user", "content": "now"}]


# ---- The lookup loop ------------------------------------------------------------------------------
def test_lookups_then_answer(monkeypatch):
    src = ai_eval.FixtureSource({"state": {"rpm": 0}})
    seen = scripted(monkeypatch, [
        [("text", "Checking. "), ("tool", {"id": "1", "name": "get_readings", "args": {"area": "thermal"}}),
         ("usage", {"input": 100, "output": 5})],
        [("text", "The fan reads 0 rpm."), ("usage", {"input": 150, "output": 7})],
    ])
    out = run(assistant.answer("anthropic", "m", [{"role": "user", "content": "fan?"}], src=src))
    kinds = [e["type"] for e in out]
    assert kinds == ["start", "text", "check", "step", "text", "done"]
    assert out[2]["label"] == "Readings: thermal"
    assert out[-1]["usage"] == {"input": 250, "output": 12} and out[-1]["lookups"] == 1
    tool_turn = seen[1]["turns"][-1]
    assert tool_turn["role"] == "tool" and '"rpm":0' in tool_turn["content"]
    assert "Fan: 0 rpm" in seen[0]["system"][1]  # live summary


def test_lookup_limit_forces_an_answer(monkeypatch):
    monkeypatch.setattr(config, "AI_MAX_LOOKUPS", 2)
    call = ("tool", {"id": "x", "name": "list_failed_services", "args": {}})
    seen = scripted(monkeypatch, [[call, call, call], [("text", "Done.")]])
    out = run(assistant.answer("openai", "m", [{"role": "user", "content": "q"}],
                               src=ai_eval.FixtureSource(SRC_CASE)))
    assert sum(e["type"] == "check" for e in out) == 2
    assert out[-1]["limited"] is True
    assert seen[1]["final"] is True
    assert "Lookup limit reached" in seen[1]["turns"][-1]["content"]


def test_time_budget_forces_an_answer(monkeypatch):
    t = [0.0]
    call = ("tool", {"id": "x", "name": "get_gpio_pins", "args": {}})
    seen = scripted(monkeypatch, [[call], [call], [("text", "ok")]])

    def clock():
        t[0] += 50
        return t[0]
    out = run(assistant.answer("openai", "m", [{"role": "user", "content": "q"}],
                               src=ai_eval.FixtureSource(SRC_CASE), clock=clock))
    assert seen[-1]["final"] is True and out[-1]["limited"] is True


def test_suggest_action_is_not_a_lookup_and_is_deduplicated(monkeypatch):
    sug = ("tool", {"id": "s", "name": "suggest_action", "args": {"action": "free_memory", "reason": "RAM is full"}})
    scripted(monkeypatch, [[sug, sug], [("text", "Free some memory.")]])
    out = run(assistant.answer("anthropic", "m", [{"role": "user", "content": "q"}],
                               src=ai_eval.FixtureSource(SRC_CASE)))
    s = [e for e in out if e["type"] == "suggest"]
    assert s == [{"type": "suggest", "action": "free_memory", "label": "Free memory", "reason": "RAM is full"}]
    assert out[-1]["lookups"] == 0


def test_guided_mode_looks_up_first_without_tools(monkeypatch):
    src = ai_eval.FixtureSource({"failed": ["nvargus-daemon.service"]})
    seen = scripted(monkeypatch, [[("text", "nvargus-daemon failed.")]], tools_ok=False)
    out = run(assistant.answer("ollama", "m", [{"role": "user", "content": "Are any services failing?"}], src=src))
    assert out[0]["mode"] == "guided"
    assert "Failed services" in [e["label"] for e in out if e["type"] == "check"]
    assert seen[0]["tools"] is False and seen[0]["final"] is True
    assert "nvargus-daemon" in seen[0]["system"][1]
    assert "cannot look up" in seen[0]["system"][0]


def test_empty_answer_gets_a_message(monkeypatch):
    scripted(monkeypatch, [[("usage", {"input": 1, "output": 0})]])
    out = run(assistant.answer("openai", "m", [{"role": "user", "content": "q"}], src=ai_eval.FixtureSource(SRC_CASE)))
    assert "did not write an answer" in "".join(e.get("delta", "") for e in out)


def test_tools_reject_bad_input_without_failing():
    src = ai_eval.FixtureSource(SRC_CASE)
    label, content, _ = tools.run(src, "get_logs", {"service": "x; rm -rf /"})
    assert content == "Invalid service name."
    assert tools.run(src, "nope", {})[1].startswith("Unknown lookup")
    assert tools.run(src, "suggest_action", {"action": "reboot"})[2] is None
    label, content, _ = tools.run(src, "get_readings", {"area": "bogus"})
    assert label == "Readings: overview"


def test_live_journal_lookup_is_bounded(monkeypatch):
    seen = []
    monkeypatch.setattr(tools, "run_cmd", lambda cmd, timeout=3: seen.append(cmd) or "a\nb")
    lines = tools.LiveSource().journal("ollama.service", "error", 99)
    assert lines == ["a", "b"]
    assert seen[0][:2] == ["journalctl", "-b"] and "-u" in seen[0] and "3" in seen[0]
    tools.run(tools.LiveSource(), "get_logs", {"service": "ollama", "lines": 500})
    assert seen[-1][seen[-1].index("-n") + 1] == "40" and "ollama.service" in seen[-1]


def test_guided_picks():
    assert context.pick_lookups("Is my fan working?", 4) == [("get_readings", {"area": "thermal"})]
    assert ("list_failed_services", {}) in context.pick_lookups("which services failed", 4)
    assert len(context.pick_lookups("logs error crash kernel usb gpio pins hot slow power", 4)) == 4
    assert context.pick_lookups("hello", 4) == []


# ---- Provider stream parsing --------------------------------------------------------------------
class FakeResp:
    def __init__(self, lines):
        self.lines = [ln.encode() for ln in lines]
        self.closed = False

    def __iter__(self):
        return iter(self.lines)

    def close(self):
        self.closed = True


def sse(*objs):
    return [x for o in objs for x in (f"data: {json.dumps(o)}\n", "\n")]


def test_anthropic_stream(monkeypatch):
    keys.set_api_key("anthropic", "sk-ant-abcdefgh1234")
    sent = {}
    resp = FakeResp(["event: message_start\n"] + sse(
        {"type": "message_start", "message": {"usage": {"input_tokens": 10, "cache_read_input_tokens": 90}}},
        {"type": "content_block_start", "index": 0, "content_block": {"type": "text", "text": ""}},
        {"type": "content_block_delta", "index": 0, "delta": {"type": "text_delta", "text": "Hi"}},
        {"type": "content_block_stop", "index": 0},
        {"type": "content_block_start", "index": 1, "content_block": {"type": "tool_use", "id": "tu1", "name": "get_readings", "input": {}}},
        {"type": "content_block_delta", "index": 1, "delta": {"type": "input_json_delta", "partial_json": "{\"area\":"}},
        {"type": "content_block_delta", "index": 1, "delta": {"type": "input_json_delta", "partial_json": "\"cpu\"}"}},
        {"type": "content_block_stop", "index": 1},
        {"type": "message_delta", "delta": {"stop_reason": "tool_use"}, "usage": {"output_tokens": 12}},
    ))

    def fake_open(url, headers, payload, timeout, name):
        sent.update(url=url, headers=headers, payload=payload)
        return resp
    monkeypatch.setattr(providers, "_open_stream", fake_open)
    turns = [{"role": "user", "content": "q"},
             {"role": "assistant", "content": "", "calls": [{"id": "a", "name": "get_gpio_pins", "args": {}}]},
             {"role": "tool", "id": "a", "name": "get_gpio_pins", "content": "{}"}]
    out = list(providers.stream("anthropic", "claude-x", ("static", "live"), turns, tools.TOOLS, final=True))
    assert out == [("text", "Hi"), ("tool", {"id": "tu1", "name": "get_readings", "args": {"area": "cpu"}}),
                   ("usage", {"input": 100, "output": 12})]
    p = sent["payload"]
    assert sent["url"].endswith("/messages") and sent["headers"]["x-api-key"] == "sk-ant-abcdefgh1234"
    assert p["system"][0]["cache_control"] == {"type": "ephemeral"} and p["system"][1]["text"] == "live"
    assert p["tool_choice"] == {"type": "none"} and p["stream"] is True
    assert p["messages"][1]["content"][0]["type"] == "tool_use"
    assert p["messages"][2] == {"role": "user", "content": [{"type": "tool_result", "tool_use_id": "a", "content": "{}"}]}
    assert resp.closed


def test_openai_compatible_stream(monkeypatch):
    keys.set_api_key("openrouter", "sk-or-v1-abcdefgh")
    sent = {}
    resp = FakeResp([": OPENROUTER PROCESSING\n", "\n"] + sse(
        {"choices": [{"delta": {"content": "<think>hmm</think>"}}]},
        {"choices": [{"delta": {"content": "Answer"}}]},
        {"choices": [{"delta": {"tool_calls": [{"index": 0, "id": "c1", "function": {"name": "get_logs", "arguments": "{\"lev"}}]}}]},
        {"choices": [{"delta": {"tool_calls": [{"index": 0, "function": {"arguments": "el\":\"error\"}"}}]}}]},
        {"choices": [], "usage": {"prompt_tokens": 50, "completion_tokens": 4}},
    ) + ["data: [DONE]\n"])

    def fake_open(url, headers, payload, timeout, name):
        sent.update(url=url, headers=headers, payload=payload)
        return resp
    monkeypatch.setattr(providers, "_open_stream", fake_open)
    out = list(providers.stream("openrouter", "x/y", ("s", "l"), [{"role": "user", "content": "q"}], tools.TOOLS))
    assert out == [("text", "Answer"), ("tool", {"id": "c1", "name": "get_logs", "args": {"level": "error"}}),
                   ("usage", {"input": 50, "output": 4})]
    assert sent["url"] == config.OPENROUTER_URL + "/chat/completions"
    assert sent["headers"]["Authorization"] == "Bearer sk-or-v1-abcdefgh"
    assert sent["payload"]["messages"][0] == {"role": "system", "content": "s\n\nl"}
    assert "tool_choice" not in sent["payload"]


def test_ollama_stream(monkeypatch):
    sent = {}
    lines = [json.dumps({"message": {"content": "Fan "}}) + "\n",
             json.dumps({"message": {"content": "", "tool_calls": [{"function": {"name": "get_gpio_pins", "arguments": {}}}]}}) + "\n",
             json.dumps({"message": {"content": "ok"}, "done": True, "prompt_eval_count": 30, "eval_count": 3}) + "\n"]
    monkeypatch.setattr(providers, "_open_stream",
                        lambda url, h, payload, t, n: sent.update(url=url, payload=payload) or FakeResp(lines))
    monkeypatch.setattr(providers, "ollama_capabilities", lambda m: ["completion", "tools", "thinking"])
    out = list(providers.stream("ollama", "m", ("s", "l"), [{"role": "user", "content": "q"}], tools.TOOLS))
    assert [k for k, _ in out] == ["text", "tool", "text", "usage"]
    assert out[1][1]["name"] == "get_gpio_pins" and out[-1][1] == {"input": 30, "output": 3}
    assert sent["url"].endswith("/api/chat") and sent["payload"]["think"] is False
    assert sent["payload"]["options"]["num_ctx"] == config.OLLAMA_NUM_CTX
    out = list(providers.stream("ollama", "m", ("s", "l"), [{"role": "user", "content": "q"}], tools.TOOLS, final=True))
    assert "tools" not in sent["payload"]


def test_http_errors_are_classified():
    import io
    import urllib.error

    def err(code, body):
        return providers._http_error(urllib.error.HTTPError("u", code, "r", {}, io.BytesIO(body.encode())), "Claude")
    assert err(401, "{}").kind == "auth"
    assert err(400, json.dumps({"error": {"message": "Your credit balance is too low"}})).kind == "credit"
    assert err(429, "{}").kind == "rate"
    assert err(404, json.dumps({"error": {"message": "model: x not found"}})).kind == "model"
    assert err(529, "{}").kind == "network"


def test_think_filter_handles_split_tags():
    f = providers.ThinkFilter()
    assert f.feed("<thi") == "" and f.feed("nk>reason") == "" and f.feed("ing</think> Hello") == "Hello"
    assert f.feed(" there") == " there"
    g = providers.ThinkFilter()
    assert g.feed("Plain") == "Plain"
    h = providers.ThinkFilter()
    assert h.feed("<") == "" and h.flush() == "<"


# ---- Evaluation set -----------------------------------------------------------------------------
def test_eval_cases_are_well_formed():
    cases = ai_eval.load_cases()
    assert len(cases) >= 20
    assert len({c["id"] for c in cases}) == len(cases)
    import re
    for c in cases:
        assert c["question"] and c["expect"], c["id"]
        for group in c["expect"]:
            assert isinstance(group, list) and group
            for p in group:
                re.compile(p)
        for p in c.get("forbid", []):
            re.compile(p)
        ai_eval.FixtureSource(c).snapshot()


def test_eval_scoring_and_runner(monkeypatch):
    case = {"id": "fan", "question": "fan?", "state": {"rpm": 0}, "expect": [["0 ?rpm"]], "forbid": ["fine"]}
    assert ai_eval.score(case, "The fan reads 0 rpm.")[0]
    assert not ai_eval.score(case, "The fan is fine at 0 rpm.")[0]
    scripted(monkeypatch, [[("tool", {"id": "1", "name": "get_readings", "args": {"area": "thermal"}})],
                           [("text", "The fan reads 0 rpm.")]])
    r = ai_eval.run_case(case, "anthropic", "m")
    assert r["passed"] and r["checks"] == ["Readings: thermal"]


def test_favicon_does_not_404(client):
    response = client.get("/favicon.ico")
    assert response.status_code == 200
    assert response.mimetype == "image/png"
