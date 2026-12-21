"""Board facts (serial, software, disks, network) parse from lsblk, dpkg and sysfs, and degrade to empty."""
import json

from server import device, telemetry


def test_storage_devices_keep_real_disks_only(monkeypatch):
    lsblk = {
        "blockdevices": [
            {"name": "nvme0n1", "model": "Samsung 980 ", "size": "500107862016", "tran": "nvme", "type": "disk"},
            {"name": "mmcblk0", "model": None, "size": "64021856256", "tran": None, "type": "disk"},
            {"name": "zram0", "model": None, "size": "1000000000", "tran": None, "type": "disk"},
            {"name": "loop3", "model": None, "size": "1000000", "tran": None, "type": "loop"},
        ]
    }
    monkeypatch.setattr(device, "run", lambda cmd, timeout=3: json.dumps(lsblk))
    disks = device.storage_devices()
    assert [d["name"] for d in disks] == ["nvme0n1", "mmcblk0"]
    assert disks[0] == {"name": "nvme0n1", "model": "Samsung 980", "size_gb": 500, "bus": "NVMe"}
    assert disks[1]["bus"] == "SD card" and disks[1]["model"] is None


def test_storage_devices_survive_bad_output(monkeypatch):
    monkeypatch.setattr(device, "run", lambda cmd, timeout=3: "not json")
    assert device.storage_devices() == []


def test_package_version_drops_the_build_suffix(monkeypatch):
    monkeypatch.setattr(device, "run", lambda cmd, timeout=3: "6.2+b77" if cmd[-1] == "nvidia-jetpack" else "")
    assert device._package_version(["nvidia-jetpack"]) == "6.2"
    assert device._package_version(["missing"]) is None


def test_network_interfaces_skip_virtual_ones(tmp_path, monkeypatch):
    for name, kind in (("eth0", None), ("wlan0", "wireless"), ("docker0", None), ("lo", None)):
        d = tmp_path / name
        d.mkdir()
        (d / "operstate").write_text("up\n")
        (d / "address").write_text("aa:bb:cc:dd:ee:ff\n")
        (d / "speed").write_text("1000\n")
        if name in ("eth0", "wlan0"):
            (d / "device").mkdir()
        if kind:
            (d / kind).mkdir()
    monkeypatch.setattr(device, "NET_ROOT", str(tmp_path))
    monkeypatch.setattr(device, "_ipv4", lambda name: "192.168.1.5")
    nets = device.network_interfaces()
    assert {n["name"]: n["kind"] for n in nets} == {"eth0": "Ethernet", "wlan0": "Wi-Fi"}


def test_device_info_is_cached_and_copied(monkeypatch):
    calls = []
    monkeypatch.setattr(device, "collect", lambda: calls.append(1) or {"serial": "X"})
    monkeypatch.setattr(device, "_cache", (0.0, None))
    a = device.device_info()
    a["serial"] = "changed"
    assert device.device_info()["serial"] == "X"
    assert len(calls) == 1


def test_api_device_runs_on_any_machine(client):
    body = client.get("/api/device").get_json()
    for key in ("serial", "software", "storage", "network"):
        assert key in body


def test_top_procs_keep_names_with_spaces(monkeypatch):
    out = "%CPU %MEM COMMAND\n 12.3  4.1 Web Content\n  0.5  0.2 systemd"
    monkeypatch.setattr(telemetry, "run", lambda cmd, timeout=3: out)
    assert telemetry.top_procs() == [
        {"name": "Web Content", "cpu": "12.3", "mem": "4.1"},
        {"name": "systemd", "cpu": "0.5", "mem": "0.2"},
    ]


def test_collect_has_the_new_readings():
    s = telemetry.collect()
    for key in ("freq_max", "gpu_freq", "oc_events", "net_rx", "net_tx", "disk_read", "disk_write"):
        assert key in s


def test_wifi_status_reads_the_active_network(monkeypatch):
    out = "no:Neighbour:40\nyes:Home\\: 5G:73\nno:Other:20"
    monkeypatch.setattr(device, "run", lambda cmd, timeout=3: out)
    assert device.wifi_status() == {"ssid": "Home: 5G", "signal": 73}
    monkeypatch.setattr(device, "run", lambda cmd, timeout=3: "no:Neighbour:40")
    assert device.wifi_status() is None


def test_bluetooth_status(monkeypatch):
    monkeypatch.setattr(device, "run", lambda cmd, timeout=3: "Controller AA:BB (public)\n\tPowered: yes")
    assert device.bluetooth_status() == {"present": True, "powered": True}
    monkeypatch.setattr(device, "run", lambda cmd, timeout=3: "")
    assert device.bluetooth_status() == {"present": False, "powered": False}


def test_cameras_list_capture_nodes_only(tmp_path, monkeypatch):
    for node, name, index in (("video0", "vi-output, imx219 9-0010", "0"), ("video1", "vi-output, imx219 9-0010", "1"), ("video2", "UVC Camera", "0")):
        d = tmp_path / node
        d.mkdir()
        (d / "name").write_text(name + "\n")
        (d / "index").write_text(index + "\n")
    real_glob = device.glob.glob
    monkeypatch.setattr(device.glob, "glob", lambda p: real_glob(str(tmp_path / "video*")) if "video4linux" in p else real_glob(p))
    names = [c["name"] for c in device.cameras()]
    assert names == ["vi-output, imx219 9-0010", "UVC Camera"]
