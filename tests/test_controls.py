"""Stress-test watchdog and guards, Free memory, power mode and camera routes."""
import threading
import time

import pytest

from server import config, devices, ram, stress


class FakeProc:
    _next = 9000

    def __init__(self, exited=False):
        FakeProc._next += 1
        self.pid = FakeProc._next
        self.exited = exited

    def poll(self):
        return 0 if self.exited else None

    def wait(self, timeout=None):
        return 0


@pytest.fixture
def fresh_stress(monkeypatch):
    monkeypatch.setattr(stress, "_stress", {"oc_base": 0, "procs": [], "mode": None, "started": 0.0,
                                            "deadline": 0.0, "reason": "", "watchdog": False, "ended": 0.0})
    monkeypatch.setattr(stress.os, "killpg", lambda pid, sig: None)
    monkeypatch.setattr(stress.time, "sleep", lambda s: None)
    monkeypatch.setattr(stress.telemetry, "oc_events", lambda: 0)
    monkeypatch.setattr(stress.telemetry, "temps", lambda: ({}, 50.0, 50.0, None))
    return stress._stress


def _arm(state, procs, seconds=60):
    state.update(procs=procs, mode="cpu", started=time.time(), deadline=time.time() + seconds, watchdog=True)


def _run_watchdog():
    t = threading.Thread(target=stress._stress_watchdog, daemon=True)
    t.start()
    t.join(timeout=5)
    assert not t.is_alive(), "watchdog did not stop"


def test_watchdog_stops_at_temperature_limit(fresh_stress, monkeypatch):
    monkeypatch.setattr(stress.telemetry, "temps", lambda: ({}, config.STRESS_MAX_TEMP + 1, None, None))
    _arm(fresh_stress, [FakeProc()])
    _run_watchdog()
    assert "temperature limit" in fresh_stress["reason"]
    assert fresh_stress["procs"] == []


def test_watchdog_stops_at_time_limit(fresh_stress):
    _arm(fresh_stress, [FakeProc()], seconds=-1)
    _run_watchdog()
    assert fresh_stress["reason"] == "completed"


def test_watchdog_stops_on_new_overcurrent_events(fresh_stress, monkeypatch):
    monkeypatch.setattr(stress.telemetry, "oc_events", lambda: config.STRESS_MAX_OC_EVENTS + 5)
    _arm(fresh_stress, [FakeProc()])
    _run_watchdog()
    assert "over-current" in fresh_stress["reason"]


def test_watchdog_stops_when_a_worker_dies(fresh_stress):
    _arm(fresh_stress, [FakeProc(), FakeProc(exited=True)])
    _run_watchdog()
    assert "exited unexpectedly" in fresh_stress["reason"]


def test_start_refused_during_cooldown_and_when_hot(fresh_stress, monkeypatch):
    fresh_stress["ended"] = time.time()
    assert "resting between runs" in stress.start("cpu", 60)
    fresh_stress["ended"] = 0.0
    monkeypatch.setattr(stress.telemetry, "temps", lambda: ({}, config.STRESS_MAX_TEMP - 2, None, None))
    assert "Let it cool" in stress.start("cpu", 60)


def test_stress_api_validates_and_clamps(client, monkeypatch):
    seen = []
    monkeypatch.setattr(stress, "start", lambda mode, seconds: seen.append((mode, seconds)))
    monkeypatch.setattr(stress, "status", lambda: {"active": True})
    assert client.post("/api/stress", json={"action": "start", "mode": "tpu"}).status_code == 400
    assert client.post("/api/stress", json={"action": "start", "seconds": "x"}).status_code == 400
    client.post("/api/stress", json={"action": "start", "mode": "gpu", "seconds": 99999})
    client.post("/api/stress", json={"action": "start", "mode": "cpu", "seconds": 1})
    assert seen == [("gpu", config.STRESS_MAX_SECONDS), ("cpu", 10)]


# ---- Free memory --------------------------------------------------------------------------
def test_ram_api_rejects_unknown_tasks(client):
    r = client.post("/api/ram", json={"action": "clear", "tasks": ["rm -rf"]})
    assert r.status_code == 400
    assert client.post("/api/ram", json={"action": "wipe"}).status_code == 400


def test_ram_clear_unloads_models_and_reports(monkeypatch):
    states = iter([
        {"used_pct": 80.0, "total_mb": 7600, "swap_pct": 5.0, "ollama_reachable": True,
         "models": [{"name": "nemotron-3-nano:4b", "size_mb": 3100}], "tasks": [], "reclaimable_mb": 3100},
        {"used_pct": 41.0, "total_mb": 7600, "swap_pct": 5.0, "ollama_reachable": True,
         "models": [], "tasks": [], "reclaimable_mb": 0},
    ])
    unloaded = []
    monkeypatch.setattr(ram, "status", lambda: next(states))
    monkeypatch.setattr(ram.ollama, "unload", lambda name: unloaded.append(name))
    monkeypatch.setattr(ram.time, "sleep", lambda s: None)
    body, code = ram.clear(True, [])
    assert code == 200
    assert unloaded == ["nemotron-3-nano:4b"]
    assert body["unloaded"] == ["nemotron-3-nano:4b"]
    assert (body["before_pct"], body["after_pct"]) == (80.0, 41.0)


def test_ram_clear_without_ollama_is_503(monkeypatch):
    monkeypatch.setattr(ram, "status", lambda: {"used_pct": 50.0, "ollama_reachable": False, "models": []})
    body, code = ram.clear(True, [])
    assert code == 503


def test_ram_never_targets_own_process_tree():
    import os
    protected = ram._protected_pids()
    assert os.getpid() in protected and 1 in protected


# ---- Power mode ---------------------------------------------------------------------------
def test_power_api_validates_mode(client):
    assert client.post("/api/power", json={"mode": "turbo"}).status_code == 400


NVPMODEL_CONF = "< POWER_MODEL ID=1 NAME=25W >\n< POWER_MODEL ID=2 NAME=MAXN_SUPER >\n"


@pytest.fixture
def power_conf(tmp_path, monkeypatch):
    path = tmp_path / "nvpmodel.conf"
    path.write_text(NVPMODEL_CONF)
    monkeypatch.setattr(config, "NVPMODEL_CONF", str(path))
    monkeypatch.setattr(devices.stress, "status", lambda: {"active": False})


def test_maxn_refused_during_stress(power_conf, monkeypatch):
    monkeypatch.setattr(devices.stress, "status", lambda: {"active": True})
    body, code = devices.set_power_mode("maxn")
    assert code == 409 and "stress test" in body["error"]


def test_power_switch_needs_the_admin_helper(power_conf, monkeypatch):
    monkeypatch.setattr(devices.helper, "installed", lambda: False)
    body, code = devices.set_power_mode("normal")
    assert code == 500 and "install.sh --admin" in body["error"]


def test_power_switch_goes_through_the_helper(power_conf, monkeypatch):
    calls = []
    monkeypatch.setattr(devices.helper, "run_helper", lambda *a, **k: (calls.append(a) or (True, "")))
    monkeypatch.setattr(devices, "power_status", lambda: {"mode_name": "MAXN_SUPER", "maxn": True})
    body, code = devices.set_power_mode("maxn")
    assert calls == [("power", 2)]
    assert code == 200 and body["maxn"]


def test_power_can_change_only_with_the_helper(monkeypatch):
    monkeypatch.setattr(devices, "run", lambda *a, **k: "NV Power Mode: 25W\n1")
    monkeypatch.setattr(devices.helper, "installed", lambda: False)
    assert devices.power_status()["can_change"] is False


# ---- Camera -------------------------------------------------------------------------------
def test_camera_api_validates_action(client):
    assert client.post("/api/camera", json={"action": "reboot"}).status_code == 400
