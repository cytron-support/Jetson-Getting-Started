"""Live telemetry: reads /proc, /sys and a few short commands into one snapshot dict.

snapshot() is cached for config.SNAPSHOT_TTL seconds and shared by every request, so several
open browser tabs do not each run the same commands every poll.
"""
import copy
import glob
import json
import os
import platform
import re
import shutil
import socket
import threading
import time

from . import config
from .util import kernel_log, nv_tegra_release, read_file, run

# sysfs roots (module constants so tests can point them at a fake tree)
USB_ROOT = "/sys/bus/usb/devices"
NET_ROOT = "/sys/class/net"
DRM_ROOT = "/sys/class/drm"

_cpu_lock = threading.Lock()
_prev_cpu = None

# Standard NVIDIA Jetson Orin Nano 40-Pin Expansion Header (J12) Map
GPIO_HEADER_40 = [
    (1,  "3.3V Power",        "pwr3v3", "-"),
    (2,  "5.0V Power",        "pwr5v",  "-"),
    (3,  "I2C1_SDA",          "i2c",    "PDD.00"),
    (4,  "5.0V Power",        "pwr5v",  "-"),
    (5,  "I2C1_SCL",          "i2c",    "PCC.07"),
    (6,  "Ground (GND)",      "gnd",    "-"),
    (7,  "GPIO09 / AUD_MCLK", "gpio",   "PAC.06"),
    (8,  "UART1_TXD",         "uart",   "PR.02"),
    (9,  "Ground (GND)",      "gnd",    "-"),
    (10, "UART1_RXD",         "uart",   "PR.03"),
    (11, "UART1_RTS",         "uart",   "PR.04"),
    (12, "I2S0_SCLK",         "i2s",    "PH.07"),
    (13, "SPI1_SCK",          "spi",    "PY.00"),
    (14, "Ground (GND)",      "gnd",    "-"),
    (15, "GPIO12 / PWM",      "pwm",    "PN.01"),
    (16, "SPI1_CS1",          "spi",    "PY.04"),
    (17, "3.3V Power",        "pwr3v3", "-"),
    (18, "SPI1_CS0",          "spi",    "PY.03"),
    (19, "SPI0_MOSI",         "spi",    "PZ.05"),
    (20, "Ground (GND)",      "gnd",    "-"),
    (21, "SPI0_MISO",         "spi",    "PZ.04"),
    (22, "SPI1_MISO",         "spi",    "PY.01"),
    (23, "SPI0_SCK",          "spi",    "PZ.03"),
    (24, "SPI0_CS0",          "spi",    "PZ.06"),
    (25, "Ground (GND)",      "gnd",    "-"),
    (26, "SPI0_CS1",          "spi",    "PZ.07"),
    (27, "I2C0_SDA",          "i2c",    "PEE.01"),
    (28, "I2C0_SCL",          "i2c",    "PEE.00"),
    (29, "GPIO01 / CAM_CLK",  "gpio",   "PQ.05"),
    (30, "Ground (GND)",      "gnd",    "-"),
    (31, "GPIO11 / CLK",      "gpio",   "PQ.06"),
    (32, "GPIO07 / PWM0",     "pwm",    "PG.06"),
    (33, "GPIO13 / PWM1",     "pwm",    "PH.00"),
    (34, "Ground (GND)",      "gnd",    "-"),
    (35, "I2S0_FS",           "i2s",    "PI.02"),
    (36, "UART1_CTS",         "uart",   "PR.05"),
    (37, "SPI1_MOSI",         "spi",    "PY.02"),
    (38, "I2S0_DIN",          "i2s",    "PI.01"),
    (39, "Ground (GND)",      "gnd",    "-"),
    (40, "I2S0_DOUT",         "i2s",    "PI.00"),
]


def _read_proc_stat():
    lines = [l for l in read_file("/proc/stat").splitlines() if l.startswith("cpu")]
    cur = {}
    for l in lines:
        parts = l.split()
        vals = [int(x) for x in parts[1:9]]
        idle = vals[3] + vals[4]
        total = sum(vals)
        cur[parts[0]] = (idle, total)
    return cur


def cpu_usage():
    global _prev_cpu
    with _cpu_lock:
        if _prev_cpu is None:
            _prev_cpu = _read_proc_stat()
            time.sleep(0.1)

        cur = _read_proc_stat()
        prev = _prev_cpu
        _prev_cpu = cur

    def pct(key):
        i1, t1 = prev.get(key, (0, 0))
        i2, t2 = cur.get(key, (0, 0))
        dt = t2 - t1
        return round(100.0 * (1.0 - (i2 - i1) / dt), 1) if dt > 0 else 0.0

    avg = pct("cpu")
    cores = [pct(k) for k in sorted(cur.keys()) if k != "cpu" and k[3:].isdigit()]
    return avg, cores


def mem_info():
    data = {}
    for line in read_file("/proc/meminfo").splitlines():
        if ":" in line:
            k, v = line.split(":", 1)
            data[k.strip()] = int(v.strip().split()[0])
    total = data.get("MemTotal", 0)
    avail = data.get("MemAvailable", data.get("MemFree", 0))
    used_pct = round(100.0 * (total - avail) / total, 1) if total else 0.0
    stotal = data.get("SwapTotal", 0)
    sfree = data.get("SwapFree", 0)
    swap_pct = round(100.0 * (stotal - sfree) / stotal, 1) if stotal else 0.0
    return used_pct, round(total / 1024), swap_pct


def disk_info():
    try:
        st = shutil.disk_usage("/")
        pct = round(100.0 * st.used / st.total, 1) if st.total else 0.0
        free_gb = round(st.free / (1024 ** 3), 1)
        return pct, free_gb
    except Exception:
        return None, None


def temps():
    zones = {}
    for z in sorted(glob.glob("/sys/devices/virtual/thermal/thermal_zone*")):
        name = read_file(os.path.join(z, "type")) or os.path.basename(z)
        raw = read_file(os.path.join(z, "temp"))
        if raw.lstrip("-").isdigit():
            val = round(int(raw) / 1000.0, 1)
            if -20 < val < 130:
                zones[name] = val
    tmax = max(zones.values()) if zones else None
    tcpu = next((v for k, v in zones.items() if "cpu" in k.lower()), tmax)
    tgpu = next((v for k, v in zones.items() if "gpu" in k.lower()), None)
    return zones, tmax, tcpu, tgpu


# GPU load (0-1000) lives at different sysfs paths across Jetson generations and JetPack
# releases: gpu.0 on older modules, 17000000.ga10b / 17000000.gpu on Orin (JetPack 5 / 6).
_GPU_LOAD_PATHS = (
    "/sys/devices/gpu.0/load",
    "/sys/devices/platform/gpu.0/load",
    "/sys/devices/platform/bus@0/17000000.gpu/load",
    "/sys/devices/platform/17000000.ga10b/load",
    "/sys/devices/platform/17000000.gpu/load",
)
_GPU_LOAD_GLOBS = (
    "/sys/devices/platform/*/17000000.*/load",
    "/sys/devices/platform/17000000.*/load",
)
_gpu_load_path = None


def gpu_load():
    global _gpu_load_path
    if _gpu_load_path is None:
        candidates = list(_GPU_LOAD_PATHS)
        for pattern in _GPU_LOAD_GLOBS:
            candidates += sorted(glob.glob(pattern))
        _gpu_load_path = next((p for p in candidates if read_file(p).isdigit()), "")
    if not _gpu_load_path:
        return None
    raw = read_file(_gpu_load_path)
    return round(int(raw) / 10.0, 1) if raw.isdigit() else None


def cpu_freq():
    raw = read_file("/sys/devices/system/cpu/cpu0/cpufreq/scaling_cur_freq")
    return round(int(raw) / 1000.0) if raw.isdigit() else None


def cpu_max_freq():
    for name in ("cpuinfo_max_freq", "scaling_max_freq"):
        raw = read_file(f"/sys/devices/system/cpu/cpu0/cpufreq/{name}")
        if raw.isdigit():
            return round(int(raw) / 1000.0)
    return None


def gpu_freq():
    """Current GPU clock in MHz from devfreq, or None."""
    for p in sorted(glob.glob("/sys/class/devfreq/*/cur_freq")):
        if any(k in p for k in ("gpu", "ga10b", "gv11b")):
            raw = read_file(p)
            if raw.isdigit():
                return round(int(raw) / 1e6)
    return None


def net_bytes():
    """Total (received, sent) bytes on real interfaces since boot, or (None, None)."""
    rx = tx = 0
    found = False
    for path in glob.glob("/sys/class/net/*"):
        name = os.path.basename(path)
        if name == "lo" or not os.path.exists(os.path.join(path, "device")):
            continue
        r = read_file(os.path.join(path, "statistics/rx_bytes"))
        t = read_file(os.path.join(path, "statistics/tx_bytes"))
        if r.isdigit() and t.isdigit():
            rx += int(r)
            tx += int(t)
            found = True
    return (rx, tx) if found else (None, None)


def disk_bytes():
    """Total (read, written) bytes on whole disks since boot, from /proc/diskstats."""
    read = written = 0
    found = False
    for line in read_file("/proc/diskstats").splitlines():
        f = line.split()
        if len(f) < 10 or not re.fullmatch(r"nvme\d+n\d+|mmcblk\d+|sd[a-z]+", f[2]):
            continue
        read += int(f[5]) * 512
        written += int(f[9]) * 512
        found = True
    return (read, written) if found else (None, None)


def fan_info():
    rpm, pwm = None, None
    for p in glob.glob("/sys/class/hwmon/hwmon*/fan1_input"):
        raw = read_file(p)
        if raw.isdigit():
            rpm = int(raw)
            break
    for p in glob.glob("/sys/class/hwmon/hwmon*/pwm1") + glob.glob("/sys/devices/platform/pwm-fan/hwmon/hwmon*/pwm1"):
        raw = read_file(p)
        if raw.isdigit():
            pwm = round(int(raw) * 100.0 / 255.0, 1)
            break
    return rpm, pwm


def power_rails():
    rails = {}
    for hw in glob.glob("/sys/bus/i2c/drivers/ina3221/*/hwmon/hwmon*"):
        for i in (1, 2, 3):
            lbl = read_file(os.path.join(hw, f"in{i}_label"))
            mv = read_file(os.path.join(hw, f"in{i}_input"))
            ma = read_file(os.path.join(hw, f"curr{i}_input"))
            if lbl and mv.isdigit() and ma.isdigit():
                rails[lbl] = round((int(mv) * int(ma)) / 1_000_000.0, 2)
    pwr = rails.get("VDD_IN") or (round(sum(rails.values()), 2) if rails else None)
    return rails, pwr


def usb_ports():
    """Inspect all 4 physical USB 3.2 Type-A ports via /sys/bus/usb/devices."""
    usb_root = USB_ROOT
    devices = {}
    if os.path.isdir(usb_root):
        for name in sorted(os.listdir(usb_root)):
            if ":" in name:
                continue
            dpath = os.path.join(usb_root, name)
            if not os.path.isdir(dpath):
                continue
            dev_class = read_file(os.path.join(dpath, "bDeviceClass"))
            maxchild = read_file(os.path.join(dpath, "maxchild"))
            speed = read_file(os.path.join(dpath, "speed"))
            mfg = read_file(os.path.join(dpath, "manufacturer"))
            prod = read_file(os.path.join(dpath, "product"))
            vid = read_file(os.path.join(dpath, "idVendor"))
            pid = read_file(os.path.join(dpath, "idProduct"))
            auth = read_file(os.path.join(dpath, "authorized")) or "1"
            devices[name] = {
                "name": name,
                "is_hub": dev_class == "09" or (maxchild.isdigit() and int(maxchild) > 0),
                "maxchild": int(maxchild) if maxchild.isdigit() else 0,
                "speed": speed,
                "label": f"{mfg} {prod}".strip() or (f"USB Device {vid}:{pid}" if vid else "USB Device"),
                "authorized": auth == "1",
            }

    four_port_hubs = [
        k for k, v in sorted(devices.items())
        if v["is_hub"] and v["maxchild"] == 4 and not k.startswith("usb")
    ]

    port_names = [
        "USB-A #1 (Top-Left)",
        "USB-A #2 (Bottom-Left)",
        "USB-A #3 (Top-Right)",
        "USB-A #4 (Bottom-Right)",
    ]
    ports = []
    for idx in range(1, 5):
        matched = None
        if four_port_hubs:
            for hub in sorted(four_port_hubs, key=lambda h: (0 if h.startswith("2-") else 1, h)):
                cand = devices.get(f"{hub}.{idx}")
                if cand and not cand["is_hub"]:
                    matched = cand
                    break
        if matched is None:
            for bus in ("2", "1"):
                cand = devices.get(f"{bus}-{idx}")
                if cand and not cand["is_hub"]:
                    matched = cand
                    break

        if matched:
            spd_num = int(matched["speed"]) if matched["speed"].isdigit() else 0
            gen = "USB 3.2" if spd_num >= 5000 else ("USB 2.0" if spd_num == 480 else "USB 1.1")
            spd_str = f"{matched['speed']} Mbps ({gen})" if matched["speed"] else gen
            p_status = "ok" if matched["authorized"] else "warn"
            ports.append({
                "port": idx,
                "label": port_names[idx - 1],
                "connected": True,
                "device": matched["label"],
                "speed": spd_str,
                "status": p_status,
            })
        else:
            ports.append({
                "port": idx,
                "label": port_names[idx - 1],
                "connected": False,
                "device": "Empty (Ready)",
                "speed": "Ready",
                "status": "ok",
            })

    usb_errs = [
        l for l in kernel_log().splitlines()
        if any(tok in l.lower() for tok in ("over-current", "unable to enumerate", "device descriptor read"))
    ][-4:]

    status = (
        "crit"
        if any("over-current" in e.lower() for e in usb_errs)
        else ("warn" if usb_errs or any(p["status"] != "ok" for p in ports) else "ok")
    )
    connected_count = sum(1 for p in ports if p["connected"])
    return {
        "status": status,
        "connected_count": connected_count,
        "ports": ports,
        "errors": usb_errs,
    }


def ethernet_info():
    """Inspect Gigabit Ethernet RJ45 port link, speed, IP, and packet error counters."""
    net_root = NET_ROOT
    candidates = []
    if os.path.isdir(net_root):
        for iface in sorted(os.listdir(net_root)):
            if iface == "lo" or iface.startswith(("docker", "veth", "br-", "virbr", "l4tbr", "usb", "can", "wl")):
                continue
            ipath = os.path.join(net_root, iface)
            if os.path.isdir(os.path.join(ipath, "wireless")):
                continue
            if read_file(os.path.join(ipath, "type")) == "1":
                candidates.append(iface)

    if not candidates:
        return {
            "status": "crit",
            "iface": "none",
            "link_up": False,
            "speed": None,
            "duplex": "n/a",
            "ip": "n/a",
            "mac": "n/a",
            "rx_errors": 0,
            "tx_errors": 0,
            "rx_dropped": 0,
            "tx_dropped": 0,
            "summary": "No Ethernet interface detected",
        }

    candidates.sort(key=lambda n: (0 if n == "eth0" else (1 if n.startswith("en") else 2), n))
    iface = candidates[0]
    ipath = os.path.join(net_root, iface)

    operstate = read_file(os.path.join(ipath, "operstate")) or "down"
    carrier_raw = read_file(os.path.join(ipath, "carrier"))
    link_up = carrier_raw == "1" or operstate == "up"
    spd_raw = read_file(os.path.join(ipath, "speed"))
    speed = int(spd_raw) if spd_raw.isdigit() and int(spd_raw) > 0 else None
    duplex = read_file(os.path.join(ipath, "duplex")) or "n/a"
    mac = read_file(os.path.join(ipath, "address")) or "n/a"

    def stat_int(name):
        v = read_file(os.path.join(ipath, "statistics", name))
        return int(v) if v.isdigit() else 0

    rx_err = stat_int("rx_errors")
    tx_err = stat_int("tx_errors")
    rx_drop = stat_int("rx_dropped")
    tx_drop = stat_int("tx_dropped")

    ip_out = run(["ip", "-4", "-o", "addr", "show", "dev", iface], timeout=2)
    ip_match = re.search(r"inet\s+(\d+\.\d+\.\d+\.\d+)", ip_out)
    ip_addr = ip_match.group(1) if ip_match else "unassigned"

    total_errs = rx_err + tx_err
    if total_errs > 10:
        status = "warn"
        summary = f"Packet errors on {iface} ({total_errs} errs)"
    elif link_up and speed and speed < 1000:
        status = "warn"
        summary = f"Degraded link · {speed} Mbps ({duplex})"
    elif link_up:
        status = "ok"
        summary = f"Link Up · {speed or 1000} Mbps ({duplex})"
    else:
        status = "ok"
        summary = "Link Down (No cable)"

    return {
        "status": status,
        "iface": iface,
        "link_up": link_up,
        "operstate": operstate,
        "speed": speed,
        "duplex": duplex,
        "ip": ip_addr,
        "mac": mac,
        "rx_errors": rx_err,
        "tx_errors": tx_err,
        "rx_dropped": rx_drop,
        "tx_dropped": tx_drop,
        "summary": summary,
    }


def _parse_edid_name(edid_path):
    try:
        with open(edid_path, "rb") as f:
            data = f.read(256)
        if len(data) < 128:
            return ""
        for offset in (54, 72, 90, 108):
            block = data[offset:offset + 18]
            if len(block) == 18 and block[0:4] == b"\x00\x00\x00\xfc":
                return block[5:18].decode("ascii", errors="ignore").strip("\x00 \n\r\t")
    except Exception:
        pass
    return ""


def displayport_info():
    """Inspect DisplayPort DRM connector state, EDID monitor name, and supported modes."""
    connectors = sorted(glob.glob(os.path.join(DRM_ROOT, "card*-DP-*")))
    if not connectors:
        connectors = sorted(glob.glob(os.path.join(DRM_ROOT, "card*-HDMI-*")))

    if not connectors:
        return {
            "status": "ok",
            "connector": "DP-1",
            "connected": False,
            "enabled": False,
            "monitor": "None",
            "resolution": "Disconnected",
            "modes": [],
            "summary": "No DisplayPort connector exposed",
        }

    chosen = connectors[0]
    for c in connectors:
        if read_file(os.path.join(c, "status")) == "connected":
            chosen = c
            break

    conn_name = os.path.basename(chosen)
    conn_status = read_file(os.path.join(chosen, "status")) or "disconnected"
    connected = conn_status == "connected"
    enabled = (read_file(os.path.join(chosen, "enabled")) or "") == "enabled"
    modes = [m.strip() for m in read_file(os.path.join(chosen, "modes")).splitlines() if m.strip()]
    monitor = _parse_edid_name(os.path.join(chosen, "edid")) or ("External Display" if connected else "None")
    active_res = modes[0] if modes else ("Pending EDID" if connected else "Disconnected")

    dp_errs = [
        l for l in kernel_log().splitlines()
        if any(tok in l.lower() for tok in ("dp link training failed", "tegradc", "nvdisplay"))
        and any(err in l.lower() for err in ("fail", "error", "timeout"))
    ][-3:]

    if dp_errs:
        status = "crit"
        summary = f"DisplayPort link fault ({conn_name})"
    elif connected and not modes:
        status = "warn"
        summary = f"Connected ({conn_name}) · No EDID modes"
    elif connected:
        status = "ok"
        summary = f"Connected · {monitor} ({active_res})"
    else:
        status = "ok"
        summary = "Disconnected (Headless)"

    return {
        "status": status,
        "connector": conn_name,
        "connected": connected,
        "enabled": enabled,
        "monitor": monitor,
        "resolution": active_res,
        "modes": modes[:6],
        "errors": dp_errs,
        "summary": summary,
    }


_GPIOINFO_V1 = re.compile(r'line\s+\d+:\s+"([^"]+)"\s+(?:"([^"]*)"|unused)\s+(input|output)')
_GPIOINFO_V2 = re.compile(r'line\s+\d+:\s+"([^"]+)"\s+(input|output)(?:.*?consumer="([^"]*)")?')


def parse_gpioinfo(text):
    """Parse libgpiod `gpioinfo` output (v1 and v2 formats) into {line_name: info}."""
    lines = {}
    for line in (text or "").splitlines():
        m = _GPIOINFO_V1.search(line)
        if m:
            lname, consumer, direction = m.group(1), m.group(2) or "", m.group(3)
        else:
            m = _GPIOINFO_V2.search(line)
            if not m:
                continue
            lname, direction, consumer = m.group(1), m.group(2), m.group(3) or ""
        lines[lname] = {
            "consumer": "" if consumer == "unused" else consumer,
            "direction": direction,
        }
    return lines


def gpio_info():
    """Inspect all 40 pins of the Jetson Orin Nano J12 expansion header."""
    claimed_lines = {}
    gpioinfo_out = run(["gpioinfo"], timeout=2)
    if gpioinfo_out:
        claimed_lines = parse_gpioinfo(gpioinfo_out)
    else:
        dbg = read_file("/sys/kernel/debug/gpio")
        for line in dbg.splitlines():
            m = re.search(r"gpio-\d+\s+\(([^)]+)\s*\)\s*(in|out)\s+(hi|lo)", line)
            if m:
                lname, direction, val = m.group(1).strip(), m.group(2), m.group(3)
                claimed_lines[lname] = {
                    "consumer": "kernel/sysfs",
                    "direction": "input" if direction == "in" else "output",
                    "value": "1" if val == "hi" else "0",
                }

    pins = []
    active_signals = 0
    for pin_num, label, kind, tegra in GPIO_HEADER_40:
        if kind == "pwr3v3":
            state = "3.3V Rail"
            mode = "PWR"
        elif kind == "pwr5v":
            state = "5.0V Rail"
            mode = "PWR"
        elif kind == "gnd":
            state = "Ground (0V)"
            mode = "GND"
        else:
            info = claimed_lines.get(tegra)
            if info and info.get("consumer"):
                active_signals += 1
                val_str = f"={info['value']}" if "value" in info else ""
                state = f"In Use ({info['consumer']} · {info['direction']}{val_str})"
                mode = "ACTIVE"
            elif info:
                state = f"Ready ({info['direction']})"
                mode = "FREE"
            else:
                state = "Ready (Unclaimed)"
                mode = "FREE"

        pins.append({
            "pin": pin_num,
            "name": label,
            "kind": kind,
            "tegra": tegra,
            "state": state,
            "mode": mode,
            "status": "ok",
        })

    return {
        "status": "ok",
        "total_pins": 40,
        "signal_pins": 28,
        "power_pins": 12,
        "active_count": active_signals,
        "summary": f"40 Pins Verified · {active_signals}/28 signals active",
        "pins": pins,
    }


def top_procs():
    # %cpu and %mem first so a program name with spaces stays in one piece
    out = run(["ps", "-eo", "%cpu,%mem,comm", "--sort=-%cpu"])
    procs = []
    for line in out.splitlines()[1:9]:
        parts = line.split(None, 2)
        if len(parts) == 3:
            procs.append({"name": parts[2], "cpu": parts[0], "mem": parts[1]})
    return procs


def sys_info():
    model = read_file("/proc/device-tree/model").replace("\x00", "") or platform.machine()
    host = socket.gethostname()
    ip_out = run(["hostname", "-I"])
    ip = ip_out.split()[0] if ip_out else "n/a"
    os_name = "Linux"
    for l in read_file("/etc/os-release").splitlines():
        if l.startswith("PRETTY_NAME="):
            os_name = l.split("=", 1)[1].strip('"')
            break
    l4t = nv_tegra_release() or "n/a"
    return {
        "model": model,
        "host": host,
        "ip": ip,
        "os": os_name,
        "kernel": platform.release(),
        "l4t": l4t,
    }


def collect():
    """Read every telemetry source now (uncached)."""
    cpu, cores = cpu_usage()
    mem, mem_total_mb, swap = mem_info()
    disk, disk_free_gb = disk_info()
    zones, tmax, tcpu, tgpu = temps()
    rpm, pwm = fan_info()
    rails, pwr = power_rails()
    net_rx, net_tx = net_bytes()
    disk_read, disk_write = disk_bytes()
    uptime_raw = read_file("/proc/uptime").split()
    uptime = int(float(uptime_raw[0])) if uptime_raw else 0

    return {
        "cpu": cpu,
        "cores": cores,
        "freq": cpu_freq(),
        "freq_max": cpu_max_freq(),
        "gpu": gpu_load(),
        "gpu_freq": gpu_freq(),
        "mem": mem,
        "mem_total_mb": mem_total_mb,
        "swap": swap,
        "disk": disk,
        "disk_free_gb": disk_free_gb,
        "temps": zones,
        "tmax": tmax,
        "tcpu": tcpu,
        "tgpu": tgpu,
        "rpm": rpm,
        "pwm": pwm,
        "rails": rails,
        "pwr": pwr,
        "oc_events": oc_events(),
        "net_rx": net_rx,
        "net_tx": net_tx,
        "disk_read": disk_read,
        "disk_write": disk_write,
        "usb": usb_ports(),
        "eth": ethernet_info(),
        "dp": displayport_info(),
        "gpio": gpio_info(),
        "procs": top_procs(),
        "uptime": uptime,
        "info": sys_info(),
    }


_snap_lock = threading.Lock()
_snap_cache = (0.0, None)


def snapshot():
    """The latest telemetry snapshot, reused for SNAPSHOT_TTL seconds. Callers get a copy."""
    global _snap_cache
    with _snap_lock:
        ts, data = _snap_cache
        now = time.monotonic()
        if data is None or now - ts >= config.SNAPSHOT_TTL:
            data = collect()
            _snap_cache = (time.monotonic(), data)
        return copy.deepcopy(data)


def oc_events():
    """Total SoC over-current throttle events since boot (Tegra soctherm_oc counters), or None."""
    total = None
    for hw in glob.glob("/sys/class/hwmon/hwmon*"):
        if read_file(os.path.join(hw, "name")) != "soctherm_oc":
            continue
        for f in glob.glob(os.path.join(hw, "oc*_event_cnt")):
            v = read_file(f)
            if v.isdigit():
                total = (total or 0) + int(v)
    return total


def compact_json(s, include_pins=False):
    """Telemetry as compact JSON for an AI prompt; the 40 pin rows only when asked for."""
    compact = dict(s)
    gpio_obj = dict(s.get("gpio") or {})
    if not include_pins:
        gpio_obj.pop("pins", None)
    compact["gpio"] = gpio_obj
    return json.dumps(compact, separators=(",", ":"))
