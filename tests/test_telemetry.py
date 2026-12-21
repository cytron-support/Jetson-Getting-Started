"""Telemetry parsers against fake sysfs trees, the GPIO map, the GPU load path and the snapshot cache."""
import pytest

from server import config, telemetry


def _write(base, rel, text):
    path = base / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)


@pytest.fixture
def quiet_kernel(monkeypatch):
    monkeypatch.setattr(telemetry, "kernel_log", lambda: "")


# ---- GPIO ------------------------------------------------------------------------------
def test_header_map_has_unique_signal_lines():
    assert [p[0] for p in telemetry.GPIO_HEADER_40] == list(range(1, 41))
    signals = [p[3] for p in telemetry.GPIO_HEADER_40 if p[3] != "-"]
    assert len(signals) == 28
    assert len(signals) == len(set(signals))


def test_parses_gpioinfo_v1_including_unused_lines():
    out = (
        'gpiochip0 - 164 lines:\n'
        '\tline 122:      "PY.00"       unused   input  active-high \n'
        '\tline 131:      "PZ.01"  "interrupt"   input  active-high [used]\n'
        '\tline   0:      "PA.00" "regulator-vdd-3v3-sd" output active-high [used]\n'
    )
    lines = telemetry.parse_gpioinfo(out)
    assert lines["PY.00"] == {"consumer": "", "direction": "input"}
    assert lines["PZ.01"] == {"consumer": "interrupt", "direction": "input"}
    assert lines["PA.00"]["direction"] == "output"


def test_parses_gpioinfo_v2():
    out = (
        'gpiochip0 - 164 lines:\n'
        '\tline 122:\t"PY.00"\tinput\n'
        '\tline 131:\t"PZ.01"\tinput edges=falling consumer="interrupt"\n'
    )
    lines = telemetry.parse_gpioinfo(out)
    assert lines["PY.00"] == {"consumer": "", "direction": "input"}
    assert lines["PZ.01"]["consumer"] == "interrupt"


# ---- USB -------------------------------------------------------------------------------
def _usb_dev(base, name, speed, product, hub=False, maxchild=0, authorized="1"):
    _write(base, f"{name}/bDeviceClass", "09" if hub else "00")
    _write(base, f"{name}/maxchild", str(maxchild))
    _write(base, f"{name}/speed", speed)
    _write(base, f"{name}/manufacturer", "Acme")
    _write(base, f"{name}/product", product)
    _write(base, f"{name}/authorized", authorized)


def test_usb_direct_port_device(tmp_path, monkeypatch, quiet_kernel):
    monkeypatch.setattr(telemetry, "USB_ROOT", str(tmp_path))
    _usb_dev(tmp_path, "usb2", "10000", "root hub", hub=True, maxchild=4)
    _usb_dev(tmp_path, "2-1", "5000", "Camera")
    info = telemetry.usb_ports()
    assert info["connected_count"] == 1
    assert info["ports"][0]["device"] == "Acme Camera"
    assert info["ports"][0]["speed"] == "5000 Mbps (USB 3.2)"
    assert info["status"] == "ok"
    assert not info["ports"][1]["connected"]


def test_usb_behind_onboard_four_port_hub(tmp_path, monkeypatch, quiet_kernel):
    monkeypatch.setattr(telemetry, "USB_ROOT", str(tmp_path))
    _usb_dev(tmp_path, "2-1", "5000", "Hub", hub=True, maxchild=4)
    _usb_dev(tmp_path, "2-1.3", "480", "Keyboard")
    info = telemetry.usb_ports()
    assert [p["connected"] for p in info["ports"]] == [False, False, True, False]
    assert info["ports"][2]["speed"] == "480 Mbps (USB 2.0)"


def test_usb_unauthorized_device_warns_and_overcurrent_is_critical(tmp_path, monkeypatch):
    monkeypatch.setattr(telemetry, "USB_ROOT", str(tmp_path))
    _usb_dev(tmp_path, "2-2", "5000", "Drive", authorized="0")
    monkeypatch.setattr(telemetry, "kernel_log", lambda: "")
    assert telemetry.usb_ports()["status"] == "warn"
    monkeypatch.setattr(telemetry, "kernel_log", lambda: "usb 2-2: over-current condition")
    assert telemetry.usb_ports()["status"] == "crit"


# ---- Ethernet --------------------------------------------------------------------------
def _iface(base, name, speed="1000", carrier="1", errors=("0", "0"), wireless=False):
    _write(base, f"{name}/type", "1")
    _write(base, f"{name}/operstate", "up" if carrier == "1" else "down")
    _write(base, f"{name}/carrier", carrier)
    _write(base, f"{name}/speed", speed)
    _write(base, f"{name}/duplex", "full")
    _write(base, f"{name}/address", "48:b0:2d:00:00:01")
    _write(base, f"{name}/statistics/rx_errors", errors[0])
    _write(base, f"{name}/statistics/tx_errors", errors[1])
    _write(base, f"{name}/statistics/rx_dropped", "0")
    _write(base, f"{name}/statistics/tx_dropped", "0")
    if wireless:
        (base / name / "wireless").mkdir()


def test_ethernet_picks_wired_port_and_reads_ip(tmp_path, monkeypatch):
    monkeypatch.setattr(telemetry, "NET_ROOT", str(tmp_path))
    monkeypatch.setattr(telemetry, "run", lambda *a, **k: "2: eth0    inet 192.168.1.42/24 brd ...")
    _iface(tmp_path, "eth0")
    _iface(tmp_path, "docker0")
    _iface(tmp_path, "wlp1s0", wireless=True)
    info = telemetry.ethernet_info()
    assert info["iface"] == "eth0"
    assert info["ip"] == "192.168.1.42"
    assert info["status"] == "ok"
    assert info["summary"] == "Link Up · 1000 Mbps (full)"


def test_ethernet_degraded_and_errors_warn(tmp_path, monkeypatch):
    monkeypatch.setattr(telemetry, "NET_ROOT", str(tmp_path))
    monkeypatch.setattr(telemetry, "run", lambda *a, **k: "")
    _iface(tmp_path, "eth0", speed="100")
    assert telemetry.ethernet_info()["status"] == "warn"
    _iface(tmp_path, "eth0", errors=("8", "9"))
    info = telemetry.ethernet_info()
    assert info["status"] == "warn" and "17 errs" in info["summary"]
    assert info["ip"] == "unassigned"


def test_ethernet_missing_is_critical(tmp_path, monkeypatch):
    monkeypatch.setattr(telemetry, "NET_ROOT", str(tmp_path))
    assert telemetry.ethernet_info()["status"] == "crit"


# ---- DisplayPort -------------------------------------------------------------------------
def _edid_with_name(name):
    data = bytearray(128)
    data[54:59] = b"\x00\x00\x00\xfc\x00"
    data[59:59 + len(name)] = name.encode()
    return bytes(data)


def test_displayport_connected_reads_edid_and_modes(tmp_path, monkeypatch, quiet_kernel):
    monkeypatch.setattr(telemetry, "DRM_ROOT", str(tmp_path))
    _write(tmp_path, "card0-DP-1/status", "connected")
    _write(tmp_path, "card0-DP-1/enabled", "enabled")
    _write(tmp_path, "card0-DP-1/modes", "1920x1080\n1280x720\n")
    (tmp_path / "card0-DP-1" / "edid").write_bytes(_edid_with_name("DELL U2720Q\n"))
    info = telemetry.displayport_info()
    assert info["connected"] and info["monitor"] == "DELL U2720Q"
    assert info["resolution"] == "1920x1080"
    assert info["status"] == "ok"


def test_displayport_headless_and_missing(tmp_path, monkeypatch, quiet_kernel):
    monkeypatch.setattr(telemetry, "DRM_ROOT", str(tmp_path))
    assert telemetry.displayport_info()["summary"] == "No DisplayPort connector exposed"
    _write(tmp_path, "card0-DP-1/status", "disconnected")
    assert telemetry.displayport_info()["summary"] == "Disconnected (Headless)"
    _write(tmp_path, "card0-DP-1/status", "connected")
    assert telemetry.displayport_info()["status"] == "warn"  # connected, no EDID modes


# ---- GPU load path (Orin) ---------------------------------------------------------------------
def test_gpu_load_finds_orin_path(tmp_path, monkeypatch):
    load = tmp_path / "17000000.gpu" / "load"
    load.parent.mkdir()
    load.write_text("437")
    monkeypatch.setattr(telemetry, "_GPU_LOAD_PATHS", ("/nonexistent/load", str(load)))
    monkeypatch.setattr(telemetry, "_GPU_LOAD_GLOBS", ())
    monkeypatch.setattr(telemetry, "_gpu_load_path", None)
    assert telemetry.gpu_load() == 43.7


def test_gpu_load_none_when_absent(monkeypatch):
    monkeypatch.setattr(telemetry, "_GPU_LOAD_PATHS", ("/nonexistent/load",))
    monkeypatch.setattr(telemetry, "_GPU_LOAD_GLOBS", ())
    monkeypatch.setattr(telemetry, "_gpu_load_path", None)
    assert telemetry.gpu_load() is None


# ---- Snapshot cache -------------------------------------------------------------------------
def test_snapshot_is_shared_within_ttl_and_copied(monkeypatch):
    calls = []

    def fake_collect():
        calls.append(1)
        return {"cpu": 10, "temps": {"cpu": 40}}

    monkeypatch.setattr(telemetry, "collect", fake_collect)
    monkeypatch.setattr(telemetry, "_snap_cache", (0.0, None))
    monkeypatch.setattr(config, "SNAPSHOT_TTL", 60)
    a = telemetry.snapshot()
    a["temps"]["cpu"] = 99
    b = telemetry.snapshot()
    assert len(calls) == 1
    assert b["temps"]["cpu"] == 40
    monkeypatch.setattr(config, "SNAPSHOT_TTL", 0)
    telemetry.snapshot()
    assert len(calls) == 2


def test_collect_runs_on_any_machine():
    """Every source degrades to None / n/a instead of raising when the hardware is absent."""
    s = telemetry.collect()
    for key in ("cpu", "mem", "disk", "temps", "usb", "eth", "dp", "gpio", "procs", "info"):
        assert key in s
