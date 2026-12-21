"""Run one command of the root helper (deploy/jetson-dashboard-helper) through sudo.

The helper and its sudoers rule are installed by `sudo deploy/install.sh --admin`. Only the fixed
commands listed in that rule can run, and the helper checks every argument again itself.
"""
import os
import subprocess

from . import config

NOT_INSTALLED = "The admin helper is not installed. On the Jetson run: sudo deploy/install.sh --admin"


def installed():
    return os.path.isfile(config.ADMIN_HELPER)


def run_helper(*args, timeout=60):
    """Returns (ok, text). On failure text is a short message that can be shown to the person."""
    if not installed():
        return False, NOT_INSTALLED
    try:
        proc = subprocess.run(["sudo", "-n", config.ADMIN_HELPER, *[str(a) for a in args]],
                              capture_output=True, text=True, timeout=timeout)
    except (OSError, subprocess.TimeoutExpired) as exc:
        return False, f"Could not run the helper: {exc}"
    if proc.returncode != 0:
        detail = (proc.stderr or proc.stdout).strip().splitlines()
        message = detail[-1] if detail else "the helper failed"
        if "password" in " ".join(detail).lower():
            message += " (the sudoers rule is not installed: run sudo deploy/install.sh --admin)"
        return False, message
    return True, proc.stdout.strip()
