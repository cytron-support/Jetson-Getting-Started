"""Settings that change the Jetson itself. Every change needs the same access as the other controls."""
import datetime

from flask import Blueprint, Response, jsonify, request

from .. import admin, security
from ..security import control, control_all_methods

bp = Blueprint("admin", __name__)


def _body():
    body = request.get_json(silent=True)
    return body if isinstance(body, dict) else {}


def _reply(result):
    body, status = result
    return jsonify(body), status


@bp.route("/api/admin")
def api_admin():
    return jsonify(admin.status())


@bp.route("/api/admin/clocks", methods=["POST"])
@control
def api_clocks():
    on = _body().get("on")
    if not isinstance(on, bool):
        return jsonify({"error": "on must be true or false"}), 400
    return _reply(admin.set_clocks(on))


@bp.route("/api/admin/fan", methods=["POST"])
@control
def api_fan():
    return _reply(admin.set_fan_profile(_body().get("profile")))


@bp.route("/api/admin/swapfile", methods=["POST"])
@control
def api_swapfile():
    gb = _body().get("gb")
    if isinstance(gb, bool) or not isinstance(gb, int):
        return jsonify({"error": "gb must be a whole number"}), 400
    return _reply(admin.set_swapfile(gb))


@bp.route("/api/admin/boot", methods=["POST"])
@control
def api_boot():
    return _reply(admin.set_boot_mode(_body().get("mode")))


@bp.route("/api/admin/service", methods=["POST"])
@control
def api_service():
    body = _body()
    return _reply(admin.service_action(body.get("name"), body.get("action")))


@bp.route("/api/admin/hostname", methods=["POST"])
@control
def api_hostname():
    return _reply(admin.set_hostname(_body().get("name")))


@bp.route("/api/admin/system", methods=["POST"])
@control
def api_system():
    body = _body()
    if body.get("confirm") is not True:
        return jsonify({"error": "confirm must be true"}), 400
    return _reply(admin.system_action(body.get("action")))


@bp.route("/api/admin/token", methods=["POST"])
@control
def api_token():
    """New token. The answer carries it so the browser that asked can keep working."""
    token, err = security.regenerate_token()
    if err:
        return jsonify({"error": err}), 409
    return jsonify({"token": token})


@bp.route("/api/admin/bundle")
@control_all_methods
def api_bundle():
    name = "jetson-diagnostics-" + datetime.datetime.now().strftime("%Y%m%d-%H%M%S") + ".zip"
    return Response(admin.make_bundle(), mimetype="application/zip",
                    headers={"Content-Disposition": f'attachment; filename="{name}"', "Cache-Control": "no-store"})
