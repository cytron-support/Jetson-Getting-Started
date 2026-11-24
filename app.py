#!/usr/bin/env python3
import glob
import json
import os
import platform
import re
import shutil
import socket
import subprocess
import tempfile
import threading
import time
import urllib.error
import urllib.request
from flask import Flask, jsonify, request, send_from_directory

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
STATIC_DIR = os.path.join(BASE_DIR, "static")
app = Flask(__name__, static_folder=STATIC_DIR)

# AI Backend Configuration ("ollama", "openai", "codex", or "local")
AI_BACKEND = os.getenv("AI_BACKEND", "ollama").lower()
OPENAI_API_KEY = os.getenv("OPENAI_API_KEY", "")
_DEFAULT_BASE_URL = (
    "https://api.openai.com/v1/chat/completions"
    if OPENAI_API_KEY
    else "http://127.0.0.1:11434/v1/chat/completions"
)
OPENAI_BASE_URL = os.getenv("OPENAI_BASE_URL", _DEFAULT_BASE_URL)
_DEFAULT_MODEL = (
    "gpt-4o-mini"
    if ("api.openai.com" in OPENAI_BASE_URL and OPENAI_API_KEY)
    else "jetson-spark"
)
OPENAI_MODEL = os.getenv("OPENAI_MODEL", _DEFAULT_MODEL)

CODEX_BIN = os.getenv("CODEX_BIN", "codex")
CODEX_SANDBOX = os.getenv("CODEX_SANDBOX", "read-only")
CODEX_MODEL = os.getenv("CODEX_MODEL", "")

JETSON_SKILL_PATH = os.path.join(
    BASE_DIR, ".github", "skills", "jetson-hardware-assistant", "SKILL.md"
)


def _load_jetson_skill():
    try:
        with open(JETSON_SKILL_PATH, "r", encoding="utf-8") as skill_file:
            content = skill_file.read().strip()
    except OSError as exc:
        raise RuntimeError(f"Unable to load Jetson assistant skill at {JETSON_SKILL_PATH}: {exc}") from exc

    if not content:
        raise RuntimeError(f"Jetson assistant skill is empty: {JETSON_SKILL_PATH}")

    frontmatter = content.split("---", 2)
    if len(frontmatter) == 3:
        content = frontmatter[2].strip()
    return content


JETSON_AGENT_SKILL = _load_jetson_skill()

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


def run(cmd, timeout=3):
    try:
        out = subprocess.check_output(cmd, stderr=subprocess.DEVNULL, timeout=timeout, text=True)
        return out.strip()
    except Exception:
        return ""


def read_file(path):
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as f:
            return f.read().strip()
    except Exception:
        return ""


_KMSG_TTL = 2.0
_kmsg_lock = threading.Lock()
_kmsg_cache = (0.0, "")


def _kernel_log():
    """Return recent kernel log lines, shared across subsystems for a short TTL."""
    global _kmsg_cache
    with _kmsg_lock:
        ts, text = _kmsg_cache
        now = time.monotonic()
        if now - ts > _KMSG_TTL:
            text = run(["journalctl", "-k", "-b", "--no-pager", "-n", "120"], timeout=2)
            _kmsg_cache = (now, text)
        return text


def _nv_tegra_release():
    lines = read_file("/etc/nv_tegra_release").splitlines()
    return lines[0] if lines else ""


def clean(text):
    text = re.sub(r"\x1b\[[0-9;]*m", "", text or "").strip()
    if "</think>" in text:
        text = text.split("</think>", 1)[-1].strip()
    return text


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


def _cpu_usage():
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


def _mem_info():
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


def _disk_info():
    try:
        st = shutil.disk_usage("/")
        pct = round(100.0 * st.used / st.total, 1) if st.total else 0.0
        free_gb = round(st.free / (1024 ** 3), 1)
        return pct, free_gb
    except Exception:
        return None, None


def _temps():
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


def _gpu_load():
    for path in ("/sys/devices/gpu.0/load", "/sys/devices/platform/gpu.0/load"):
        raw = read_file(path)
        if raw.isdigit():
            return round(int(raw) / 10.0, 1)
    return None


def _cpu_freq():
    raw = read_file("/sys/devices/system/cpu/cpu0/cpufreq/scaling_cur_freq")
    return round(int(raw) / 1000.0) if raw.isdigit() else None


def _fan_info():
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


def _power_rails():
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


def _usb_ports():
    """Inspect all 4 physical USB 3.2 Type-A ports via /sys/bus/usb/devices."""
    usb_root = "/sys/bus/usb/devices"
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
        l for l in _kernel_log().splitlines()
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


def _ethernet_info():
    """Inspect Gigabit Ethernet RJ45 port link, speed, IP, and packet error counters."""
    net_root = "/sys/class/net"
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
                return block[5:18].decode("ascii", errors="ignore").strip()
    except Exception:
        pass
    return ""


def _displayport_info():
    """Inspect DisplayPort DRM connector state, EDID monitor name, and supported modes."""
    connectors = sorted(glob.glob("/sys/class/drm/card*-DP-*"))
    if not connectors:
        connectors = sorted(glob.glob("/sys/class/drm/card*-HDMI-*"))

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
        l for l in _kernel_log().splitlines()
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


def _parse_gpioinfo(text):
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


def _gpio_info():
    """Inspect all 40 pins of the Jetson Orin Nano J12 expansion header."""
    claimed_lines = {}
    gpioinfo_out = run(["gpioinfo"], timeout=2)
    if gpioinfo_out:
        claimed_lines = _parse_gpioinfo(gpioinfo_out)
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


def _top_procs():
    out = run(["ps", "-eo", "comm,%cpu,%mem", "--sort=-%cpu"])
    procs = []
    for line in out.splitlines()[1:6]:
        parts = line.split()
        if len(parts) >= 3:
            procs.append({"name": parts[0], "cpu": parts[1], "mem": parts[2]})
    return procs


def _sys_info():
    model = read_file("/proc/device-tree/model").replace("\x00", "") or platform.machine()
    host = socket.gethostname()
    ip_out = run(["hostname", "-I"])
    ip = ip_out.split()[0] if ip_out else "n/a"
    os_name = "Linux"
    for l in read_file("/etc/os-release").splitlines():
        if l.startswith("PRETTY_NAME="):
            os_name = l.split("=", 1)[1].strip('"')
            break
    l4t = _nv_tegra_release() or "n/a"
    return {
        "model": model,
        "host": host,
        "ip": ip,
        "os": os_name,
        "kernel": platform.release(),
        "l4t": l4t,
    }


def snapshot():
    cpu, cores = _cpu_usage()
    mem, mem_total_mb, swap = _mem_info()
    disk, disk_free_gb = _disk_info()
    temps, tmax, tcpu, tgpu = _temps()
    rpm, pwm = _fan_info()
    rails, pwr = _power_rails()
    uptime_raw = read_file("/proc/uptime").split()
    uptime = int(float(uptime_raw[0])) if uptime_raw else 0

    return {
        "cpu": cpu,
        "cores": cores,
        "freq": _cpu_freq(),
        "gpu": _gpu_load(),
        "mem": mem,
        "mem_total_mb": mem_total_mb,
        "swap": swap,
        "disk": disk,
        "disk_free_gb": disk_free_gb,
        "temps": temps,
        "tmax": tmax,
        "tcpu": tcpu,
        "tgpu": tgpu,
        "rpm": rpm,
        "pwm": pwm,
        "rails": rails,
        "pwr": pwr,
        "usb": _usb_ports(),
        "eth": _ethernet_info(),
        "dp": _displayport_info(),
        "gpio": _gpio_info(),
        "procs": _top_procs(),
        "uptime": uptime,
        "info": _sys_info(),
    }


def call_openai(messages):
    """Call local Ollama or OpenAI-compatible /v1/chat/completions endpoint."""
    is_local = "127.0.0.1" in OPENAI_BASE_URL or "localhost" in OPENAI_BASE_URL
    if not OPENAI_API_KEY and not is_local:
        raise RuntimeError("OPENAI_API_KEY is not set.")

    payload = {
        "model": OPENAI_MODEL,
        "messages": messages,
        "temperature": 0.1,
    }
    if is_local:
        payload["reasoning_effort"] = "none"

    headers = {"Content-Type": "application/json"}
    if OPENAI_API_KEY:
        headers["Authorization"] = f"Bearer {OPENAI_API_KEY}"

    req = urllib.request.Request(
        OPENAI_BASE_URL,
        data=json.dumps(payload).encode("utf-8"),
        headers=headers,
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", errors="replace")[:300].strip()
        raise RuntimeError(
            f"LLM endpoint {OPENAI_BASE_URL} returned HTTP {e.code} (model={OPENAI_MODEL}): {detail or e.reason}"
        ) from e
    except (urllib.error.URLError, TimeoutError) as e:
        raise RuntimeError(f"Cannot reach LLM endpoint {OPENAI_BASE_URL} (model={OPENAI_MODEL}): {e}") from e
    except ValueError as e:
        raise RuntimeError(f"LLM endpoint {OPENAI_BASE_URL} returned invalid JSON") from e

    try:
        content = data["choices"][0]["message"]["content"]
    except (KeyError, IndexError, TypeError) as e:
        raise RuntimeError("LLM endpoint returned an unexpected response shape") from e
    answer = clean(content if isinstance(content, str) else "")
    if not answer:
        raise RuntimeError("LLM endpoint returned an empty response.")
    return answer


def call_codex(messages):
    if not shutil.which(CODEX_BIN) and not os.path.isfile(CODEX_BIN):
        raise RuntimeError(f"Codex binary '{CODEX_BIN}' not found.")

    transcript = "\n\n".join(f"{m['role'].upper()}: {m['content']}" for m in messages)
    prompt = (
        "Follow these instructions strictly and answer the latest user message using the provided context:\n\n"
        f"{transcript}"
    )

    out_path = None
    try:
        with tempfile.NamedTemporaryFile(mode="w+", suffix=".txt", delete=False) as tf:
            out_path = tf.name

        cmd = [
            CODEX_BIN,
            "exec",
            "--ephemeral",
            "--skip-git-repo-check",
            "-o",
            out_path,
            "-c",
            f'sandbox_mode="{CODEX_SANDBOX}"',
        ]
        if CODEX_MODEL:
            cmd += ["-m", CODEX_MODEL]
        cmd.append("-")

        proc = subprocess.run(
            cmd,
            input=prompt,
            cwd="/tmp",
            capture_output=True,
            text=True,
            timeout=120,
        )

        file_text = ""
        if os.path.exists(out_path):
            with open(out_path, encoding="utf-8", errors="replace") as f:
                file_text = f.read()

        answer = clean(file_text or proc.stdout or "")
        if proc.returncode != 0 and not answer:
            err_detail = (proc.stderr or proc.stdout or "").strip()
            raise RuntimeError(err_detail or f"codex exited with status {proc.returncode}")
        if not answer:
            raise RuntimeError("Codex returned an empty response.")
        return answer
    finally:
        if out_path and os.path.exists(out_path):
            try:
                os.remove(out_path)
            except Exception:
                pass


def _fmt(val, suffix=""):
    return "n/a" if val is None else f"{val}{suffix}"


def _status_tag(val, warn, crit):
    if val is None:
        return "UNKNOWN"
    if val >= crit:
        return "CRITICAL"
    if val >= warn:
        return "WARNING"
    return "HEALTHY"


def _mentions(text, words):
    """Whole-word match for short keywords, prefix match for longer ones.

    Avoids false hits such as "dp" in "update" or "ip" in "pipeline" while still
    letting "temp" match "temperatures" and "log" match "logs".
    """
    for w in words:
        pattern = rf"\b{re.escape(w)}s?\b" if len(w) <= 3 else rf"\b{re.escape(w)}"
        if re.search(pattern, text):
            return True
    return False


def call_local(messages):
    s = snapshot()
    last_q = ""
    for m in reversed(messages):
        if m.get("role") == "user":
            last_q = str(m.get("content", "")).lower()
            break

    top = s.get("procs") or []
    top_lines = "\n".join(
        f"  • {p['name']}: {p['cpu']}% CPU, {p['mem']}% RAM" for p in top[:5]
    ) or "  • None"

    temps = s.get("temps") or {}
    hottest = max(temps.items(), key=lambda kv: kv[1]) if temps else ("max", s.get("tmax"))
    rails = s.get("rails") or {}
    rails_lines = "\n".join(f"  • {k}: {v} W" for k, v in rails.items()) or "  • n/a"
    cores = s.get("cores") or []
    cores_str = ", ".join(f"C{i}: {round(c)}%" for i, c in enumerate(cores)) or "n/a"
    info = s.get("info") or {}
    usb = s.get("usb") or {}
    eth = s.get("eth") or {}
    dp = s.get("dp") or {}
    gpio = s.get("gpio") or {}

    if _mentions(last_q, ("diagnose", "diagnosis", "health", "status")):
        issues = []
        if (s.get("tmax") or 0) >= 80:
            issues.append(f"High temperature ({s['tmax']} °C)")
        if (s.get("cpu") or 0) >= 85:
            issues.append(f"Heavy CPU load ({s['cpu']}%)")
        if (s.get("mem") or 0) >= 85:
            issues.append(f"High RAM usage ({s['mem']}%)")
        if (s.get("disk") or 0) >= 85:
            issues.append(f"Low disk space ({s['disk_free_gb']} GB free)")
        if s.get("rpm") is not None and s["rpm"] < 200 and (s.get("tmax") or 0) > 65:
            issues.append("Possible fan stall")
        if usb.get("status") in ("warn", "crit"):
            issues.append("USB port error or over-current detected")
        if eth.get("status") in ("warn", "crit"):
            issues.append(f"Ethernet issue: {eth.get('summary')}")
        if dp.get("status") in ("warn", "crit"):
            issues.append(f"DisplayPort issue: {dp.get('summary')}")
        if gpio.get("status") in ("warn", "crit"):
            issues.append("GPIO header conflict detected")

        usb_ports = usb.get("ports") or []
        usb_summary = "\n".join(
            f"  • {p['label']}: {p['device']} [{p['speed']}]" for p in usb_ports
        ) or "  • n/a"

        overall = "ACTION NEEDED" if issues else "HEALTHY"
        issue_block = "\n".join(f"  • {i}" for i in issues) if issues else "  • None — all compute, cooling, and I/O ports healthy."
        fixes = []
        if (s.get("tmax") or 0) >= 75:
            fixes.append("Check heatsink airflow and verify fan RPM scales under load.")
        if (s.get("mem") or 0) >= 80:
            fixes.append("Stop unused Docker containers or reduce batch/workspace size.")
        if (s.get("disk") or 0) >= 80:
            fixes.append("Run `docker system prune` or clear old logs in `/var/log`.")
        if usb.get("status") != "ok":
            fixes.append("Inspect high-draw USB peripherals or check `dmesg` for hub resets.")
        if not fixes:
            fixes.append("No immediate action required. All hardware subsystems and I/O ports are healthy.")

        return (
            f"1. OVERALL STATUS: {overall}\n"
            f"  • Temp (Max): {_fmt(s.get('tmax'), ' °C')} (CPU: {_fmt(s.get('tcpu'), ' °C')}, GPU: {_fmt(s.get('tgpu'), ' °C')})\n"
            f"  • Compute: CPU {_fmt(s.get('cpu'), '%')} @ {_fmt(s.get('freq'), ' MHz')} | GPU {_fmt(s.get('gpu'), '%')}\n"
            f"  • Memory & Disk: RAM {_fmt(s.get('mem'), '%')} | Disk {_fmt(s.get('disk'), '%')} ({_fmt(s.get('disk_free_gb'), ' GB')} free)\n"
            f"  • Cooling & Power: Fan {_fmt(s.get('rpm'), ' RPM')} (PWM {_fmt(s.get('pwm'), '%')}) | Power {_fmt(s.get('pwr'), ' W')}\n\n"
            f"2. I/O PORTS & 40-PIN GPIO\n"
            f"  • Ethernet ({eth.get('iface', 'eth0')}): {eth.get('summary', 'n/a')} (IP: {eth.get('ip', 'n/a')})\n"
            f"  • DisplayPort ({dp.get('connector', 'DP-1')}): {dp.get('summary', 'n/a')}\n"
            f"  • 40-Pin GPIO Header: {gpio.get('summary', 'n/a')}\n"
            f"{usb_summary}\n\n"
            f"3. STRAINED / FAULTY COMPONENTS\n"
            f"{issue_block}\n\n"
            f"4. RECOMMENDED ACTIONS\n"
            + "\n".join(f"  • {f}" for f in fixes)
        )

    if _mentions(last_q, ("usb", "hub", "peripheral", "type-a")):
        u_status = (usb.get("status") or "ok").upper()
        p_lines = "\n".join(
            f"  • {p['label']}: {p['device']} — {p['speed']} [{p['status'].upper()}]"
            for p in (usb.get("ports") or [])
        ) or "  • No USB port data"
        err_lines = "\n".join(f"  • {e}" for e in (usb.get("errors") or [])) or "  • None"
        return (
            f"4× USB 3.2 TYPE-A PORTS REPORT [{u_status}]\n\n"
            f"Connected Devices ({usb.get('connected_count', 0)}/4 ports active):\n"
            f"{p_lines}\n\n"
            f"Kernel USB Errors:\n"
            f"{err_lines}\n\n"
            f"Recommendations:\n"
            f"  • Use a powered USB hub for high-current cameras or NVMe enclosures.\n"
            f"  • Inspect detailed bus topology with `lsusb -t`."
        )

    if _mentions(last_q, ("ethernet", "eth0", "rj45", "lan", "nic", "cable")):
        e_status = (eth.get("status") or "ok").upper()
        return (
            f"GIGABIT ETHERNET PORT REPORT [{e_status}]\n\n"
            f"Interface ({eth.get('iface', 'n/a')}):\n"
            f"  • Status: {eth.get('summary', 'n/a')}\n"
            f"  • IPv4 Address: {eth.get('ip', 'n/a')}\n"
            f"  • MAC Address: {eth.get('mac', 'n/a')}\n"
            f"  • Link Speed / Duplex: {_fmt(eth.get('speed'), ' Mbps')} / {eth.get('duplex', 'n/a')}\n\n"
            f"Packet Counters:\n"
            f"  • RX / TX Errors: {eth.get('rx_errors', 0)} / {eth.get('tx_errors', 0)}\n"
            f"  • RX / TX Dropped: {eth.get('rx_dropped', 0)} / {eth.get('tx_dropped', 0)}\n\n"
            f"Recommendations:\n"
            f"  • Use Cat5e/Cat6 cabling for full 1000 Mbps full-duplex negotiation.\n"
            f"  • Run `ethtool {eth.get('iface', 'eth0')}` for low-level PHY diagnostics."
        )

    if _mentions(last_q, ("display", "dp", "monitor", "hdmi", "edid", "resolution", "screen")):
        d_status = (dp.get("status") or "ok").upper()
        modes_str = ", ".join(dp.get("modes") or []) or "None"
        return (
            f"DISPLAYPORT OUTPUT REPORT [{d_status}]\n\n"
            f"Connector ({dp.get('connector', 'DP-1')}):\n"
            f"  • Status: {dp.get('summary', 'n/a')}\n"
            f"  • Monitor (EDID): {dp.get('monitor', 'None')}\n"
            f"  • Active Resolution: {dp.get('resolution', 'Disconnected')}\n"
            f"  • Supported Modes: {modes_str}\n\n"
            f"Recommendations:\n"
            f"  • If using HDMI, use an active DisplayPort-to-HDMI adapter.\n"
            f"  • Inspect live display outputs with `xrandr --query`."
        )

    if _mentions(last_q, ("gpio", "pin", "header", "j12", "i2c", "spi", "uart", "pwm")):
        g_status = (gpio.get("status") or "ok").upper()
        pins = gpio.get("pins") or []
        active_pins = [p for p in pins if p.get("mode") == "ACTIVE"]
        active_str = "\n".join(
            f"  • Pin {p['pin']:02d} ({p['name']} / {p['tegra']}): {p['state']}" for p in active_pins
        ) or "  • No signal pins currently claimed (all 28 signal pins ready)"
        return (
            f"40-PIN GPIO EXPANSION HEADER (J12) REPORT [{g_status}]\n\n"
            f"Header Overview:\n"
            f"  • Total Pins: 40 (28 Signal/Bus · 2× 3.3V · 2× 5.0V · 8× GND)\n"
            f"  • Active Signal Lines: {gpio.get('active_count', 0)}/28\n\n"
            f"Claimed / Active Pins:\n"
            f"{active_str}\n\n"
            f"Recommendations:\n"
            f"  • All signal pins operate at 3.3V logic levels—do not apply 5V directly to GPIO pins.\n"
            f"  • Configure pinmux settings via `sudo /opt/nvidia/jetson-io/jetson-io.py`."
        )

    if _mentions(last_q, ("hot", "temp", "cool", "fan", "thermal", "heat", "throttle")):
        t_status = _status_tag(s.get("tmax"), 70, 85)
        zone_lines = "\n".join(f"  • {k}: {v} °C" for k, v in temps.items()) or "  • n/a"
        return (
            f"THERMAL & COOLING REPORT [{t_status}]\n\n"
            f"Key Readings:\n"
            f"  • Hottest Sensor: {hottest[0]} at {_fmt(hottest[1], ' °C')}\n"
            f"  • CPU / GPU Temp: {_fmt(s.get('tcpu'), ' °C')} / {_fmt(s.get('tgpu'), ' °C')}\n"
            f"  • Fan Speed: {_fmt(s.get('rpm'), ' RPM')} (PWM: {_fmt(s.get('pwm'), '%')})\n"
            f"  • Total Power: {_fmt(s.get('pwr'), ' W')}\n\n"
            f"All Thermal Zones:\n"
            f"{zone_lines}\n\n"
            f"Busiest Processes:\n"
            f"{top_lines}"
        )

    if _mentions(last_q, ("cpu", "gpu", "core", "stress", "process", "load", "slow", "lag")):
        c_status = _status_tag(s.get("cpu"), 80, 95)
        return (
            f"COMPUTE & PROCESS REPORT [{c_status}]\n\n"
            f"Utilization:\n"
            f"  • CPU Average: {_fmt(s.get('cpu'), '%')} @ {_fmt(s.get('freq'), ' MHz')}\n"
            f"  • Per-Core Load: {cores_str}\n"
            f"  • GPU Load: {_fmt(s.get('gpu'), '%')}\n\n"
            f"Top 5 Processes:\n"
            f"{top_lines}"
        )

    if _mentions(last_q, ("memory", "ram", "swap", "oom")):
        m_status = _status_tag(s.get("mem"), 80, 92)
        used_mb = round((s.get("mem_total_mb") or 0) * (s.get("mem") or 0) / 100)
        return (
            f"MEMORY & SWAP REPORT [{m_status}]\n\n"
            f"Usage:\n"
            f"  • RAM Used: {_fmt(s.get('mem'), '%')} (~{used_mb} / {_fmt(s.get('mem_total_mb'), ' MB')})\n"
            f"  • Swap Used: {_fmt(s.get('swap'), '%')}\n\n"
            f"Top Processes:\n"
            f"{top_lines}"
        )

    if _mentions(last_q, ("disk", "storage", "ssd", "nvme", "space", "full")):
        d_status = _status_tag(s.get("disk"), 80, 92)
        return (
            f"STORAGE REPORT [{d_status}]\n\n"
            f"Root Filesystem (/):\n"
            f"  • Used: {_fmt(s.get('disk'), '%')}\n"
            f"  • Free Space: {_fmt(s.get('disk_free_gb'), ' GB')}"
        )

    if _mentions(last_q, ("power", "watt", "rail", "vrm", "ina3221", "psu", "volt")):
        p_status = _status_tag(s.get("pwr"), 20, 26)
        return (
            f"POWER & INA3221 RAILS REPORT [{p_status}]\n\n"
            f"Power Draw:\n"
            f"  • Total Input (VDD_IN): {_fmt(s.get('pwr'), ' W')}\n\n"
            f"Rail Breakdown:\n"
            f"{rails_lines}"
        )

    if _mentions(last_q, ("log", "error", "service", "systemd", "fail", "crash", "journal")):
        errs = [
            l
            for l in run(["journalctl", "-p", "3", "-b", "--no-pager", "-n", "6"], timeout=2).splitlines()
            if l and not l.startswith("--")
        ]
        failed = [
            l.split()[0]
            for l in run(["systemctl", "--failed", "--no-legend", "--plain"], timeout=2).splitlines()
            if l.strip()
        ]
        failed_block = "\n".join(f"  • {u}" for u in failed) if failed else "  • None"
        err_block = "\n".join(f"  • {e}" for e in errs) if errs else "  • None"
        return (
            f"SYSTEM LOGS & SERVICES REPORT\n\n"
            f"Failed Systemd Units:\n"
            f"{failed_block}\n\n"
            f"Recent Boot Errors (Priority 3):\n"
            f"{err_block}"
        )

    if _mentions(last_q, ("info", "ip", "network", "host", "os", "kernel", "uptime", "version")):
        hrs = s["uptime"] // 3600
        mins = (s["uptime"] % 3600) // 60
        return (
            f"SYSTEM & NETWORK INFO\n\n"
            f"Device:\n"
            f"  • Model: {info.get('model', 'Jetson')}\n"
            f"  • Hostname: {info.get('host', 'n/a')}\n"
            f"  • Local IP: {info.get('ip', 'n/a')}\n"
            f"  • Uptime: {hrs}h {mins}m\n\n"
            f"Software:\n"
            f"  • OS: {info.get('os', 'n/a')}\n"
            f"  • Kernel: {info.get('kernel', 'n/a')}\n"
            f"  • L4T: {info.get('l4t', 'n/a')}"
        )

    return (
        "Out of scope. I only answer questions about NVIDIA Jetson hardware, "
        "electronics, embedded engineering, and troubleshooting for this system."
    )


def ask_ai(messages):
    if AI_BACKEND in ("ollama", "openai"):
        return call_openai(messages)
    if AI_BACKEND == "codex":
        try:
            return call_codex(messages)
        except Exception as exc:
            app.logger.warning("Codex backend failed, using local report: %s", exc)
            return call_local(messages)
    if AI_BACKEND != "local":
        app.logger.warning("Unknown AI_BACKEND %r, using local report", AI_BACKEND)
    return call_local(messages)


MAX_HISTORY_MESSAGES = 20
MAX_MESSAGE_CHARS = 8000
ALLOWED_ROLES = ("user", "assistant")


@app.route("/")
def index():
    return send_from_directory(STATIC_DIR, "index.html")


@app.route("/favicon.ico")
def favicon():
    return "", 204


@app.route("/api/stats")
def api_stats():
    return jsonify(snapshot())


@app.route("/api/scan", methods=["GET"])
def api_scan():
    failed = [
        l.split()[0]
        for l in run(["systemctl", "--failed", "--no-legend", "--plain"], timeout=2).splitlines()
        if l.strip()
    ]
    errors = [
        l
        for l in run(["journalctl", "-p", "3", "-b", "--no-pager", "-n", "8"], timeout=2).splitlines()
        if l and not l.startswith("--")
    ]
    l4t = _nv_tegra_release() or "not found"
    cuda_found = os.path.exists("/usr/local/cuda") or bool(shutil.which("nvcc"))
    return jsonify({
        "failed": failed,
        "errors": errors,
        "jetpack": l4t,
        "cuda": cuda_found,
        "usb": _usb_ports(),
        "eth": _ethernet_info(),
        "dp": _displayport_info(),
        "gpio": _gpio_info(),
    })


@app.route("/api/diagnose", methods=["POST", "GET"])
def api_diagnose():
    try:
        s = snapshot()
        messages = [
            {
                "role": "system",
                "content": (
                    f"{JETSON_AGENT_SKILL}\n\n"
                    "Diagnose compute, thermals, memory, storage, power, all 4 USB ports, "
                    "Gigabit Ethernet, DisplayPort, and all 40 GPIO header pins using this telemetry JSON:\n"
                    f"{json.dumps(s)}"
                ),
            },
            {
                "role": "user",
                "content": "Diagnose this Jetson now, including all 4 USB ports, Ethernet, DisplayPort, and all 40 GPIO pins.",
            },
        ]
        ans = ask_ai(messages)
        return jsonify({"reply": ans, "answer": ans, "response": ans, "diagnosis": ans})
    except Exception as e:
        return jsonify({"error": f"AI backend error: {e}"}), 500


@app.route("/api/chat", methods=["POST"])
def api_chat():
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify({"error": "Request body must be a JSON object"}), 400

    history = body.get("messages") or []
    if not history:
        single = (
            body.get("message")
            or body.get("prompt")
            or body.get("question")
            or body.get("query")
            or body.get("text")
            or ""
        )
        if not isinstance(single, str):
            return jsonify({"error": "Message must be a string"}), 400
        single = single.strip()
        if single:
            history = [{"role": "user", "content": single}]

    if not isinstance(history, list) or not history:
        return jsonify({"error": "Messages must be a non-empty array"}), 400
    if any(
        not isinstance(message, dict)
        or not isinstance(message.get("role"), str)
        or not isinstance(message.get("content"), str)
        for message in history
    ):
        return jsonify({"error": "Each message must have string role and content fields"}), 400
    if any(message["role"] not in ALLOWED_ROLES for message in history):
        return jsonify({"error": "Message role must be 'user' or 'assistant'"}), 400
    if any(len(message["content"]) > MAX_MESSAGE_CHARS for message in history):
        return jsonify({"error": f"Message content exceeds {MAX_MESSAGE_CHARS} characters"}), 400

    history = [
        {"role": message["role"], "content": message["content"]}
        for message in history[-MAX_HISTORY_MESSAGES:]
    ]
    if history[-1]["role"] != "user":
        return jsonify({"error": "The last message must come from the user"}), 400

    try:
        s = snapshot()
        messages = [
            {
                "role": "system",
                "content": (
                    f"{JETSON_AGENT_SKILL}\n\n"
                    f"Live Jetson telemetry JSON:\n{json.dumps(s)}"
                ),
            }
        ] + history
        ans = ask_ai(messages)
        return jsonify({"reply": ans, "answer": ans, "response": ans, "diagnosis": ans})
    except Exception as e:
        return jsonify({"error": f"AI backend error: {e}"}), 500


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.getenv("PORT", "5000")), debug=False)