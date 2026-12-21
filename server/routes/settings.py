"""Settings saved from the Settings page: GET to read, POST to change, DELETE to reset."""
from flask import Blueprint, jsonify, request

from .. import config, prefs, ram
from ..security import control

bp = Blueprint("settings", __name__)


def _with_bounds(settings):
    """What the page needs to draw the controls: the saved values, the limits and the env defaults."""
    return {
        **settings,
        "bounds": {k: {"min": lo, "max": hi, "int": kind is int}
                   for k, (kind, lo, hi) in prefs._NUMBERS["stress"].items()},
        "env_defaults": {"max_temp": config.STRESS_MAX_TEMP, "max_seconds": config.STRESS_MAX_SECONDS,
                         "cooldown_seconds": config.STRESS_COOLDOWN_SECONDS,
                         "max_oc_events": config.STRESS_MAX_OC_EVENTS},
        "ram_tasks": [{"id": tid, "label": t["label"], "note": t["note"],
                       "default": ram._is_default(tid)} for tid, t in ram.RAM_TASKS.items()],
    }


@bp.route("/api/settings", methods=["GET", "POST", "DELETE"])
@control
def api_settings():
    if request.method == "GET":
        return jsonify(_with_bounds(prefs.get()))
    if request.method == "DELETE":
        settings, err = prefs.reset()
    else:
        body = request.get_json(silent=True)
        settings, err = prefs.update(body, known_tasks=ram.RAM_TASKS)
    if err:
        return jsonify({"error": err}), 400 if request.method == "POST" else 500
    return jsonify(_with_bounds(settings))
