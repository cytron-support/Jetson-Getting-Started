"""Read-only lookups the assistant can make, and the data source behind them.

The model asks for a lookup by name; run() answers with a short label for the "Checked" line
and compact JSON for the model. Nothing here changes the board. suggest_action only puts a
button in the reply, which goes through the dashboard's own confirmation dialog.

LiveSource reads this Jetson. The evaluation set (server/ai/eval.py) swaps in fixed data.
"""
import json
import re

from .. import devices, diagnosis, stress, telemetry
from ..util import kernel_log, log_snapshot
from ..util import run as run_cmd

AREAS = ["overview", "cpu", "gpu", "memory", "storage", "thermal", "power", "usb", "ethernet",
         "displayport", "processes", "device"]
ACTIONS = {
    "free_memory": "Free memory",
    "power_25w": "Switch to 25W mode",
    "run_diagnosis": "Run diagnosis",
    "stop_stress_test": "Stop the stress test",
}
UNIT_RE = re.compile(r"^[A-Za-z0-9@._:\\-]{1,80}$")
LEVELS = {"error": "3", "warning": "4", "info": "6"}

_NO_ARGS = {"type": "object", "properties": {}}

TOOLS = [
    {
        "name": "get_readings",
        "description": "Live readings for one area of this Jetson. overview is a short summary of all "
                       "areas; the others give full detail (thermal includes the fan).",
        "parameters": {"type": "object", "properties": {"area": {"type": "string", "enum": AREAS}},
                       "required": ["area"]},
    },
    {
        "name": "get_logs",
        "description": "Recent systemd journal lines from this boot, newest last. Optionally for one "
                       "service (for example nvfancontrol.service or ollama.service).",
        "parameters": {"type": "object", "properties": {
            "service": {"type": "string", "description": "systemd unit name; leave out for all"},
            "level": {"type": "string", "enum": list(LEVELS), "description": "lowest level shown"},
            "lines": {"type": "integer", "minimum": 1, "maximum": 40},
        }},
    },
    {
        "name": "list_failed_services",
        "description": "systemd services that have failed on this boot.",
        "parameters": _NO_ARGS,
    },
    {
        "name": "get_kernel_messages",
        "description": "Recent kernel log lines from this boot, optionally only lines containing a word "
                       "(for example usb, nvme, pcie, i2c, throttl).",
        "parameters": {"type": "object", "properties": {"contains": {"type": "string"}}},
    },
    {
        "name": "run_board_check",
        "description": "Run the carrier-board checks: board identity, power rails, thermal zones, PCIe "
                       "links, NVMe, I2C, connectors, over-current events and kernel hardware faults.",
        "parameters": _NO_ARGS,
    },
    {
        "name": "get_gpio_pins",
        "description": "State of the 40-pin expansion header (J12): every pin with its function and "
                       "whether it is in use.",
        "parameters": _NO_ARGS,
    },
    {
        "name": "suggest_action",
        "description": "Offer the user a button for a dashboard action that would help. You cannot "
                       "run it yourself; the user confirms it. Use at most once per answer.",
        "parameters": {"type": "object", "properties": {
            "action": {"type": "string", "enum": list(ACTIONS)},
            "reason": {"type": "string", "description": "one short sentence"},
        }, "required": ["action"]},
    },
]


class LiveSource:
    """This Jetson's own data."""

    def snapshot(self):
        return telemetry.snapshot()

    def journal(self, service, level, lines):
        cmd = ["journalctl", "-b", "--no-pager", "-o", "short", "-p", LEVELS.get(level, "4"),
               "-n", str(lines)]
        if service:
            cmd += ["-u", service]
        return run_cmd(cmd, timeout=4).splitlines()

    def failed_services(self):
        return log_snapshot()[0]

    def kernel(self):
        return kernel_log().splitlines()

    def board_check(self):
        return diagnosis.pcb_report()

    def power_mode(self):
        try:
            return devices.power_status().get("mode_name") or None
        except Exception:
            return None

    def stress(self):
        try:
            return stress.status()
        except Exception:
            return None


def _pick(s, *keys):
    return {k: s.get(k) for k in keys}


def readings(src, area):
    """One area of the snapshot, as a dict."""
    s = src.snapshot()
    if area == "overview":
        from .context import summary  # noqa: PLC0415 (circular import)
        return {"summary": summary(s, src)}
    if area == "cpu":
        return _pick(s, "cpu", "cores", "freq", "tcpu")
    if area == "gpu":
        return _pick(s, "gpu", "tgpu")
    if area == "memory":
        return _pick(s, "mem", "mem_total_mb", "swap")
    if area == "storage":
        return _pick(s, "disk", "disk_free_gb")
    if area == "thermal":
        return _pick(s, "temps", "tmax", "tcpu", "tgpu", "rpm", "pwm")
    if area == "power":
        out = _pick(s, "pwr", "rails")
        out["power_mode"] = src.power_mode()
        return out
    if area == "usb":
        return {"usb": s.get("usb")}
    if area == "ethernet":
        return {"ethernet": s.get("eth")}
    if area == "displayport":
        return {"displayport": s.get("dp")}
    if area == "processes":
        return {"top_processes": s.get("procs")}
    if area == "device":
        return {"device": s.get("info"), "uptime_s": s.get("uptime")}
    raise ValueError(f"Unknown area {area!r}")


def run(src, name, args, limit=4000):
    """Answer one lookup. Returns (label, content, suggestion or None).

    A bad request returns an explanation the model can read, never an exception.
    """
    args = args if isinstance(args, dict) else {}
    try:
        if name == "get_readings":
            area = args.get("area") if args.get("area") in AREAS else "overview"
            return f"Readings: {area}", _clip(readings(src, area), limit), None
        if name == "get_logs":
            service = str(args.get("service") or "").strip()
            if service and not UNIT_RE.match(service):
                return "Journal", "Invalid service name.", None
            if service and "." not in service:
                service += ".service"
            level = args.get("level") if args.get("level") in LEVELS else "warning"
            n = args.get("lines") if isinstance(args.get("lines"), int) else 20
            lines = src.journal(service, level, max(1, min(n, 40)))
            where = service or "all services"
            label = f"Journal: {where}, {len(lines)} line{'s' if len(lines) != 1 else ''}"
            return label, _clip({"service": where, "level": level, "lines": lines or "no entries"}, limit), None
        if name == "list_failed_services":
            failed = src.failed_services()
            return "Failed services", _clip({"failed": failed or "none"}, limit), None
        if name == "get_kernel_messages":
            word = str(args.get("contains") or "").strip().lower()[:40]
            lines = [ln[-220:] for ln in src.kernel() if not word or word in ln.lower()][-30:]
            label = f"Kernel log: {word}" if word else "Kernel log"
            return label, _clip({"lines": lines or "no matching lines"}, limit), None
        if name == "run_board_check":
            rep = src.board_check()
            slim = {"score": rep.get("score"), "status": rep.get("status"),
                    "checks": [{"name": c.get("name") or c.get("id"), "status": c.get("status"),
                                "detail": c.get("detail")} for c in rep.get("checks") or []],
                    "log": rep.get("log")}
            return "Board check", _clip(slim, limit), None
        if name == "get_gpio_pins":
            return "40-pin header", _clip(src.snapshot().get("gpio"), limit), None
        if name == "suggest_action":
            action = args.get("action")
            if action not in ACTIONS:
                return None, f"Unknown action. Use one of: {', '.join(ACTIONS)}.", None
            reason = str(args.get("reason") or "")[:200]
            return None, "A button for this action is shown under your answer.", \
                {"action": action, "label": ACTIONS[action], "reason": reason}
    except Exception as exc:  # a broken source must not end the answer
        return "Lookup failed", f"The lookup failed: {exc}", None
    return None, f"Unknown lookup {name!r}.", None


def _clip(obj, limit):
    text = json.dumps(obj, separators=(",", ":"), default=str)
    return text if len(text) <= limit else text[:limit] + "…(cut)"
