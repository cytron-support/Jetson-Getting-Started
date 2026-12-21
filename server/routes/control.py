"""State-changing device routes: stress test, Free memory, camera service, power mode."""
from flask import Blueprint, jsonify, request

from .. import config, devices, prefs, ram, stress
from ..security import control

bp = Blueprint("control", __name__)


def _body():
    body = request.get_json(silent=True)
    return body if isinstance(body, dict) else None


@bp.route("/api/stress", methods=["GET", "POST"])
@control
def api_stress():
    if request.method == "GET":
        return jsonify(stress.status())
    body = _body()
    if body is None:
        return jsonify({"error": "Request body must be a JSON object"}), 400
    action = body.get("action")
    if action == "stop":
        stress.stop_all()
    elif action == "start":
        mode = body.get("mode", "both")
        if mode not in ("cpu", "gpu", "both"):
            return jsonify({"error": "mode must be cpu, gpu or both"}), 400
        try:
            seconds = int(body.get("seconds", config.STRESS_DEFAULT_SECONDS))
        except (TypeError, ValueError):
            return jsonify({"error": "seconds must be an integer"}), 400
        seconds = max(10, min(seconds, prefs.stress_limit("max_seconds")))
        err = stress.start(mode, seconds)
        if err:
            return jsonify({"error": err, **stress.status()}), 409
    else:
        return jsonify({"error": "action must be start or stop"}), 400
    return jsonify(stress.status())


@bp.route("/api/ram", methods=["GET", "POST"])
@control
def api_ram():
    if request.method == "GET":
        return jsonify(ram.status())
    body = _body()
    if body is None or body.get("action") != "clear":
        return jsonify({"error": 'Body must be {"action": "clear"}'}), 400
    want_models = body.get("models", True)
    want_tasks = body.get("tasks", [])
    if not isinstance(want_models, bool) or not isinstance(want_tasks, list) \
            or any(t not in ram.RAM_TASKS for t in want_tasks):
        return jsonify({"error": "models must be a boolean and tasks a list of known task ids"}), 400
    result, status = ram.clear(want_models, want_tasks)
    return jsonify(result), status


@bp.route("/api/camera", methods=["GET", "POST"])
@control
def api_camera():
    if request.method == "GET":
        return jsonify(devices.camera_status())
    body = _body()
    action = body.get("action") if body else None
    if action not in ("start", "stop", "enable", "disable"):
        return jsonify({"error": 'action must be "start", "stop", "enable" or "disable"'}), 400
    result, status = devices.camera_action(action)
    return jsonify(result), status


@bp.route("/api/power", methods=["GET", "POST"])
@control
def api_power():
    if request.method == "GET":
        return jsonify(devices.power_status())
    body = _body()
    if body and "mode_id" in body:
        mode_id = body["mode_id"]
        if isinstance(mode_id, bool) or not isinstance(mode_id, int):
            return jsonify({"error": "mode_id must be a whole number"}), 400
        result, status = devices.set_power_mode_id(mode_id)
        return jsonify(result), status
    mode = body.get("mode") if body else None
    if mode not in devices.POWER_MODES:
        return jsonify({"error": 'mode must be "normal" or "maxn", or give a mode_id'}), 400
    result, status = devices.set_power_mode(mode)
    return jsonify(result), status
