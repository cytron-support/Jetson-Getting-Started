"""Camera AI service (user systemd unit) and power mode (nvpmodel, through the root helper)."""
import os
import re
import subprocess

from . import config, helper, stress
from .util import read_file, run

# ---- Camera AI: start / stop / status via the user systemd unit ------------


def _user_systemctl(*args, timeout=15):
    env = dict(os.environ, XDG_RUNTIME_DIR=f"/run/user/{os.getuid()}")
    return subprocess.run(["systemctl", "--user", *args], capture_output=True, text=True,
                          timeout=timeout, env=env)


def camera_status():
    try:
        state = _user_systemctl("is-active", config.CAMERA_UNIT, timeout=5).stdout.strip()
    except (OSError, subprocess.TimeoutExpired):
        state = "unknown"
    try:
        enabled = _user_systemctl("is-enabled", config.CAMERA_UNIT, timeout=5).stdout.strip() == "enabled"
    except (OSError, subprocess.TimeoutExpired):
        enabled = False
    return {"state": state, "running": state in ("active", "activating"), "enabled": enabled}


def camera_action(action):
    """Start, stop, enable (start at boot) or disable the camera unit. Returns (body, http_status)."""
    try:
        proc = _user_systemctl(action, config.CAMERA_UNIT, timeout=30)
    except (OSError, subprocess.TimeoutExpired) as exc:
        return {"error": f"Could not {action} camera: {exc}"}, 500
    if proc.returncode != 0:
        message = (proc.stderr.strip().splitlines() or [f"{action} failed"])[-1]
        if action in ("enable", "disable") and "[Install]" in proc.stderr:
            message = f"{config.CAMERA_UNIT} has no [Install] section, so it cannot start at boot. Add WantedBy=default.target to it."
        return {"error": message}, 500
    return camera_status(), 200


# ---- Power mode (nvpmodel) --------------------------------------------------------------
# "normal" is the board default (25W, id 1); "maxn" is MAXN_SUPER (id 2). The full list of modes
# is read from /etc/nvpmodel.conf, so it follows whatever JetPack the Orin Nano runs.
POWER_MODES = {"normal": 1, "maxn": 2}


def power_modes():
    """[{id, name}] from /etc/nvpmodel.conf, or [] when the file is missing."""
    text = read_file(config.NVPMODEL_CONF)
    return [{"id": int(i), "name": n}
            for i, n in re.findall(r"<\s*POWER_MODEL\s+ID=(\d+)\s+NAME=([^\s>]+)\s*>", text)]


def power_status():
    out = run([config.NVPMODEL, "-q"], timeout=5)
    name, mode_id = "", None
    lines = out.splitlines()
    for n, line in enumerate(lines):
        if line.startswith("NV Power Mode:"):
            name = line.split(":", 1)[1].strip()
            if n + 1 < len(lines) and lines[n + 1].strip().isdigit():
                mode_id = int(lines[n + 1].strip())
    return {
        "mode_name": name,
        "mode_id": mode_id,
        "maxn": name == "MAXN_SUPER",
        "normal_name": "25W",
        "available": bool(name),
        "modes": power_modes() if name else [],
        "can_change": helper.installed(),
    }


def set_power_mode_id(mode_id):
    """Switch to a mode listed in nvpmodel.conf, through the root helper. Returns (body, http_status)."""
    modes = {m["id"]: m["name"] for m in power_modes()}
    if mode_id not in modes:
        return {"error": "That power mode is not available on this board"}, 400
    if modes[mode_id].upper().startswith("MAXN") and stress.status()["active"]:
        return {"error": f"Stop the stress test before switching to {modes[mode_id]}"}, 409
    ok, text = helper.run_helper("power", mode_id, timeout=30)
    if not ok:
        return {"error": text}, 500
    return power_status(), 200


def set_power_mode(mode):
    """Switch between the two quick modes, "normal" (25W) and "maxn" (MAXN_SUPER)."""
    return set_power_mode_id(POWER_MODES[mode])
