"""Read-only routes: telemetry, system scan, carrier-board diagnosis, access check."""
import os
import shutil

from flask import Blueprint, jsonify

from .. import device, diagnosis, telemetry
from ..security import control_allowed, is_local_request
from ..util import log_snapshot, nv_tegra_release

bp = Blueprint("system", __name__)


@bp.route("/api/stats")
def api_stats():
    return jsonify(telemetry.snapshot())


@bp.route("/api/device")
def api_device():
    return jsonify(device.device_info())


@bp.route("/api/scan", methods=["GET"])
def api_scan():
    failed, errors = log_snapshot()
    s = telemetry.snapshot()
    return jsonify({
        "failed": failed,
        "errors": errors,
        "jetpack": nv_tegra_release() or "not found",
        "cuda": os.path.exists("/usr/local/cuda") or bool(shutil.which("nvcc")),
        "usb": s["usb"],
        "eth": s["eth"],
        "dp": s["dp"],
        "gpio": s["gpio"],
    })


@bp.route("/api/pcb", methods=["GET", "POST"])
def api_pcb():
    try:
        return jsonify(diagnosis.pcb_report())
    except Exception as e:
        return jsonify({"error": f"PCB diagnosis failed: {e}"}), 500


@bp.route("/api/auth")
def api_auth():
    """Whether this browser may use the controls: on this machine, or with a valid token."""
    return jsonify({"authorized": control_allowed(), "local": is_local_request()})
