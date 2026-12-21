"""Saved settings: validation, persistence and the limits they feed."""
import os
import stat

import pytest

from server import config, prefs, ram, stress


def test_defaults_come_from_the_environment(monkeypatch):
    monkeypatch.setattr(config, "STRESS_MAX_TEMP", 77.0)
    assert prefs.get()["stress"]["max_temp"] == 77.0
    assert prefs.get()["ram"] == {"models": True, "tasks": None}


def test_saved_value_wins_and_null_resets_it():
    settings, err = prefs.update({"stress": {"max_temp": 70}})
    assert err is None and settings["stress"]["max_temp"] == 70
    assert stress.prefs.stress_limit("max_temp") == 70
    settings, _ = prefs.update({"stress": {"max_temp": None}})
    assert settings["stress"]["max_temp"] == config.STRESS_MAX_TEMP


@pytest.mark.parametrize("patch", [
    {"stress": {"max_temp": 120}},          # above the safe range
    {"stress": {"max_temp": 10}},
    {"stress": {"max_seconds": "soon"}},
    {"stress": {"max_oc_events": True}},    # booleans are not numbers
    {"stress": {"nope": 1}},
    {"ram": {"models": "yes"}},
    {"ram": {"tasks": ["rm -rf"]}},
    {"other": {}},
])
def test_bad_values_are_refused_and_nothing_is_saved(patch):
    settings, err = prefs.update(patch, known_tasks=ram.RAM_TASKS)
    assert settings is None and err
    assert not os.path.exists(config.SETTINGS_FILE)


def test_file_is_private_and_corrupt_file_is_ignored():
    prefs.update({"stress": {"max_seconds": 300}})
    assert stat.S_IMODE(os.stat(config.SETTINGS_FILE).st_mode) == 0o600
    with open(config.SETTINGS_FILE, "w") as f:
        f.write("{not json")
    assert prefs.get()["stress"]["max_seconds"] == config.STRESS_MAX_SECONDS


def test_out_of_range_value_in_file_is_ignored():
    prefs.update({"stress": {"max_temp": 70}})
    import json
    with open(config.SETTINGS_FILE, "w") as f:
        json.dump({"stress": {"max_temp": 500}}, f)
    assert prefs.get()["stress"]["max_temp"] == config.STRESS_MAX_TEMP


def test_ram_task_defaults_follow_the_setting(monkeypatch):
    monkeypatch.setattr(ram, "_task_pids", lambda tid: [1234])
    monkeypatch.setattr(ram, "_rss_mb", lambda pids: 10)
    assert ram._running_tasks()[0]["default"] is True
    prefs.update({"ram": {"tasks": []}}, known_tasks=ram.RAM_TASKS)
    assert ram._running_tasks()[0]["default"] is False


def test_api_roundtrip(client):
    body = client.get("/api/settings").get_json()
    assert body["bounds"]["max_temp"]["max"] == 95 and body["ram_tasks"]
    r = client.post("/api/settings", json={"stress": {"cooldown_seconds": 120}})
    assert r.status_code == 200 and r.get_json()["stress"]["cooldown_seconds"] == 120
    assert client.post("/api/settings", json={"stress": {"max_temp": 999}}).status_code == 400
    assert client.post("/api/settings", data="x").status_code == 400
    r = client.delete("/api/settings")
    assert r.get_json()["stress"]["cooldown_seconds"] == config.STRESS_COOLDOWN_SECONDS


def test_stress_start_cap_uses_saved_limit(client, monkeypatch):
    seen = {}
    monkeypatch.setattr(stress, "start", lambda mode, seconds: seen.update(seconds=seconds))
    prefs.update({"stress": {"max_seconds": 60}})
    client.post("/api/stress", json={"action": "start", "mode": "cpu", "seconds": 500})
    assert seen["seconds"] == 60
