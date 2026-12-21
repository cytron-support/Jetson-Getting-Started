"""Power modes, clocks, fan, swap, boot, services, host name, system actions and the bundle."""
import io
import json
import zipfile

import pytest
from conftest import REMOTE

from server import admin, config, devices, helper, security

NVPMODEL_CONF = """
< POWER_MODEL ID=0 NAME=15W >
< POWER_MODEL ID=1 NAME=25W >
< POWER_MODEL ID=2 NAME=MAXN_SUPER >
< POWER_MODEL ID=3 NAME=7W >
"""

FAN_CONF = """
FAN_DEFAULT_PROFILE quiet
FAN_PROFILE quiet {
}
FAN_PROFILE cool {
}
"""


@pytest.fixture
def helper_calls(monkeypatch):
    """Pretend the root helper is installed and record what is asked of it."""
    calls = []
    monkeypatch.setattr(helper, "installed", lambda: True)
    monkeypatch.setattr(helper, "run_helper", lambda *a, **k: (calls.append(a) or (True, "")))
    return calls


def _file(tmp_path, monkeypatch, attr, text):
    path = tmp_path / attr
    path.write_text(text)
    monkeypatch.setattr(config, attr, str(path))


# ---- helper wrapper -------------------------------------------------------------------------
def test_helper_missing_explains_how_to_install(monkeypatch, tmp_path):
    monkeypatch.setattr(config, "ADMIN_HELPER", str(tmp_path / "nope"))
    ok, text = helper.run_helper("clocks", "on")
    assert not ok and "install.sh --admin" in text


def test_helper_runs_exact_arguments_through_sudo(monkeypatch, tmp_path):
    exe = tmp_path / "h"
    exe.write_text("x")
    monkeypatch.setattr(config, "ADMIN_HELPER", str(exe))
    seen = []

    class R:
        returncode, stdout, stderr = 0, "done\n", ""

    monkeypatch.setattr(helper.subprocess, "run", lambda cmd, **k: (seen.append(cmd) or R))
    assert helper.run_helper("power", 2) == (True, "done")
    assert seen == [["sudo", "-n", str(exe), "power", "2"]]


# ---- power modes ----------------------------------------------------------------------------
def test_power_modes_come_from_nvpmodel_conf(tmp_path, monkeypatch):
    _file(tmp_path, monkeypatch, "NVPMODEL_CONF", NVPMODEL_CONF)
    assert [m["name"] for m in devices.power_modes()] == ["15W", "25W", "MAXN_SUPER", "7W"]


def test_power_mode_id_must_be_listed(tmp_path, monkeypatch, helper_calls):
    _file(tmp_path, monkeypatch, "NVPMODEL_CONF", NVPMODEL_CONF)
    monkeypatch.setattr(devices, "power_status", lambda: {"ok": 1})
    monkeypatch.setattr(devices.stress, "status", lambda: {"active": False})
    assert devices.set_power_mode_id(9)[1] == 400
    assert devices.set_power_mode_id(3) == ({"ok": 1}, 200)
    assert helper_calls == [("power", 3)]


def test_any_maxn_mode_is_refused_during_stress(tmp_path, monkeypatch, helper_calls):
    _file(tmp_path, monkeypatch, "NVPMODEL_CONF", NVPMODEL_CONF)
    monkeypatch.setattr(devices.stress, "status", lambda: {"active": True})
    assert devices.set_power_mode_id(2)[1] == 409
    assert helper_calls == []


def test_power_api_rejects_non_integer_mode_id(client):
    assert client.post("/api/power", json={"mode_id": "2"}).status_code == 400
    assert client.post("/api/power", json={"mode_id": True}).status_code == 400


# ---- clocks, fan, swap, boot ------------------------------------------------------------------
def test_clocks_on_when_min_equals_max(tmp_path, monkeypatch):
    d = tmp_path / "cpufreq"
    d.mkdir()
    (d / "scaling_min_freq").write_text("1510400\n")
    (d / "scaling_max_freq").write_text("1510400\n")
    monkeypatch.setattr(admin, "_CPU0", str(d) + "/")
    monkeypatch.setattr(admin.shutil, "which", lambda n: "/usr/bin/jetson_clocks")
    assert admin.clocks_status() == {"available": True, "on": True, "cpu_min_mhz": 1510, "cpu_max_mhz": 1510}
    (d / "scaling_min_freq").write_text("729600\n")
    assert admin.clocks_status()["on"] is False


def test_fan_profiles_are_parsed_and_unknown_ones_refused(tmp_path, monkeypatch, helper_calls):
    _file(tmp_path, monkeypatch, "FAN_CONF", FAN_CONF)
    monkeypatch.setattr(admin, "run", lambda *a, **k: "active")
    st = admin.fan_status()
    assert st["profiles"] == ["quiet", "cool"] and st["current"] == "quiet"
    assert admin.set_fan_profile("turbo; rm -rf /")[1] == 400
    assert helper_calls == []
    assert admin.set_fan_profile("cool")[1] == 200
    assert helper_calls == [("fan", "cool")]


def test_swap_status_reads_proc_swaps(tmp_path, monkeypatch):
    swaps = tmp_path / "swaps"
    swaps.write_text("Filename Type Size Used Priority\n/dev/zram0 partition 1998844 1024 5\n"
                     "/swapfile file 4194300 2048 -2\n")
    monkeypatch.setattr(admin, "read_file", lambda p: swaps.read_text().strip() if p == "/proc/swaps" else "")
    st = admin.swap_status()
    assert [d["kind"] for d in st["devices"]] == ["zram", "file"]
    assert st["swapfile_gb"] == 4


def test_swapfile_size_and_disk_space_are_checked(monkeypatch, helper_calls):
    monkeypatch.setattr(admin, "swap_status", lambda: {"disk_free_gb": 8.0})
    assert admin.set_swapfile(3)[1] == 400
    assert admin.set_swapfile(8)[1] == 409  # would leave less than 5 GB free
    assert helper_calls == []
    assert admin.set_swapfile(2)[1] == 200
    assert helper_calls == [("swapfile", 2)]


def test_boot_mode_validated(monkeypatch, helper_calls):
    monkeypatch.setattr(admin, "boot_status", lambda: {"mode": "headless"})
    assert admin.set_boot_mode("rescue")[1] == 400
    assert admin.set_boot_mode("headless") == ({"mode": "headless"}, 200)
    assert helper_calls == [("boot", "headless")]


# ---- services, name, system -------------------------------------------------------------------
def test_only_listed_services_and_actions(monkeypatch, helper_calls):
    monkeypatch.setattr(admin, "service_status", lambda: [])
    assert admin.service_action("sshd; reboot", "enable")[1] == 400
    assert admin.service_action("ollama", "stop")[1] == 400
    assert admin.service_action("ssh", "restart")[1] == 400
    assert admin.service_action("docker", "enable")[1] == 200
    assert helper_calls == [("service", "enable", "docker")]


@pytest.mark.parametrize("name", ["", "-bad", "bad-", "has space", "a" * 33, "UPPER_under", "x;y"])
def test_hostname_validation(name, helper_calls):
    assert admin.set_hostname(name)[1] == 400
    assert helper_calls == []


def test_hostname_is_lowercased(monkeypatch, helper_calls):
    assert admin.set_hostname("  Orin-Nano1 ")[1] == 200
    assert helper_calls == [("hostname", "orin-nano1")]


def test_system_action_needs_confirm_and_stops_stress(client, monkeypatch, helper_calls):
    stopped = []
    monkeypatch.setattr(admin.stress, "stop_all", lambda: stopped.append(1))
    monkeypatch.setattr(admin.threading, "Timer", lambda delay, fn: type("T", (), {"start": lambda s: fn(), "daemon": True})())
    assert client.post("/api/admin/system", json={"action": "reboot"}).status_code == 400
    assert client.post("/api/admin/system", json={"action": "format", "confirm": True}).status_code == 400
    r = client.post("/api/admin/system", json={"action": "reboot", "confirm": True})
    assert r.status_code == 200 and stopped == [1]
    assert helper_calls == [("system", "reboot")]


def test_system_action_without_helper_explains(client, monkeypatch, tmp_path):
    monkeypatch.setattr(config, "ADMIN_HELPER", str(tmp_path / "none"))
    r = client.post("/api/admin/system", json={"action": "shutdown", "confirm": True})
    assert r.status_code == 500 and "install.sh --admin" in r.get_json()["error"]


# ---- token ------------------------------------------------------------------------------------
def test_token_regenerates_and_old_one_stops_working(client):
    old = security.get_token()
    r = client.post("/api/admin/token", environ_base=REMOTE, headers={"X-Dashboard-Token": old})
    new = r.get_json()["token"]
    assert new and new != old and security.get_token() == new
    r = client.post("/api/admin/token", environ_base=REMOTE, headers={"X-Dashboard-Token": old})
    assert r.status_code == 401


def test_token_fixed_by_environment_cannot_be_regenerated(client, monkeypatch):
    monkeypatch.setattr(config, "DASHBOARD_TOKEN", "fixed")
    assert client.post("/api/admin/token").status_code == 409


# ---- bundle -----------------------------------------------------------------------------------
def test_bundle_has_logs_and_never_the_token_or_keys(client, monkeypatch, tmp_path):
    secret = security.get_token()
    keys = tmp_path / "cfg" / "ai_keys.json"
    keys.parent.mkdir(parents=True, exist_ok=True)
    keys.write_text('{"anthropic": "sk-ant-secret"}')
    monkeypatch.setattr(admin.telemetry, "snapshot", lambda: {"cpu": 1})
    monkeypatch.setattr(admin.device, "device_info", lambda: {"model": "x"})
    monkeypatch.setattr(admin, "run", lambda cmd, timeout=3: "output of " + cmd[0])
    r = client.get("/api/admin/bundle")
    assert r.status_code == 200 and r.mimetype == "application/zip"
    assert "attachment" in r.headers["Content-Disposition"]
    z = zipfile.ZipFile(io.BytesIO(r.data))
    names = z.namelist()
    assert {"README.txt", "stats.json", "journal-warnings.txt", "dmesg.txt", "settings.json"} <= set(names)
    blob = b"".join(z.read(n) for n in names)
    assert secret.encode() not in blob and b"sk-ant-secret" not in blob
    assert json.loads(z.read("stats.json")) == {"cpu": 1}
