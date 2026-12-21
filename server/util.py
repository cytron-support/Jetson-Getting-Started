"""Small helpers shared by every module: run a command, read a file, clean model output."""
import re
import subprocess
import threading
import time


def run(cmd, timeout=3):
    """Run a command and return its stripped stdout, or '' on any failure."""
    try:
        out = subprocess.check_output(cmd, stderr=subprocess.DEVNULL, timeout=timeout, text=True)
        return out.strip()
    except Exception:
        return ""


def read_file(path):
    """Return a file's stripped text, or '' when it cannot be read."""
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as f:
            return f.read().strip()
    except Exception:
        return ""


def clean(text):
    """Strip ANSI colours and any <think>…</think> preamble from model output."""
    text = re.sub(r"\x1b\[[0-9;]*m", "", text or "").strip()
    if "</think>" in text:
        text = text.split("</think>", 1)[-1].strip()
    return text


_KMSG_TTL = 2.0
_kmsg_lock = threading.Lock()
_kmsg_cache = (0.0, "")


def kernel_log():
    """Recent kernel log lines, shared across subsystems for a short TTL."""
    global _kmsg_cache
    with _kmsg_lock:
        ts, text = _kmsg_cache
        now = time.monotonic()
        if now - ts > _KMSG_TTL:
            text = run(["journalctl", "-k", "-b", "--no-pager", "-n", "120"], timeout=2)
            _kmsg_cache = (now, text)
        return text


def nv_tegra_release():
    lines = read_file("/etc/nv_tegra_release").splitlines()
    return lines[0] if lines else ""


def log_snapshot():
    """Failed systemd units and the latest error-level journal lines (this boot)."""
    failed = [
        line.split()[0]
        for line in run(["systemctl", "--failed", "--no-legend", "--plain"], timeout=2).splitlines()
        if line.strip()
    ]
    errors = [
        line[:240]
        for line in run(["journalctl", "-p", "3", "-b", "--no-pager", "-n", "8"], timeout=2).splitlines()
        if line and not line.startswith("--")
    ]
    return failed, errors
