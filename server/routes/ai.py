"""Assistant routes: providers, models, API keys, unloading the local model, and the chat stream."""
import json
import logging

from flask import Blueprint, Response, jsonify, request

from .. import config, ollama
from ..ai import assistant, keys, providers
from ..ai.keys import MissingKey
from ..security import control

bp = Blueprint("ai", __name__)
log = logging.getLogger(__name__)

ALLOWED_ROLES = ("user", "assistant")
FOCUS_KINDS = ("part", "finding")
# Conversation sent to the model: a local model gets less, so it stays quick on 8 GB.
HISTORY = {True: (20, 24000), False: (6, 6000)}  # cloud?: (messages, characters)


@bp.route("/api/ai/providers")
def api_ai_providers():
    out = []
    for pid, p in providers.PROVIDERS.items():
        item = {"id": pid, "label": p["label"], "cloud": p["cloud"], "needs_key": p["needs_key"],
                "configured": True, "key_source": None, "key_hint": None, "available": True,
                "detail": "", "default_model": providers.default_model(pid)}
        if p["needs_key"]:
            key, source = keys.get_api_key(pid)
            item.update(configured=bool(key), key_source=source,
                        key_hint=("…" + key[-4:]) if key and source == "saved" else None)
        if p["cloud"]:
            item["available"] = providers.internet_ok(pid)
            item["detail"] = "" if item["available"] else "No internet connection"
        else:
            item["available"] = ollama.loaded() is not None
            item["detail"] = "" if item["available"] else "Ollama is not running"
        out.append(item)
    default = providers.default_provider()
    return jsonify({"providers": out,
                    "default": {"provider": default, "model": providers.default_model(default)}})


@bp.route("/api/ai/models")
def api_ai_models():
    provider = request.args.get("provider", "")
    if provider not in providers.PROVIDERS:
        return jsonify({"error": "Unknown provider"}), 400
    models, warning = providers.list_models(provider)
    body = {"provider": provider, "models": models, "warning": warning}
    if provider == "ollama":
        for m in models:
            m["need_mb"] = providers.ollama_need_mb(m.get("size_mb") or 0)
        body["available_mb"] = providers.mem_available_mb()
        body["loaded"] = ollama.loaded() or []
    return jsonify(body)


@bp.route("/api/ai/release-local", methods=["POST"])
@control
def api_ai_release_local():
    freed = providers.release_local_models()
    return jsonify({"freed": freed, "freed_mb": sum(m["size_mb"] for m in freed)})


@bp.route("/api/ai/key", methods=["POST", "DELETE"])
@control
def api_ai_key():
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify({"error": "Request body must be a JSON object"}), 400
    provider = body.get("provider")
    if provider not in keys.KEY_ENV:
        return jsonify({"error": "That provider does not use an API key"}), 400
    if request.method == "DELETE":
        keys.set_api_key(provider, "")
        return jsonify({"ok": True})
    key = body.get("key")
    if not isinstance(key, str) or not keys.KEY_RE.match(key.strip()):
        return jsonify({"error": "That does not look like an API key"}), 400
    keys.set_api_key(provider, key.strip())
    return jsonify({"ok": True})


def _bad(message, status=400, **extra):
    return jsonify({"error": message, **extra}), status


def _read_request(body):
    """(provider, model, history, focus, error response)."""
    provider = body.get("provider") or providers.default_provider()
    if provider not in providers.PROVIDERS:
        return None, None, None, None, _bad(f"Unknown provider {provider!r}")
    model = body.get("model") or providers.default_model(provider)
    if not isinstance(model, str) or not providers.MODEL_RE.match(model):
        return None, None, None, None, _bad("Invalid model name")

    history = body.get("messages")
    if not isinstance(history, list) or not history:
        return None, None, None, None, _bad("Messages must be a non-empty array")
    for m in history:
        if not isinstance(m, dict) or not isinstance(m.get("role"), str) or not isinstance(m.get("content"), str):
            return None, None, None, None, _bad("Each message must have string role and content fields")
        if m["role"] not in ALLOWED_ROLES:
            return None, None, None, None, _bad("Message role must be 'user' or 'assistant'")
        if len(m["content"]) > config.MAX_MESSAGE_CHARS:
            return None, None, None, None, _bad(f"Message content exceeds {config.MAX_MESSAGE_CHARS} characters")
    if history[-1]["role"] != "user" or not history[-1]["content"].strip():
        return None, None, None, None, _bad("The last message must be a question from the user")

    focus = body.get("focus")
    if focus is not None:
        if not (isinstance(focus, dict) and focus.get("kind") in FOCUS_KINDS
                and isinstance(focus.get("label"), str) and isinstance(focus.get("detail", ""), str)):
            return None, None, None, None, _bad("Invalid focus")
        focus = {"label": focus["label"][:120], "detail": focus.get("detail", "")[:600]}
    return provider, model, _trim(history, providers.PROVIDERS[provider]["cloud"]), focus, None


def _trim(history, cloud):
    """The most recent messages that fit, starting with a user message."""
    count, chars = HISTORY[cloud]
    kept, total = [], 0
    for m in reversed(history[-count:]):
        total += len(m["content"])
        if kept and total > chars:
            break
        kept.append({"role": m["role"], "content": m["content"]})
    kept.reverse()
    while len(kept) > 1 and kept[0]["role"] != "user":
        kept.pop(0)
    return kept


def _sse(event):
    return f"data: {json.dumps(event, separators=(',', ':'))}\n\n"


@bp.route("/api/assistant/chat", methods=["POST"])
@control
def api_assistant_chat():
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return _bad("Request body must be a JSON object")
    provider, model, history, focus, bad = _read_request(body)
    if bad:
        return bad
    cloud = providers.PROVIDERS[provider]["cloud"]

    # Problems found before streaming get a plain JSON answer the browser can act on.
    if providers.PROVIDERS[provider]["needs_key"]:
        try:
            keys.require_key(provider)
        except MissingKey as exc:
            return _bad(str(exc), 401, needs_key=True, provider=provider)
    if cloud:
        providers.release_local_models()  # the local model is idle now; give its RAM back
    else:
        if ollama.loaded() is None:
            return _bad("Ollama is not running on this Jetson. Start it with `sudo systemctl start ollama`.",
                        503, provider=provider)
        short = providers.memory_check(model)
        if short and body.get("confirm_memory") is not True:
            return _bad("Not enough free memory to load this model.", 409, low_memory=True, **short)
        providers.prepare_local(model)

    def events():
        try:
            for event in assistant.answer(provider, model, history, focus):
                yield _sse(event)
        except providers.ProviderError as exc:
            yield _sse({"type": "error", "message": str(exc), "kind": exc.kind, "provider": provider,
                        "cloud": cloud})
        except MissingKey as exc:
            yield _sse({"type": "error", "message": str(exc), "kind": "auth", "provider": provider,
                        "cloud": cloud})
        except Exception as exc:  # never leave the browser waiting on a broken stream
            log.exception("Assistant answer failed")
            yield _sse({"type": "error", "message": f"The assistant failed: {exc}", "kind": "other",
                        "provider": provider, "cloud": cloud})

    return Response(events(), mimetype="text/event-stream", headers={
        "Cache-Control": "no-cache",
        "X-Accel-Buffering": "no",  # nginx: pass each event on at once
    })
