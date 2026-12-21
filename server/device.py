"""Slow-changing facts about the board: serial number, software versions, disks, network.

Read once per visit to the My Jetson tab (cached for a minute), not on every telemetry poll.
Every reader returns None, "" or an empty list when the information is not there.
"""
import copy
import glob
import json
import os
import re
import shutil
import threading
import time

from .util import nv_tegra_release, read_file, run

_TTL = 60.0
NET_ROOT = "/sys/class/net"
_lock = threading.Lock()
_cache = (0.0, None)

# Interfaces that are plumbing, not connections a person plugs in.
_SKIP_IFACE = re.compile(r"^(lo|docker|veth|br-|virbr|tun|tap|dummy|rndis)")


def serial_number():
    return read_file("/proc/device-tree/serial-number").replace("\x00", "") or None


def _package_version(names):
    """Version of the first installed package among `names`, without the build suffix."""
    for name in names:
        out = run(["dpkg-query", "-W", "-f=${Version}", name], timeout=2)
        if out:
            return re.split(r"[+~-]", out, maxsplit=1)[0]
    return None


def cuda_version():
    data = read_file("/usr/local/cuda/version.json")
    if data:
        try:
            return json.loads(data)["cuda"]["version"]
        except (ValueError, KeyError, TypeError):
            pass
    nvcc = shutil.which("nvcc") or "/usr/local/cuda/bin/nvcc"
    m = re.search(r"release (\d+(?:\.\d+)*)", run([nvcc, "--version"], timeout=3))
    return m.group(1) if m else None


def software_versions():
    return {
        "jetpack": _package_version(["nvidia-jetpack"]),
        "l4t": _package_version(["nvidia-l4t-core"]),
        "cuda": cuda_version(),
        "tensorrt": _package_version(["tensorrt", "libnvinfer10", "libnvinfer8"]),
        "cudnn": _package_version(["libcudnn9-cuda-12", "libcudnn8", "libcudnn9"]),
    }


def storage_devices():
    """Whole disks (NVMe, SD card, USB drives) from lsblk, newest kernel naming first."""
    out = run(["lsblk", "-J", "-d", "-b", "-o", "NAME,MODEL,SIZE,TRAN,TYPE"], timeout=3)
    try:
        rows = json.loads(out).get("blockdevices", [])
    except (ValueError, AttributeError):
        return []
    disks = []
    for r in rows:
        name = r.get("name") or ""
        if r.get("type") != "disk" or name.startswith(("zram", "ram", "loop")):
            continue
        size = r.get("size")
        size_gb = round(int(size) / 1e9) if str(size).isdigit() else None
        if name.startswith("nvme"):
            bus = "NVMe"
        elif name.startswith("mmcblk"):
            bus = "SD card"
        else:
            bus = (r.get("tran") or "").upper() or "Disk"
        disks.append({
            "name": name,
            "model": (r.get("model") or "").strip() or None,
            "size_gb": size_gb,
            "bus": bus,
        })
    return disks


def _ipv4(iface):
    m = re.search(r"inet (\d+\.\d+\.\d+\.\d+)", run(["ip", "-4", "-o", "addr", "show", "dev", iface], timeout=2))
    return m.group(1) if m else None


def wifi_status():
    """The connected Wi-Fi network as {"ssid", "signal"} (signal in %), or None, via NetworkManager."""
    for line in run(["nmcli", "-t", "-f", "ACTIVE,SSID,SIGNAL", "dev", "wifi"], timeout=3).splitlines():
        active, _, rest = line.partition(":")
        if active != "yes":
            continue
        ssid, _, signal = rest.rpartition(":")
        return {"ssid": ssid.replace("\\:", ":") or None, "signal": int(signal) if signal.isdigit() else None}
    return None


def bluetooth_status():
    """{"present", "powered"} from bluetoothctl; present is False when there is no controller."""
    out = run(["bluetoothctl", "show"], timeout=3)
    if not out or "Controller" not in out:
        return {"present": False, "powered": False}
    return {"present": True, "powered": "Powered: yes" in out}


def cameras():
    """Video capture devices the kernel exposes (CSI ribbon cameras and USB webcams)."""
    found = []
    for path in sorted(glob.glob("/sys/class/video4linux/video*"), key=lambda p: int(re.sub(r"\D", "", p) or 0)):
        name = read_file(os.path.join(path, "name"))
        # each camera lists a second node for metadata; only the first node can capture
        if read_file(os.path.join(path, "index")) not in ("", "0"):
            continue
        if name:
            found.append({"device": "/dev/" + os.path.basename(path), "name": name})
    return found


def network_interfaces():
    """Wired, Wi-Fi and USB interfaces that have real hardware behind them."""
    nets = []
    for path in sorted(glob.glob(os.path.join(NET_ROOT, "*"))):
        name = os.path.basename(path)
        if _SKIP_IFACE.match(name) or not os.path.exists(os.path.join(path, "device")):
            continue
        wifi = os.path.isdir(os.path.join(path, "wireless"))
        speed = read_file(os.path.join(path, "speed"))
        link = wifi_status() if wifi and read_file(os.path.join(path, "operstate")) == "up" else None
        nets.append({
            "name": name,
            "kind": "Wi-Fi" if wifi else "Ethernet",
            "state": read_file(os.path.join(path, "operstate")) or "unknown",
            "mac": read_file(os.path.join(path, "address")) or None,
            "ip": _ipv4(name),
            "speed": int(speed) if speed.lstrip("-").isdigit() and int(speed) > 0 else None,
            "ssid": link["ssid"] if link else None,
            "signal": link["signal"] if link else None,
        })
    return nets


def collect():
    return {
        "serial": serial_number(),
        "software": software_versions(),
        "storage": storage_devices(),
        "network": network_interfaces(),
        "bluetooth": bluetooth_status(),
        "cameras": cameras(),
        "release": nv_tegra_release() or None,
    }


def device_info():
    """The board's slow-changing facts, reused for a minute. Callers get a copy."""
    global _cache
    with _lock:
        ts, data = _cache
        now = time.monotonic()
        if data is None or now - ts >= _TTL:
            data = collect()
            _cache = (time.monotonic(), data)
        return copy.deepcopy(data)
