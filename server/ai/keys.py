"""Cloud API keys saved from the dashboard: one JSON file, mode 0600, never sent back to the browser."""
import json
import os
import re
import threading

from .. import config

KEY_ENV = {"anthropic": "ANTHROPIC_API_KEY", "openai": "OPENAI_API_KEY", "openrouter": "OPENROUTER_API_KEY"}
KEY_RE = re.compile(r"^[\x21-\x7e]{8,512}$")  # printable, no whitespace
_keys_lock = threading.Lock()


def _load_keys():
    try:
        with open(config.AI_KEYS_FILE, encoding="utf-8") as f:
            data = json.load(f)
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def set_api_key(provider, key):
    """Persist (or, with an empty key, remove) a provider's API key. File is mode 0600."""
    with _keys_lock:
        keys = _load_keys()
        if key:
            keys[provider] = key
        else:
            keys.pop(provider, None)
        os.makedirs(os.path.dirname(config.AI_KEYS_FILE), mode=0o700, exist_ok=True)
        tmp = config.AI_KEYS_FILE + ".tmp"
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(keys, f)
        os.replace(tmp, config.AI_KEYS_FILE)


def get_api_key(provider):
    """(key, source) where source is 'saved', 'env' or None. Saved keys win over the environment."""
    saved = _load_keys().get(provider)
    if isinstance(saved, str) and saved:
        return saved, "saved"
    env = os.getenv(KEY_ENV.get(provider, ""), "")
    return (env, "env") if env else ("", None)


def require_key(provider):
    key, _ = get_api_key(provider)
    if not key:
        raise MissingKey(provider)
    return key


class MissingKey(RuntimeError):
    def __init__(self, provider):
        super().__init__(f"{provider} needs an API key. Add one in the assistant settings.")
        self.provider = provider
