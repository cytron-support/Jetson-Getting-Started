"""Free memory: unload Ollama models and stop optional, allow-listed tasks. No root needed.

The browser only ever sends task ids; the server resolves them to PIDs itself. Only processes owned
by this user whose command line contains the task's marker are eligible.
"""
import os
import signal
import time
import urllib.error

from . import config, ollama, prefs, telemetry
from .util import read_file

# Optional tasks the Clear RAM dialog may stop. The browser only ever sends these ids; the
# server resolves them to PIDs itself. Only processes owned by this user whose command line
# contains the marker are eligible. VS Code, Claude, the desktop, system services, Ollama and
# this dashboard are deliberately NOT listed.
RAM_TASKS = {
    "camera_ai": {
        "label": "Camera AI detection",
        "marker": "d4_web_dashboard.py",
        "note": "Live camera object-detection demo (port 5001). Stops the camera stream; restart it by hand.",
        "default": True,
    },
}
# Extra tasks via env, e.g. RAM_CLEAR_EXTRA="demo_app.py=My demo,other.py=Other". Same safety rules.
for _i, _item in enumerate(filter(None, config.RAM_CLEAR_EXTRA.split(","))):
    _marker, _, _label = _item.partition("=")
    if _marker.strip():
        RAM_TASKS[f"extra{_i}"] = {
            "label": _label.strip() or _marker.strip(), "marker": _marker.strip(),
            "note": "Extra task from RAM_CLEAR_EXTRA.", "default": False,
        }


def _protected_pids():
    pids = {0, 1, os.getpid(), os.getppid()}
    pid = os.getppid()
    for _ in range(32):  # walk up our own ancestry (systemd, shell, ...)
        try:
            fields = read_file(f"/proc/{pid}/stat").rsplit(")", 1)[1].split()
            pid = int(fields[1])
        except (IndexError, ValueError):
            break
        if pid <= 1:
            break
        pids.add(pid)
    return pids


def _task_pids(task_id):
    """PIDs of running, user-owned processes matching the task marker."""
    marker = RAM_TASKS[task_id]["marker"]
    me, protected, found = os.getuid(), _protected_pids(), []
    for entry in os.listdir("/proc"):
        if not entry.isdigit() or int(entry) in protected:
            continue
        try:
            if os.stat(f"/proc/{entry}").st_uid != me:
                continue
            cmd = open(f"/proc/{entry}/cmdline", "rb").read().replace(b"\0", b" ").decode(errors="replace")
        except OSError:
            continue
        if marker in cmd:
            found.append(int(entry))
    return found


def _rss_mb(pids):
    kb = 0
    for pid in pids:
        for line in read_file(f"/proc/{pid}/status").splitlines():
            if line.startswith("VmRSS:"):
                kb += int(line.split()[1])
    return round(kb / 1024)


def _is_default(task_id):
    chosen = prefs.get()["ram"]["tasks"]
    return RAM_TASKS[task_id]["default"] if chosen is None else task_id in chosen


def _running_tasks():
    out = []
    for tid, t in RAM_TASKS.items():
        pids = _task_pids(tid)
        if pids:
            out.append({"id": tid, "label": t["label"], "note": t["note"], "default": _is_default(tid),
                        "processes": len(pids), "rss_mb": _rss_mb(pids)})
    return out


def _pid_alive(pid):
    try:
        state = read_file(f"/proc/{pid}/stat").rsplit(")", 1)[1].split()[0]
    except IndexError:
        return False
    return state != "Z"  # zombies are already gone as far as RAM goes


def _stop_task(task_id):
    """SIGTERM the task's processes (no SIGKILL escalation). Returns (found, still_running)."""
    pids = _task_pids(task_id)
    for pid in pids:
        try:
            os.kill(pid, signal.SIGTERM)
        except OSError:
            pass
    deadline = time.time() + 6
    while time.time() < deadline and any(_pid_alive(p) for p in pids):
        time.sleep(0.3)
    return bool(pids), [p for p in pids if _pid_alive(p)]


def status():
    used_pct, total_mb, swap_pct = telemetry.mem_info()
    loaded = ollama.loaded()
    return {
        "tasks": _running_tasks(),
        "models_default": prefs.get()["ram"]["models"],
        "used_pct": used_pct,
        "total_mb": total_mb,
        "swap_pct": swap_pct,
        "ollama_reachable": loaded is not None,
        "models": loaded or [],
        "reclaimable_mb": sum(m["size_mb"] for m in loaded or []),
    }


def clear(want_models, want_tasks):
    """Unload models and/or stop the given task ids. Returns (body, http_status)."""
    before = status()
    if want_models and not want_tasks and not before["ollama_reachable"]:
        return {"error": "Ollama is not reachable, nothing to unload", **before}, 503
    errors, stopped_tasks = [], []
    if want_models and before["ollama_reachable"]:
        for mdl in before["models"]:
            try:
                ollama.unload(mdl["name"])  # keep_alive=0 evicts the model immediately
            except (urllib.error.URLError, OSError, ValueError) as exc:
                errors.append(f'{mdl["name"]}: {exc}')
    for tid in dict.fromkeys(want_tasks):
        found, alive = _stop_task(tid)
        if alive:
            errors.append(f'{RAM_TASKS[tid]["label"]}: still running after SIGTERM (pids {alive})')
        elif found:
            stopped_tasks.append(RAM_TASKS[tid]["label"])
    time.sleep(1.5)  # let the runners exit and the kernel reclaim pages
    after = status()
    still = {x["name"] for x in after["models"]}
    return {
        "before_pct": before["used_pct"],
        "after_pct": after["used_pct"],
        "unloaded": [mdl["name"] for mdl in before["models"] if want_models and mdl["name"] not in still],
        "stopped_tasks": stopped_tasks,
        "errors": errors,
        **{k: after[k] for k in ("total_mb", "swap_pct", "models", "tasks")},
    }, 200
