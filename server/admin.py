"""Jetson Orin Nano settings that change the device: clocks, fan, swap, boot mode, services, name.

Reading is done here as the normal user. Changing goes through the root helper (server/helper.py)
with fixed arguments. Readers never raise: a missing file or tool gives an empty or "unavailable"
answer.
"""
import glob
import io
import json
import platform
import re
import shutil
import socket
import threading
import zipfile
from datetime import datetime

from . import config, device, helper, prefs, stress, telemetry
from .util import log_snapshot, nv_tegra_release, read_file, run

# ---- Max clocks (jetson_clocks) ---------------------------------------------------------------
_CPU0 = "/sys/devices/system/cpu/cpu0/cpufreq/"


def clocks_status():
    """On when the CPU's lowest allowed clock equals its highest, which is what jetson_clocks sets."""
    low = read_file(_CPU0 + "scaling_min_freq")
    high = read_file(_CPU0 + "scaling_max_freq")
    if not (low.isdigit() and high.isdigit()):
        return {"available": False, "on": False, "cpu_min_mhz": None, "cpu_max_mhz": None}
    return {"available": bool(shutil.which("jetson_clocks")), "on": low == high,
            "cpu_min_mhz": round(int(low) / 1000), "cpu_max_mhz": round(int(high) / 1000)}


def set_clocks(on):
    ok, text = helper.run_helper("clocks", "on" if on else "off")
    return ({"error": text}, 500) if not ok else (clocks_status(), 200)


# ---- Fan profile (nvfancontrol) ----------------------------------------------------------------
def fan_status():
    text = read_file(config.FAN_CONF)
    profiles = re.findall(r"^\s*FAN_PROFILE\s+([A-Za-z0-9_-]+)", text, re.M)
    current = re.search(r"^\s*FAN_DEFAULT_PROFILE\s+([A-Za-z0-9_-]+)", text, re.M)
    return {"available": bool(profiles), "profiles": profiles,
            "current": current.group(1) if current else None,
            "service": run(["systemctl", "is-active", "nvfancontrol"], timeout=3) or "unknown"}


def set_fan_profile(name):
    if name not in fan_status()["profiles"]:
        return {"error": "That fan profile is not available on this board"}, 400
    ok, text = helper.run_helper("fan", name)
    return ({"error": text}, 500) if not ok else (fan_status(), 200)


# ---- Swap --------------------------------------------------------------------------------------
SWAPFILE = "/swapfile"
SWAPFILE_SIZES_GB = (0, 2, 4, 8, 16)


def swap_status():
    devices = []
    for line in read_file("/proc/swaps").splitlines()[1:]:
        parts = line.split()
        if len(parts) < 4 or not (parts[2].isdigit() and parts[3].isdigit()):
            continue
        name = parts[0]
        kind = "zram" if "zram" in name else "file" if parts[1] == "file" else "partition"
        devices.append({"name": name, "kind": kind,
                        "size_mb": round(int(parts[2]) / 1024), "used_mb": round(int(parts[3]) / 1024)})
    try:
        free_gb = round(shutil.disk_usage("/").free / 1024 ** 3, 1)
    except OSError:
        free_gb = None
    file_mb = next((d["size_mb"] for d in devices if d["name"] == SWAPFILE), 0)
    return {"devices": devices, "swapfile_gb": round(file_mb / 1024), "sizes_gb": list(SWAPFILE_SIZES_GB),
            "disk_free_gb": free_gb}


def set_swapfile(gb):
    if gb not in SWAPFILE_SIZES_GB:
        return {"error": "Swap file size must be one of " + ", ".join(map(str, SWAPFILE_SIZES_GB)) + " GB"}, 400
    free = swap_status()["disk_free_gb"]
    if gb and free is not None and free < gb + 5:
        return {"error": f"Not enough free disk space: a {gb} GB swap file needs {gb + 5} GB free, "
                         f"{free} GB is free"}, 409
    ok, text = helper.run_helper("swapfile", gb, timeout=300)
    return ({"error": text}, 500) if not ok else (swap_status(), 200)


# ---- Boot mode ---------------------------------------------------------------------------------
def boot_status():
    target = run(["systemctl", "get-default"], timeout=3)
    return {"mode": "desktop" if target == "graphical.target" else
            "headless" if target == "multi-user.target" else None,
            "target": target or None,
            "running_desktop": run(["systemctl", "is-active", "gdm3"], timeout=3) == "active"
            or run(["systemctl", "is-active", "gdm"], timeout=3) == "active"}


def set_boot_mode(mode):
    if mode not in ("desktop", "headless"):
        return {"error": "mode must be desktop or headless"}, 400
    ok, text = helper.run_helper("boot", mode)
    return ({"error": text}, 500) if not ok else (boot_status(), 200)


# ---- Services ----------------------------------------------------------------------------------
SERVICES = {
    "ollama": {"label": "Ollama", "note": "Runs local AI models.", "restart": True},
    "docker": {"label": "Docker", "note": "Containers, including NVIDIA's AI images.", "restart": True},
    "ssh": {"label": "SSH", "note": "Remote terminal access.", "restart": False},
}


def service_status():
    out = []
    for name, meta in SERVICES.items():
        unit = name + ".service"
        installed = bool(run(["systemctl", "list-unit-files", unit, "--no-legend"], timeout=3))
        out.append({"id": name, **meta, "installed": installed,
                    "enabled": installed and run(["systemctl", "is-enabled", unit], timeout=3).startswith("enabled"),
                    "active": installed and run(["systemctl", "is-active", unit], timeout=3) == "active"})
    return out


def service_action(name, action):
    meta = SERVICES.get(name)
    if meta is None or action not in ("enable", "disable", "restart"):
        return {"error": "Unknown service or action"}, 400
    if action == "restart" and not meta["restart"]:
        return {"error": f"{meta['label']} cannot be restarted from the dashboard"}, 400
    ok, text = helper.run_helper("service", action, name)
    return ({"error": text}, 500) if not ok else ({"services": service_status()}, 200)


# ---- Device name -------------------------------------------------------------------------------
_HOSTNAME = re.compile(r"^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$")


def hostname_status():
    return {"name": socket.gethostname().split(".")[0]}


def set_hostname(name):
    name = (name or "").strip().lower() if isinstance(name, str) else ""
    if not _HOSTNAME.match(name):
        return {"error": "Use 1 to 32 letters, digits or hyphens, not starting or ending with a hyphen"}, 400
    ok, text = helper.run_helper("hostname", name)
    return ({"error": text}, 500) if not ok else (hostname_status(), 200)


# ---- Reboot, shut down, restart the dashboard --------------------------------------------------
SYSTEM_ACTIONS = ("reboot", "shutdown", "restart-dashboard")


def system_action(action, delay=2.0):
    """Do it a moment later so this request can still be answered. Returns (body, http_status)."""
    if action not in SYSTEM_ACTIONS:
        return {"error": "action must be reboot, shutdown or restart-dashboard"}, 400
    if not helper.installed():
        return {"error": helper.NOT_INSTALLED}, 500
    stress.stop_all()

    def go():
        helper.run_helper("system", action, timeout=30)

    timer = threading.Timer(delay, go)
    timer.daemon = True
    timer.start()
    return {"ok": True, "action": action}, 200


# ---- Everything the Settings page shows at once -------------------------------------------------
def status():
    return {"helper": helper.installed(), "clocks": clocks_status(), "fan": fan_status(),
            "swap": swap_status(), "boot": boot_status(), "services": service_status(),
            "hostname": hostname_status()}


# ---- Diagnostic bundle -------------------------------------------------------------------------
_COMMANDS = {
    "nvpmodel.txt": ["nvpmodel", "-q"],
    "failed-services.txt": ["systemctl", "--failed", "--no-pager"],
    "disk.txt": ["df", "-h"],
    "memory.txt": ["free", "-m"],
    "block-devices.txt": ["lsblk"],
    "usb.txt": ["lsusb"],
    "network.txt": ["ip", "-br", "addr"],
    "journal-warnings.txt": ["journalctl", "-b", "-p", "warning", "--no-pager", "-n", "300"],
    "kernel.txt": ["uname", "-a"],
}


def make_bundle():
    """A zip of readings, versions and logs for support. Never includes the token or API keys."""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        def put(name, value):
            z.writestr(name, value if isinstance(value, str) else json.dumps(value, indent=2, default=str))

        put("README.txt", "Jetson dashboard diagnostic bundle, made " + datetime.now().isoformat(timespec="seconds")
            + "\nIt holds readings, versions and system logs. It does not hold the dashboard token or API keys.\n")
        put("about.json", {"python": platform.python_version(), "l4t": nv_tegra_release(),
                           "model": read_file("/proc/device-tree/model").replace("\x00", "")})
        for name, fn in (("stats.json", telemetry.snapshot), ("device.json", device.device_info),
                         ("admin.json", status)):
            try:
                put(name, fn())
            except Exception as exc:  # one failing reader must not lose the whole bundle
                put(name, {"error": str(exc)})
        put("settings.json", prefs.get())
        failed, errors = log_snapshot()
        put("log-summary.json", {"failed": failed, "errors": errors})
        for name, cmd in _COMMANDS.items():
            put(name, run(cmd, timeout=8) or "(no output)")
        ok, text = helper.run_helper("dmesg", timeout=15)
        put("dmesg.txt", text if ok else "(needs the admin helper: " + text + ")")
        for path in sorted(glob.glob("/etc/nv_tegra_release")):
            put("nv_tegra_release.txt", read_file(path))
    return buf.getvalue()
