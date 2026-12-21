"""Settings chosen in the dashboard, kept in CONFIG_DIR/settings.json (mode 0600).

Environment variables in config.py stay the defaults. A value saved here wins over them, and
removing it (reset) falls back to the environment again. Every value is range-checked on the way
in, so a bad file or request can never put a limit outside what is safe.
"""
import json
import os
import tempfile
import threading

from . import config

_lock = threading.Lock()

# group -> key -> (kind, low, high). Defaults come from config at read time.
_NUMBERS = {
    "stress": {
        "max_temp": (float, 50, 95),
        "max_seconds": (int, 30, 3600),
        "cooldown_seconds": (int, 0, 3600),
        "max_oc_events": (int, 1, 100),
    },
}


def _defaults():
    return {
        "stress": {
            "max_temp": config.STRESS_MAX_TEMP,
            "max_seconds": config.STRESS_MAX_SECONDS,
            "cooldown_seconds": config.STRESS_COOLDOWN_SECONDS,
            "max_oc_events": config.STRESS_MAX_OC_EVENTS,
        },
        # models: unload Ollama models by default. tasks: ids ticked by default, None = each task's own default.
        "ram": {"models": True, "tasks": None},
    }


def _read():
    try:
        with open(config.SETTINGS_FILE, encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def _write(data):
    directory = os.path.dirname(config.SETTINGS_FILE)
    os.makedirs(directory, mode=0o700, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=directory, prefix=".settings-")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2, sort_keys=True)
        os.chmod(tmp, 0o600)
        os.replace(tmp, config.SETTINGS_FILE)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


def _clean_number(value, kind, low, high):
    if isinstance(value, bool):
        return None
    try:
        number = kind(value)
    except (TypeError, ValueError):
        return None
    return number if low <= number <= high else None


def get():
    """All settings with saved values merged over the defaults. Invalid saved values are ignored."""
    merged = _defaults()
    saved = _read()
    for group, keys in _NUMBERS.items():
        mine = saved.get(group) if isinstance(saved.get(group), dict) else {}
        for key, (kind, low, high) in keys.items():
            if key in mine:
                value = _clean_number(mine[key], kind, low, high)
                if value is not None:
                    merged[group][key] = value
    ram = saved.get("ram") if isinstance(saved.get("ram"), dict) else {}
    if isinstance(ram.get("models"), bool):
        merged["ram"]["models"] = ram["models"]
    if isinstance(ram.get("tasks"), list) and all(isinstance(t, str) for t in ram["tasks"]):
        merged["ram"]["tasks"] = ram["tasks"]
    return merged


def update(patch, known_tasks=()):
    """Validate and save a partial change. Returns (settings, None) or (None, error message).

    `null` for a number resets it to the default; `null` for ram.tasks resets it to each task's own.
    """
    if not isinstance(patch, dict):
        return None, "Body must be a JSON object"
    with _lock:
        saved = _read()
        for group, values in patch.items():
            if group not in ("stress", "ram") or not isinstance(values, dict):
                return None, f"Unknown setting group: {group}"
            mine = saved.setdefault(group, {}) if isinstance(saved.get(group, {}), dict) else {}
            saved[group] = mine
            for key, value in values.items():
                if group == "stress" and key in _NUMBERS["stress"]:
                    if value is None:
                        mine.pop(key, None)
                        continue
                    kind, low, high = _NUMBERS["stress"][key]
                    number = _clean_number(value, kind, low, high)
                    if number is None:
                        return None, f"stress.{key} must be a number from {low} to {high}"
                    mine[key] = number
                elif group == "ram" and key == "models":
                    if not isinstance(value, bool):
                        return None, "ram.models must be true or false"
                    mine[key] = value
                elif group == "ram" and key == "tasks":
                    if value is None:
                        mine.pop(key, None)
                    elif isinstance(value, list) and all(t in known_tasks for t in value):
                        mine[key] = list(dict.fromkeys(value))
                    else:
                        return None, "ram.tasks must be a list of known task ids"
                else:
                    return None, f"Unknown setting: {group}.{key}"
        try:
            _write(saved)
        except OSError as exc:
            return None, f"Could not save settings: {exc}"
    return get(), None


def reset():
    """Forget every saved choice."""
    with _lock:
        try:
            os.unlink(config.SETTINGS_FILE)
        except FileNotFoundError:
            pass
        except OSError as exc:
            return None, f"Could not reset settings: {exc}"
    return get(), None


# ---- Shortcuts for the code that uses the limits ------------------------------------------------
def stress_limit(key):
    return get()["stress"][key]
