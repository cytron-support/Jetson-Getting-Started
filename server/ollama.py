"""Talk to the local Ollama server: list loaded models and evict them from RAM."""
import json
import urllib.error
import urllib.request

from . import config


def call(path, payload=None, timeout=10):
    data = json.dumps(payload).encode() if payload is not None else None
    req = urllib.request.Request(
        config.OLLAMA_API + path, data=data, headers={"Content-Type": "application/json"}
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode() or "{}")


def loaded():
    """Models currently resident in memory, or None if Ollama is unreachable."""
    try:
        models = call("/api/ps", timeout=3).get("models", [])
    except (urllib.error.URLError, OSError, ValueError):
        return None
    return [
        {"name": m.get("name") or m.get("model"), "size_mb": round(m.get("size", 0) / 1048576)}
        for m in models
    ]


def unload(name):
    """Ask Ollama to evict one model from memory now (keep_alive=0)."""
    call("/api/generate", {"model": name, "keep_alive": 0}, timeout=15)


def release_all():
    """Best-effort: evict every model Ollama holds in RAM. Returns [{'name', 'size_mb'}] freed."""
    freed = []
    for m in loaded() or []:
        try:
            unload(m["name"])
            freed.append(m)
        except (urllib.error.URLError, OSError, ValueError):
            pass
    return freed
