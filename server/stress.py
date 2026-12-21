"""Guarded stress test: CPU via stress-ng (or Python workers), GPU via a small CUDA burn kernel.

A watchdog thread stops the run at the time limit, the temperature cut-off, or after too many new
SoC over-current events, and a cooldown is enforced between runs.
"""
import atexit
import logging
import os
import shutil
import signal
import subprocess
import sys
import threading
import time

from . import config, prefs, telemetry

log = logging.getLogger(__name__)

_GPU_BURN_SRC = r"""
#include <cstdio>
#include <csignal>
#include <cuda_runtime.h>
static volatile sig_atomic_t stop_flag = 0;
static void on_sig(int) { stop_flag = 1; }
__global__ void burn(float *a, int n, int iters) {
  int i = blockIdx.x * blockDim.x + threadIdx.x;
  if (i >= n) return;
  float x = a[i], y = 1.0001f;
  for (int k = 0; k < iters; ++k) { x = fmaf(x, y, 0.0001f); y = fmaf(y, x, 0.0002f); x = sinf(x) * 0.5f + x; }
  a[i] = x + y;
}
int main() {
  signal(SIGTERM, on_sig); signal(SIGINT, on_sig);
  int n = 1 << 20; float *d;
  if (cudaMalloc(&d, n * sizeof(float)) != cudaSuccess) { fprintf(stderr, "cudaMalloc failed\n"); return 2; }
  cudaMemset(d, 0, n * sizeof(float));
  while (!stop_flag) { burn<<<(n + 255) / 256, 256>>>(d, n, 4000); if (cudaDeviceSynchronize() != cudaSuccess) return 3; }
  cudaFree(d); return 0;
}
"""
_stress_lock = threading.Lock()
_stress = {"oc_base": 0, "procs": [], "mode": None, "started": 0.0, "deadline": 0.0, "reason": "", "watchdog": False, "ended": 0.0}


def _gpu_burn_binary():
    """Return the path of the compiled CUDA burner, compiling it on first use (or None)."""
    exe = os.path.join(config.STRESS_DIR, "gpu_burn")
    if os.path.isfile(exe):
        return exe
    if not os.path.isfile(config.NVCC):
        return None
    try:
        os.makedirs(config.STRESS_DIR, exist_ok=True)
        src = os.path.join(config.STRESS_DIR, "gpu_burn.cu")
        with open(src, "w") as f:
            f.write(_GPU_BURN_SRC)
        subprocess.run([config.NVCC, "-O2", "-arch=sm_87", src, "-o", exe], check=True, timeout=120,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return exe
    except Exception as exc:
        log.warning("GPU burner build failed: %s", exc)
        return None


def _spawn(cmd):
    return subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)


def _stress_kill_locked(reason):
    for pr in _stress["procs"]:
        try:
            os.killpg(pr.pid, signal.SIGTERM)
        except Exception:
            pass
    deadline = time.time() + 3
    for pr in _stress["procs"]:
        try:
            pr.wait(timeout=max(0.1, deadline - time.time()))
        except Exception:
            try:
                os.killpg(pr.pid, signal.SIGKILL)
            except Exception:
                pass
    _stress["procs"] = []
    _stress["mode"] = None
    _stress["ended"] = time.time()
    _stress["reason"] = reason


def _stress_watchdog():
    while True:
        time.sleep(1.0)
        with _stress_lock:
            if not _stress["procs"]:
                _stress["watchdog"] = False
                return
            _, tmax, _, _ = telemetry.temps()
            if time.time() >= _stress["deadline"]:
                _stress_kill_locked("completed")
            elif (telemetry.oc_events() or 0) - _stress["oc_base"] >= prefs.stress_limit("max_oc_events"):
                _stress_kill_locked("over-current protection: the power supply could not keep up, so the test was stopped to protect the board. Use the kit's own power supply")
            elif tmax is not None and tmax >= prefs.stress_limit("max_temp"):
                limit = prefs.stress_limit("max_temp")
                _stress_kill_locked(f"temperature limit reached: {tmax:.0f}°C (limit {limit:.0f}°C)")
            elif any(pr.poll() is not None for pr in _stress["procs"]):
                _stress_kill_locked("a stress worker exited unexpectedly")


def status():
    with _stress_lock:
        active = bool(_stress["procs"])
        _, tmax, _, _ = telemetry.temps()
        now = time.time()
        return {
            "active": active,
            "mode": _stress["mode"],
            "elapsed": int(now - _stress["started"]) if active else 0,
            "remaining": max(0, int(_stress["deadline"] - now)) if active else 0,
            "reason": "" if active else _stress["reason"],
            "tmax": tmax,
            "max_temp": prefs.stress_limit("max_temp"),
            "cpu_count": os.cpu_count() or 1,
            "gpu_available": os.path.isfile(os.path.join(config.STRESS_DIR, "gpu_burn")) or os.path.isfile(config.NVCC),
            "cpu_tool": "stress-ng" if shutil.which("stress-ng") else "python",
        }


def start(mode, seconds):
    with _stress_lock:
        if _stress["procs"]:
            return None
        wait = int(_stress["ended"] + prefs.stress_limit("cooldown_seconds") - time.time())
        if _stress["ended"] and wait > 0:
            return f"The board is resting between runs. Start again in {wait // 60}:{wait % 60:02d}."
        _, tmax, _, _ = telemetry.temps()
        cool_to = prefs.stress_limit("max_temp") - 5
        if tmax is not None and tmax >= cool_to:
            return f"The board is at {tmax:.0f}°C. Let it cool below {cool_to:.0f}°C, then start again."
        procs = []
        try:
            if mode in ("cpu", "both"):
                n = os.cpu_count() or 1
                if shutil.which("stress-ng"):
                    procs.append(_spawn(["nice", "-n", "5", "stress-ng", "--cpu", str(n),
                                         "--cpu-method", "matrixprod", "--timeout", f"{seconds}s"]))
                else:
                    for _ in range(n):
                        procs.append(_spawn(["nice", "-n", "5", sys.executable, "-c", "while True: pass"]))
            if mode in ("gpu", "both"):
                exe = _gpu_burn_binary()
                if exe:
                    procs.append(_spawn(["timeout", str(seconds + 5), exe]))
                elif mode == "gpu":
                    return "The GPU test needs the CUDA compiler (nvcc), which was not found. Install it with: sudo apt install nvidia-jetpack"
        except Exception as exc:
            for pr in procs:
                try:
                    os.killpg(pr.pid, signal.SIGKILL)
                except Exception:
                    pass
            return f"Could not start stress workers: {exc}"
        if not procs:
            return "Nothing to run for the selected mode."
        _stress.update(oc_base=telemetry.oc_events() or 0, procs=procs, mode=mode, started=time.time(), deadline=time.time() + seconds, reason="")
        if not _stress["watchdog"]:
            _stress["watchdog"] = True
            threading.Thread(target=_stress_watchdog, daemon=True).start()
    return None


def stop_all():
    with _stress_lock:
        if _stress["procs"]:
            _stress_kill_locked("stopped by user")


atexit.register(stop_all)
