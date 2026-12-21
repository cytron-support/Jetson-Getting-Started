"""AI providers for the assistant: Claude (Anthropic), OpenAI, OpenRouter and the local Ollama.

Every provider streams. stream() yields events:
  ("text", str)                          part of the answer
  ("tool", {"id", "name", "args"})       the model wants a lookup
  ("usage", {"input": n, "output": n})   token counts, when the provider reports them

Conversation turns use one shape, converted for each provider:
  {"role": "user", "content": str}
  {"role": "assistant", "content": str, "calls": [{"id", "name", "args"}]}
  {"role": "tool", "id": str, "name": str, "content": str}

API keys come from server/ai/keys.py and are never sent back to the browser.
"""
import json
import re
import socket
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

from .. import config, ollama
from .keys import MissingKey, get_api_key, require_key

MODEL_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:/@~-]{0,119}$")

PROVIDERS = {
    "anthropic": {"label": "Claude", "cloud": True, "needs_key": True},
    "openai": {"label": "OpenAI", "cloud": True, "needs_key": True},
    "openrouter": {"label": "OpenRouter", "cloud": True, "needs_key": True},
    "ollama": {"label": "Ollama (local)", "cloud": False, "needs_key": False},
}

FALLBACK_MODELS = {
    "anthropic": ["claude-sonnet-5-5", "claude-opus-5-5", "claude-haiku-5-5"],
    "openai": ["gpt-4.1-mini", "gpt-4.1"],
    "openrouter": ["openrouter/auto"],
    "ollama": [],
}


class ProviderError(RuntimeError):
    """A provider failed. kind: auth, credit, rate, network, model, memory or other."""

    def __init__(self, message, kind="other"):
        super().__init__(message)
        self.kind = kind


def default_model(provider):
    return {
        "anthropic": config.ANTHROPIC_MODEL,
        "openai": config.OPENAI_MODEL,
        "openrouter": config.OPENROUTER_MODEL,
        "ollama": config.OLLAMA_MODEL,
    }[provider]


def default_provider():
    """The configured provider, else Claude when it has a key, else the local model."""
    if config.AI_PROVIDER in PROVIDERS:
        return config.AI_PROVIDER
    return "anthropic" if get_api_key("anthropic")[0] else "ollama"


# ---- Reachability ------------------------------------------------------------------------------
_reach_lock = threading.Lock()
_reach_cache = {}


def internet_ok(provider):
    """Whether the provider's API host accepts a connection. Cached for 30 s."""
    url = {"anthropic": config.ANTHROPIC_URL, "openai": config.OPENAI_URL,
           "openrouter": config.OPENROUTER_URL}[provider]
    host = urllib.parse.urlparse(url).hostname or ""
    with _reach_lock:
        hit = _reach_cache.get(host)
        if hit and time.monotonic() - hit[0] < 30:
            return hit[1]
    try:
        socket.create_connection((host, 443), timeout=1.5).close()
        ok = True
    except OSError:
        ok = False
    with _reach_lock:
        _reach_cache[host] = (time.monotonic(), ok)
    return ok


# ---- HTTP helpers --------------------------------------------------------------------------------
def _get_json(url, headers=None, timeout=10):
    req = urllib.request.Request(url, headers=headers or {})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _open_stream(url, headers, payload, timeout, name):
    req = urllib.request.Request(url, data=json.dumps(payload).encode("utf-8"),
                                 headers={"Content-Type": "application/json", **headers}, method="POST")
    try:
        return urllib.request.urlopen(req, timeout=timeout)
    except urllib.error.HTTPError as e:
        raise _http_error(e, name) from e
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        raise ProviderError(f"Cannot reach {name}: {getattr(e, 'reason', e)}", "network") from e


def _http_error(e, name):
    body = e.read().decode("utf-8", errors="replace")[:600]
    try:
        err = json.loads(body).get("error")
        detail = err.get("message") if isinstance(err, dict) else err
    except (ValueError, AttributeError):
        detail = None
    detail = (detail or body or e.reason or "").strip()[:300]
    low = detail.lower()
    if e.code in (401, 403):
        return ProviderError(f"{name} rejected the API key. Check it in the assistant settings.", "auth")
    if e.code == 402 or "credit" in low or "billing" in low or "quota" in low:
        return ProviderError(f"{name} reports no credit left on this account: {detail}", "credit")
    if e.code == 429:
        return ProviderError(f"{name} is rate limiting requests. Wait a moment and try again.", "rate")
    if e.code == 404 or "model" in low and ("not found" in low or "does not exist" in low):
        return ProviderError(f"{name} does not offer that model: {detail}", "model")
    if e.code >= 500:
        return ProviderError(f"{name} is having problems (HTTP {e.code}). Try again or switch provider.",
                             "network")
    return ProviderError(f"{name} returned HTTP {e.code}: {detail}", "other")


def _sse_data(resp):
    """The data payloads of a server-sent-events stream, parsed as JSON."""
    for raw in resp:
        line = raw.decode("utf-8", errors="replace").strip()
        if not line.startswith("data:"):
            continue  # event names, comments (": keep-alive") and blank separators
        data = line[5:].strip()
        if not data or data == "[DONE]":
            continue
        try:
            yield json.loads(data)
        except ValueError:
            continue


class ThinkFilter:
    """Drop a leading <think>…</think> block that some models write before the answer."""

    def __init__(self):
        self.buf = ""
        self.state = "start"  # start -> (thinking ->) open

    def feed(self, text):
        if self.state == "open":
            return text
        self.buf += text
        if self.state == "start":
            stripped = self.buf.lstrip()
            if len(stripped) < 7 and "<think>".startswith(stripped):
                return ""  # could still become <think>
            if not stripped.startswith("<think>"):
                self.state = "open"
                out, self.buf = self.buf, ""
                return out
            self.state = "thinking"
        end = self.buf.find("</think>")
        if end < 0:
            return ""
        out = self.buf[end + len("</think>"):].lstrip()
        self.state, self.buf = "open", ""
        return out

    def flush(self):
        out = self.buf if self.state == "start" else ""
        self.buf = ""
        return out


# ---- Claude (Anthropic Messages API) -------------------------------------------------------------
def _anthropic_messages(turns):
    msgs = []

    def push(role, blocks):
        if msgs and msgs[-1]["role"] == role:
            msgs[-1]["content"].extend(blocks)
        else:
            msgs.append({"role": role, "content": list(blocks)})

    for t in turns:
        if t["role"] == "user":
            push("user", [{"type": "text", "text": t["content"]}])
        elif t["role"] == "assistant":
            blocks = [{"type": "text", "text": t["content"]}] if t.get("content") else []
            blocks += [{"type": "tool_use", "id": c["id"], "name": c["name"], "input": c["args"]}
                       for c in t.get("calls") or []]
            if blocks:
                push("assistant", blocks)
        elif t["role"] == "tool":
            push("user", [{"type": "tool_result", "tool_use_id": t["id"], "content": t["content"]}])
    return msgs


def _stream_anthropic(model, system, turns, tools, final):
    key = require_key("anthropic")
    static, live = system
    payload = {
        "model": model,
        "max_tokens": config.ANTHROPIC_MAX_TOKENS,
        # The instructions and guide do not change between questions, so they are cached.
        "system": [{"type": "text", "text": static, "cache_control": {"type": "ephemeral"}},
                   {"type": "text", "text": live}],
        "messages": _anthropic_messages(turns),
        "stream": True,
    }
    if tools:
        payload["tools"] = [{"name": t["name"], "description": t["description"],
                             "input_schema": t["parameters"]} for t in tools]
        if final:
            payload["tool_choice"] = {"type": "none"}
    headers = {"x-api-key": key, "anthropic-version": config.ANTHROPIC_VERSION}
    resp = _open_stream(config.ANTHROPIC_URL.rstrip("/") + "/messages", headers, payload, 60, "Claude")
    usage = {"input": 0, "output": 0}
    block = None
    try:
        for ev in _sse_data(resp):
            kind = ev.get("type")
            if kind == "message_start":
                u = (ev.get("message") or {}).get("usage") or {}
                usage["input"] = (u.get("input_tokens") or 0) + (u.get("cache_read_input_tokens") or 0) \
                    + (u.get("cache_creation_input_tokens") or 0)
            elif kind == "content_block_start":
                cb = ev.get("content_block") or {}
                block = {"id": cb.get("id"), "name": cb.get("name"), "json": ""} \
                    if cb.get("type") == "tool_use" else None
            elif kind == "content_block_delta":
                d = ev.get("delta") or {}
                if d.get("type") == "text_delta":
                    yield "text", d.get("text", "")
                elif d.get("type") == "input_json_delta" and block is not None:
                    block["json"] += d.get("partial_json", "")
            elif kind == "content_block_stop" and block is not None:
                try:
                    args = json.loads(block["json"]) if block["json"] else {}
                except ValueError:
                    args = {}
                yield "tool", {"id": block["id"], "name": block["name"], "args": args}
                block = None
            elif kind == "message_delta":
                usage["output"] = ((ev.get("usage") or {}).get("output_tokens")) or usage["output"]
            elif kind == "error":
                err = ev.get("error") or {}
                kind_ = "rate" if err.get("type") == "overloaded_error" else "other"
                raise ProviderError(f"Claude: {err.get('message') or 'stream error'}", kind_)
    finally:
        resp.close()
    yield "usage", usage


# ---- OpenAI and OpenRouter (Chat Completions) ----------------------------------------------------
def _openai_messages(system, turns):
    msgs = [{"role": "system", "content": system[0] + "\n\n" + system[1]}]
    for t in turns:
        if t["role"] == "user":
            msgs.append({"role": "user", "content": t["content"]})
        elif t["role"] == "assistant":
            m = {"role": "assistant", "content": t.get("content") or None}
            if t.get("calls"):
                m["tool_calls"] = [{"id": c["id"], "type": "function",
                                    "function": {"name": c["name"], "arguments": json.dumps(c["args"])}}
                                   for c in t["calls"]]
            msgs.append(m)
        elif t["role"] == "tool":
            msgs.append({"role": "tool", "tool_call_id": t["id"], "content": t["content"]})
    return msgs


def _stream_openai_compatible(provider, model, system, turns, tools, final):
    key = require_key(provider)
    name = PROVIDERS[provider]["label"]
    base = config.OPENAI_URL if provider == "openai" else config.OPENROUTER_URL
    headers = {"Authorization": f"Bearer {key}"}
    if provider == "openrouter":
        headers["X-Title"] = "Jetson Getting Started"
    payload = {"model": model, "messages": _openai_messages(system, turns), "stream": True,
               "stream_options": {"include_usage": True}}
    if tools:
        payload["tools"] = [{"type": "function", "function": t} for t in tools]
        if final:
            payload["tool_choice"] = "none"
    resp = _open_stream(base.rstrip("/") + "/chat/completions", headers, payload, 60, name)
    calls = {}
    usage = {"input": 0, "output": 0}
    think = ThinkFilter()
    try:
        for ev in _sse_data(resp):
            if ev.get("error"):
                err = ev["error"]
                raise ProviderError(f"{name}: {err.get('message') if isinstance(err, dict) else err}")
            if isinstance(ev.get("usage"), dict):
                usage = {"input": ev["usage"].get("prompt_tokens") or 0,
                         "output": ev["usage"].get("completion_tokens") or 0}
            for choice in ev.get("choices") or []:
                delta = choice.get("delta") or {}
                if delta.get("content"):
                    out = think.feed(delta["content"])
                    if out:
                        yield "text", out
                for tc in delta.get("tool_calls") or []:
                    c = calls.setdefault(tc.get("index", 0), {"id": None, "name": "", "args": ""})
                    c["id"] = tc.get("id") or c["id"]
                    fn = tc.get("function") or {}
                    c["name"] += fn.get("name") or ""
                    c["args"] += fn.get("arguments") or ""
    finally:
        resp.close()
    rest = think.flush()
    if rest:
        yield "text", rest
    for _, c in sorted(calls.items()):
        try:
            args = json.loads(c["args"]) if c["args"] else {}
        except ValueError:
            args = {}
        yield "tool", {"id": c["id"] or "call_" + uuid.uuid4().hex[:8], "name": c["name"], "args": args}
    yield "usage", usage


# ---- Ollama (native /api/chat, so the context size can be set) -----------------------------------
def _ollama_messages(system, turns):
    msgs = [{"role": "system", "content": system[0] + "\n\n" + system[1]}]
    for t in turns:
        if t["role"] == "user":
            msgs.append({"role": "user", "content": t["content"]})
        elif t["role"] == "assistant":
            m = {"role": "assistant", "content": t.get("content") or ""}
            if t.get("calls"):
                m["tool_calls"] = [{"function": {"name": c["name"], "arguments": c["args"]}}
                                   for c in t["calls"]]
            msgs.append(m)
        elif t["role"] == "tool":
            msgs.append({"role": "tool", "content": t["content"], "tool_name": t["name"]})
    return msgs


def _stream_ollama(model, system, turns, tools, final):
    caps = ollama_capabilities(model)
    payload = {"model": model, "messages": _ollama_messages(system, turns), "stream": True,
               "options": {"num_ctx": config.OLLAMA_NUM_CTX, "temperature": 0.2}}
    if tools and not final:
        payload["tools"] = [{"type": "function", "function": t} for t in tools]
    if "thinking" in caps:
        payload["think"] = False  # answers sooner; the dashboard does not show reasoning
    # Loading a model from disk on the Jetson can take a while before the first word.
    resp = _open_stream(config.OLLAMA_API + "/api/chat", {}, payload, 180, "Ollama")
    usage = {"input": 0, "output": 0}
    think = ThinkFilter()
    try:
        for raw in resp:
            try:
                ev = json.loads(raw.decode("utf-8", errors="replace"))
            except ValueError:
                continue
            if ev.get("error"):
                raise ProviderError(f"Ollama: {ev['error']}", "model")
            msg = ev.get("message") or {}
            if msg.get("content"):
                out = think.feed(msg["content"])
                if out:
                    yield "text", out
            for tc in msg.get("tool_calls") or []:
                fn = tc.get("function") or {}
                args = fn.get("arguments")
                if isinstance(args, str):
                    try:
                        args = json.loads(args)
                    except ValueError:
                        args = {}
                yield "tool", {"id": "call_" + uuid.uuid4().hex[:8], "name": fn.get("name", ""),
                               "args": args if isinstance(args, dict) else {}}
            if ev.get("done"):
                usage = {"input": ev.get("prompt_eval_count") or 0, "output": ev.get("eval_count") or 0}
    finally:
        resp.close()
    rest = think.flush()
    if rest:
        yield "text", rest
    yield "usage", usage


def stream(provider, model, system, turns, tools=None, final=False):
    """Stream one model call. system is (static instructions, live part). See the module docstring."""
    if provider == "anthropic":
        return _stream_anthropic(model, system, turns, tools, final)
    if provider in ("openai", "openrouter"):
        return _stream_openai_compatible(provider, model, system, turns, tools, final)
    if provider == "ollama":
        return _stream_ollama(model, system, turns, tools, final)
    raise ValueError(provider)


# ---- Models and capabilities ---------------------------------------------------------------------
_cache_lock = threading.Lock()
_caps_cache = {}  # ollama model -> capabilities
_openrouter_cache = (0.0, None)  # (time, [model dicts])


def ollama_capabilities(model):
    """Capabilities Ollama reports for a model (for example tools, thinking); [] when unknown."""
    with _cache_lock:
        if model in _caps_cache:
            return _caps_cache[model]
    try:
        caps = ollama.call("/api/show", {"model": model}, timeout=5).get("capabilities") or []
    except (urllib.error.URLError, OSError, ValueError):
        return []
    with _cache_lock:
        _caps_cache[model] = caps
    return caps


def _openrouter_models():
    global _openrouter_cache
    with _cache_lock:
        ts, data = _openrouter_cache
        if data is not None and time.monotonic() - ts < 600:
            return data
    raw = _get_json(config.OPENROUTER_URL.rstrip("/") + "/models", timeout=10).get("data", [])
    data = [{"id": m["id"], "label": m.get("name") or m["id"],
             "tools": "tools" in (m.get("supported_parameters") or [])}
            for m in raw if m.get("id")]
    with _cache_lock:
        _openrouter_cache = (time.monotonic(), data)
    return data


def supports_tools(provider, model):
    """Whether this model can be trusted to call the lookup tools."""
    if not config.AI_TOOLS:
        return False
    if provider in ("anthropic", "openai"):
        return True
    if provider == "openrouter":
        try:
            return any(m["id"] == model and m["tools"] for m in _openrouter_models())
        except Exception:
            return False
    return "tools" in ollama_capabilities(model)


def list_models(provider):
    """(models, warning). Each model: {"id", "label", "tools"} plus "size_mb" for Ollama."""
    fallback = [{"id": m, "label": m, "tools": provider != "openrouter" or m == "openrouter/auto"}
                for m in FALLBACK_MODELS[provider]]
    try:
        if provider == "ollama":
            tags = ollama.call("/api/tags", timeout=3).get("models", [])
            out = []
            for m in tags:
                mid = m.get("name") or m.get("model")
                if mid:
                    out.append({"id": mid, "label": mid, "tools": "tools" in ollama_capabilities(mid),
                                "size_mb": round((m.get("size") or 0) / 1048576)})
            return out, None
        if provider == "openrouter":
            return _openrouter_models() or fallback, None
        if provider == "openai":
            data = _get_json(config.OPENAI_URL.rstrip("/") + "/models",
                             {"Authorization": f"Bearer {require_key('openai')}"})
            ids = sorted(m["id"] for m in data.get("data", [])
                         if re.match(r"^(gpt-|o\d|chatgpt-)", m.get("id", ""))
                         and not re.search(r"audio|realtime|transcribe|tts|image|embed|moderation|search",
                                           m["id"]))
            return [{"id": i, "label": i, "tools": True} for i in ids] or fallback, None
        if provider == "anthropic":
            data = _get_json(config.ANTHROPIC_URL.rstrip("/") + "/models?limit=100",
                             {"x-api-key": require_key("anthropic"),
                              "anthropic-version": config.ANTHROPIC_VERSION})
            out = [{"id": m["id"], "label": m.get("display_name") or m["id"], "tools": True}
                   for m in data.get("data", []) if m.get("id")]
            return out or fallback, None
    except MissingKey:
        return fallback, None
    except Exception as exc:  # network or auth problems: still offer the known models
        return fallback, f"Could not load the model list: {exc}"
    return fallback, None


# ---- Memory for local models ---------------------------------------------------------------------
def mem_available_mb():
    """MemAvailable from /proc/meminfo in MB, or None off Linux."""
    try:
        with open("/proc/meminfo", encoding="utf-8") as f:
            for line in f:
                if line.startswith("MemAvailable:"):
                    return int(line.split()[1]) // 1024
    except (OSError, ValueError, IndexError):
        pass
    return None


def ollama_need_mb(size_mb):
    """RAM a model needs once loaded: its weights plus about 20% and 400 MB for the context cache."""
    return round(size_mb * 1.2 + 400)


def memory_check(model):
    """None when the model fits, else {"need_mb", "available_mb"}. Counts other loaded models as
    free, because they are unloaded before a different model is loaded."""
    loaded = ollama.loaded() or []
    if any(m["name"] == model for m in loaded):
        return None
    available = mem_available_mb()
    if available is None:
        return None
    try:
        tags = ollama.call("/api/tags", timeout=3).get("models", [])
    except (urllib.error.URLError, OSError, ValueError):
        return None
    size = next((m.get("size") or 0 for m in tags if (m.get("name") or m.get("model")) == model), 0)
    need = ollama_need_mb(round(size / 1048576))
    free = available + sum(m["size_mb"] for m in loaded)
    return None if need <= free else {"need_mb": need, "available_mb": free}


def prepare_local(model):
    """Unload other local models first: an 8 GB board cannot hold two."""
    for m in ollama.loaded() or []:
        if m["name"] != model:
            try:
                ollama.unload(m["name"])
            except (urllib.error.URLError, OSError, ValueError):
                pass


def release_local_models():
    """Evict idle Ollama models from RAM (before a cloud call, or from the Unload button)."""
    return ollama.release_all()
