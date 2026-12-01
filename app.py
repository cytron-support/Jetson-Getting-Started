#!/usr/bin/env python3
import atexit
import glob
import json
import os
import platform
import re
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from flask import Flask, jsonify, request, send_from_directory

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
STATIC_DIR = os.path.join(BASE_DIR, "static")
app = Flask(__name__, static_folder=STATIC_DIR)

JETSON_SCOPE_PROMPT = (
    "You are the NVIDIA Jetson Orin Nano Assistant for this device: a concise, professional "
    "hardware, systems, software and AI engineer. Treat EVERY question as in scope unless it is "
    "plainly unrelated to computers, electronics or technology. In scope includes, without limit: "
    "the Jetson Orin Nano and the wider Jetson family (specs, carrier board, ports, 40-pin header, "
    "M.2, CSI cameras, power modes, cooling), JetPack/L4T/SDK Manager, flashing and recovery, boot "
    "media, firmware; the Linux operating system on the device (system logs, journalctl, failed "
    "services, systemd, processes, packages, users, permissions, storage, networking, Wi-Fi, SSH, "
    "security, updates, shell commands and scripts); software and programming on the device "
    "(Python, C/C++, Docker, containers, CUDA, cuDNN, TensorRT, DeepStream, VPI, Isaac, ROS, "
    "OpenCV, GStreamer); AI and machine learning (running LLMs and vision models, Ollama, "
    "llama.cpp, vLLM, Jetson AI Lab, model optimisation); cameras, displays, USB and peripherals; "
    "electronics (GPIO, I2C, SPI, UART, PWM, CAN, power rails, sensors, motors); and the "
    "dashboard application itself. Anything about this device's health, logs, services, "
    "temperatures, performance or the live telemetry below is ALWAYS in scope. Ground answers in "
    "the telemetry and logs provided when relevant, give specific values and commands, be honest "
    "when unsure or when a spec depends on the module variant (4 GB/8 GB, Super) or JetPack "
    "version, and keep replies short and well structured. "
    "Format: begin with one plain sentence that answers the question, then use short '## ' "
    "section headings. Under a heading write facts as '- **Name:** detail' lines and procedures as "
    "numbered lines '1. do this', always with real names and values, never placeholder words. "
    "Example: '## Connect to Wi-Fi' then '- **List networks:** run `nmcli device wifi list`' then "
    "'1. Run `nmcli device wifi connect SSID password PASS`'. Put commands in backticks. No "
    "emojis, tables, horizontal rules, italics or other markup. Only quote readings that appear in "
    "the telemetry or logs provided; never invent values or claim a state you were not given. "
    "Refuse ONLY when the question is clearly unrelated to technology, for example cooking, "
    "sports, politics, celebrity gossip or small talk. If you are unsure whether a question is in "
    "scope, answer it. Never refuse questions about logs, services, errors, Linux, networking, "
    "software, AI or this device. When you must refuse, reply ONLY with: "
    "'Out of scope. I only answer questions about the Jetson Orin Nano and the technology around it: hardware, Linux, software, AI and electronics.'"
)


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
    else "nemotron-3-nano:4b"
)
OPENAI_MODEL = os.getenv("OPENAI_MODEL", _DEFAULT_MODEL)

# Token budget shown in the chat usage bar. The web UI auto-resets the
# conversation when it fills, so the assistant never runs out of room.
CHAT_CONTEXT_LIMIT = int(os.getenv("CHAT_CONTEXT_LIMIT", "8192"))
_usage = threading.local()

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


def _chat_completions(url, key, model, messages, local):
    """POST to an OpenAI-compatible /v1/chat/completions endpoint and return the cleaned answer."""
    payload = {"model": model, "messages": messages, "temperature": 0.1}
    if local:
        payload["reasoning_effort"] = "none"

    headers = {"Content-Type": "application/json"}
    if key:
        headers["Authorization"] = f"Bearer {key}"

    req = urllib.request.Request(
        url, data=json.dumps(payload).encode("utf-8"), headers=headers, method="POST"
    )
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", errors="replace")[:300].strip()
        raise RuntimeError(
            f"LLM endpoint {url} returned HTTP {e.code} (model={model}): {detail or e.reason}"
        ) from e
    except (urllib.error.URLError, TimeoutError) as e:
        raise RuntimeError(f"Cannot reach LLM endpoint {url} (model={model}): {e}") from e
    except ValueError as e:
        raise RuntimeError(f"LLM endpoint {url} returned invalid JSON") from e

    _usage.value = data.get("usage") if isinstance(data.get("usage"), dict) else None
    try:
        content = data["choices"][0]["message"]["content"]
    except (KeyError, IndexError, TypeError) as e:
        raise RuntimeError("LLM endpoint returned an unexpected response shape") from e
    answer = clean(content if isinstance(content, str) else "")
    if not answer:
        raise RuntimeError("LLM endpoint returned an empty response.")
    return answer


def call_openai(messages):
    """Call local Ollama or OpenAI-compatible endpoint configured through the environment."""
    is_local = "127.0.0.1" in OPENAI_BASE_URL or "localhost" in OPENAI_BASE_URL
    if not OPENAI_API_KEY and not is_local:
        raise RuntimeError("OPENAI_API_KEY is not set.")
    return _chat_completions(OPENAI_BASE_URL, OPENAI_API_KEY, OPENAI_MODEL, messages, is_local)


def call_codex(messages, model=None):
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
        if model or CODEX_MODEL:
            cmd += ["-m", model or CODEX_MODEL]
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
        "Out of scope. I only answer questions about the Jetson Orin Nano and the technology "
        "around it: hardware, Linux, software, AI and electronics."
    )


# ---------------------------------------------------------------------------
# Selectable AI providers. The browser picks provider + model per request; API keys
# for cloud providers are stored server-side (0600) and never sent back to the browser.
# ---------------------------------------------------------------------------
AI_KEYS_FILE = os.getenv("AI_KEYS_FILE", os.path.expanduser("~/.config/macmini/ai_keys.json"))
OPENAI_CLOUD_URL = os.getenv("OPENAI_CLOUD_URL", "https://api.openai.com/v1")
ANTHROPIC_URL = os.getenv("ANTHROPIC_URL", "https://api.anthropic.com/v1")
ANTHROPIC_VERSION = "2023-06-01"
ANTHROPIC_MAX_TOKENS = int(os.getenv("ANTHROPIC_MAX_TOKENS", "1024"))
_KEY_ENV = {"openai": "OPENAI_API_KEY", "anthropic": "ANTHROPIC_API_KEY"}
_keys_lock = threading.Lock()
_MODEL_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,99}$")
_KEY_RE = re.compile(r"^[\x21-\x7e]{8,512}$")  # printable, no whitespace

_FALLBACK_MODELS = {
    "openai": ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini", "gpt-4.1"],
    "anthropic": ["claude-sonnet-5-5", "claude-opus-5-5", "claude-haiku-5-5"],
    "codex": [],
}


def _load_keys():
    try:
        with open(AI_KEYS_FILE, encoding="utf-8") as f:
            data = json.load(f)
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def set_api_key(provider, key):
    """Persist (or, with an empty key, remove) a provider's API key. File is mode 0600."""
    with _keys_lock:
        keys = _load_keys()
        if key:
            keys[provider] = key
        else:
            keys.pop(provider, None)
        os.makedirs(os.path.dirname(AI_KEYS_FILE), mode=0o700, exist_ok=True)
        tmp = AI_KEYS_FILE + ".tmp"
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(keys, f)
        os.replace(tmp, AI_KEYS_FILE)


def get_api_key(provider):
    """(key, source) where source is 'saved', 'env' or None. Saved keys win over the environment."""
    saved = _load_keys().get(provider)
    if isinstance(saved, str) and saved:
        return saved, "saved"
    env = os.getenv(_KEY_ENV.get(provider, ""), "")
    return (env, "env") if env else ("", None)


def _require_key(provider):
    key, _ = get_api_key(provider)
    if not key:
        raise MissingKey(provider)
    return key


class MissingKey(RuntimeError):
    def __init__(self, provider):
        super().__init__(f"{provider} needs an API key. Add one in the AI panel.")
        self.provider = provider


def _http_json(url, headers=None, payload=None, timeout=120):
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    hdrs = {"Content-Type": "application/json", **(headers or {})}
    req = urllib.request.Request(url, data=data, headers=hdrs, method="POST" if data else "GET")
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _release_local_models():
    """Best-effort: evict every model Ollama holds in RAM. Returns [{'name', 'size_mb'}] freed."""
    freed = []
    for m in _ollama_loaded() or []:
        try:
            _ollama_call("/api/generate", {"model": m["name"], "keep_alive": 0}, timeout=15)
            freed.append(m)
        except (urllib.error.URLError, OSError, ValueError):
            pass
    return freed


def _call_ollama_provider(messages, model):
    url = OLLAMA_API + "/v1/chat/completions"
    return _chat_completions(url, "", model or OPENAI_MODEL, messages, True)


def _call_openai_provider(messages, model):
    key = _require_key("openai")
    url = OPENAI_CLOUD_URL.rstrip("/") + "/chat/completions"
    return _chat_completions(url, key, model or _FALLBACK_MODELS["openai"][0], messages, False)


def _anthropic_messages(messages):
    """Split the system prompt out and coerce history to Anthropic's strict user/assistant alternation."""
    system = "\n\n".join(m["content"] for m in messages if m["role"] == "system")
    turns = []
    for m in messages:
        if m["role"] not in ("user", "assistant"):
            continue
        if turns and turns[-1]["role"] == m["role"]:
            turns[-1]["content"] += "\n\n" + m["content"]
        elif turns or m["role"] == "user":  # must start with a user turn
            turns.append({"role": m["role"], "content": m["content"]})
    return system, turns


def _call_anthropic_provider(messages, model):
    key = _require_key("anthropic")
    model = model or _FALLBACK_MODELS["anthropic"][0]
    system, turns = _anthropic_messages(messages)
    payload = {"model": model, "max_tokens": ANTHROPIC_MAX_TOKENS, "messages": turns}
    if system:
        payload["system"] = system
    url = ANTHROPIC_URL.rstrip("/") + "/messages"
    try:
        data = _http_json(url, {"x-api-key": key, "anthropic-version": ANTHROPIC_VERSION}, payload)
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", errors="replace")[:300].strip()
        raise RuntimeError(f"Anthropic API returned HTTP {e.code} (model={model}): {detail or e.reason}") from e
    except (urllib.error.URLError, TimeoutError) as e:
        raise RuntimeError(f"Cannot reach Anthropic API (model={model}): {e}") from e
    except ValueError as e:
        raise RuntimeError("Anthropic API returned invalid JSON") from e

    u = data.get("usage") if isinstance(data.get("usage"), dict) else None
    _usage.value = {"total_tokens": u.get("input_tokens", 0) + u.get("output_tokens", 0)} if u else None
    blocks = data.get("content") if isinstance(data.get("content"), list) else []
    text = "".join(b.get("text", "") for b in blocks if isinstance(b, dict) and b.get("type") == "text")
    answer = clean(text)
    if not answer:
        raise RuntimeError("Anthropic API returned an empty response.")
    return answer


def _codex_logged_in():
    """True/False from `codex login status`, or None when the CLI is missing."""
    if not shutil.which(CODEX_BIN) and not os.path.isfile(CODEX_BIN):
        return None
    try:
        proc = subprocess.run([CODEX_BIN, "login", "status"], capture_output=True, text=True, timeout=8)
    except (OSError, subprocess.SubprocessError):
        return False
    return proc.returncode == 0 and "not logged in" not in (proc.stdout + proc.stderr).lower()


class NeedsLogin(RuntimeError):
    def __init__(self, provider="codex"):
        super().__init__("Codex is not signed in. Use Sign in in the AI panel.")
        self.provider = provider


# Codex sign-in from the dashboard: runs `codex login --device-auth`, which prints a URL and a
# one-time code. The user opens the URL in any browser and enters the code; no redirect to this
# device is needed, so it works headless and from another machine.
CODEX_LOGIN_TTL = 900  # the code expires after 15 minutes
_ANSI_RE = re.compile(r"\x1b\[[0-9;?]*[A-Za-z]")
_CODEX_URL_RE = re.compile(r"https://(?:[A-Za-z0-9-]+\.)*openai\.com/[^\s\x1b]*")
_CODEX_CODE_RE = re.compile(r"\b[A-Z0-9]{4,5}-[A-Z0-9]{4,6}\b")
_codex_login = {"state": "idle", "url": "", "code": "", "error": "", "proc": None, "started": 0.0}
_codex_login_lock = threading.Lock()


def _parse_codex_login(text):
    """(url, code) found in `codex login --device-auth` output ('' when not present yet)."""
    text = _ANSI_RE.sub("", text)
    url = _CODEX_URL_RE.search(text)
    code = _CODEX_CODE_RE.search(text)
    return (url.group(0) if url else ""), (code.group(0) if code else "")


def _codex_login_reader(proc):
    buf = ""
    for line in proc.stdout:
        buf += _ANSI_RE.sub("", line)
        url, code = _parse_codex_login(buf)
        with _codex_login_lock:
            if _codex_login["proc"] is proc:
                _codex_login.update(url=url, code=code)
    rc = proc.wait()
    with _codex_login_lock:
        if _codex_login["proc"] is not proc or _codex_login["state"] != "pending":
            return
        if rc == 0:
            _codex_login["state"] = "done"
        else:
            tail = [l.strip() for l in buf.splitlines() if l.strip()]
            _codex_login.update(state="error", error=(tail[-1] if tail else "Sign-in failed")[:200])


def _codex_login_stop(state, error="", only_proc=None):
    """End a pending sign-in (cancel/expire). Caller holds no lock."""
    with _codex_login_lock:
        proc = _codex_login["proc"]
        if only_proc is not None and proc is not only_proc:
            return  # a timer from an earlier attempt
        if _codex_login["state"] == "pending":
            _codex_login.update(state=state, error=error)
    if proc and proc.poll() is None:
        proc.kill()


def _codex_login_view():
    with _codex_login_lock:
        st = dict(_codex_login)
    pending = st["state"] == "pending"
    return {"state": st["state"], "url": st["url"], "code": st["code"], "error": st["error"],
            "expires_in": max(0, int(CODEX_LOGIN_TTL - (time.time() - st["started"]))) if pending else 0}


@app.route("/api/ai/codex/login", methods=["GET", "POST", "DELETE"])
def api_codex_login():
    if request.method == "GET":
        return jsonify(_codex_login_view())
    if not _same_origin():
        return jsonify({"error": "Cross-origin requests are not allowed"}), 403
    if request.method == "DELETE":
        _codex_login_stop("cancelled")
        return jsonify(_codex_login_view())

    logged_in = _codex_logged_in()
    if logged_in is None:
        return jsonify({"error": "Codex CLI is not installed"}), 404
    if logged_in:
        return jsonify({"error": "Codex is already signed in"}), 409
    with _codex_login_lock:
        running = _codex_login["state"] == "pending" and _codex_login["proc"] and _codex_login["proc"].poll() is None
        if not running:
            try:
                proc = subprocess.Popen([CODEX_BIN, "login", "--device-auth"], stdout=subprocess.PIPE,
                                        stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, text=True,
                                        cwd=os.path.expanduser("~"))
            except OSError as exc:
                return jsonify({"error": f"Cannot start Codex sign-in: {exc}"}), 500
            _codex_login.update(state="pending", url="", code="", error="", proc=proc, started=time.time())
            threading.Thread(target=_codex_login_reader, args=(proc,), daemon=True).start()
            timer = threading.Timer(CODEX_LOGIN_TTL, _codex_login_stop, args=("expired", "The code expired", proc))
            timer.daemon = True
            timer.start()
    deadline = time.time() + 12  # give the CLI a moment to print the link and code
    while time.time() < deadline:
        view = _codex_login_view()
        if view["state"] != "pending" or (view["url"] and view["code"]):
            break
        time.sleep(0.2)
    return jsonify(_codex_login_view())


@app.route("/api/ai/codex/logout", methods=["POST"])
def api_codex_logout():
    if not _same_origin():
        return jsonify({"error": "Cross-origin requests are not allowed"}), 403
    if _codex_logged_in() is None:
        return jsonify({"error": "Codex CLI is not installed"}), 404
    _codex_login_stop("cancelled")  # drop any half-finished sign-in too
    try:
        proc = subprocess.run([CODEX_BIN, "logout"], capture_output=True, text=True, timeout=15,
                              cwd=os.path.expanduser("~"))
    except (OSError, subprocess.SubprocessError) as exc:
        return jsonify({"error": f"Codex sign-out failed: {exc}"}), 500
    if proc.returncode != 0:
        detail = _ANSI_RE.sub("", (proc.stderr or proc.stdout or "").strip())[-200:]
        return jsonify({"error": detail or "Codex sign-out failed"}), 500
    return jsonify({"ok": True, "signed_in": bool(_codex_logged_in())})


def _list_models(provider):
    """(models, error). Live list from the provider when possible, else a curated fallback."""
    fallback = _FALLBACK_MODELS.get(provider, [])
    try:
        if provider == "ollama":
            tags = _ollama_call("/api/tags", timeout=3).get("models", [])
            return [m.get("name") or m.get("model") for m in tags if m.get("name") or m.get("model")], None
        if provider == "openai":
            data = _http_json(OPENAI_CLOUD_URL.rstrip("/") + "/models",
                              {"Authorization": f"Bearer {_require_key('openai')}"}, timeout=10)
            ids = sorted(m["id"] for m in data.get("data", [])
                         if re.match(r"^(gpt-|o\d|chatgpt-)", m.get("id", ""))
                         and not re.search(r"audio|realtime|transcribe|tts|image|embed|moderation|search", m["id"]))
            return ids or fallback, None
        if provider == "anthropic":
            data = _http_json(ANTHROPIC_URL.rstrip("/") + "/models?limit=100",
                              {"x-api-key": _require_key("anthropic"), "anthropic-version": ANTHROPIC_VERSION},
                              timeout=10)
            ids = [m["id"] for m in data.get("data", []) if m.get("id")]
            return ids or fallback, None
    except MissingKey:
        return fallback, None
    except Exception as exc:  # network / auth problems: still let the user pick a known model
        return fallback, str(exc)
    return fallback, None


def _call_codex_provider(messages, model):
    try:
        return call_codex(messages, model or None)
    except RuntimeError as exc:
        if _codex_logged_in() is False:
            raise NeedsLogin() from exc
        raise


def _call_local_provider(messages, _model):
    return call_local(messages)


# id -> label, runs on this device?, needs an API key?, context window (tokens), call function
PROVIDERS = {
    "ollama": {"label": "Local (Ollama)", "cloud": False, "needs_key": False,
               "limit": None, "call": _call_ollama_provider},
    "openai": {"label": "OpenAI", "cloud": True, "needs_key": True,
               "limit": 128000, "call": _call_openai_provider},
    "anthropic": {"label": "Claude (Anthropic)", "cloud": True, "needs_key": True,
                  "limit": 200000, "call": _call_anthropic_provider},
    "codex": {"label": "Codex CLI", "cloud": True, "needs_key": False,
              "limit": 128000, "call": _call_codex_provider},
    "local": {"label": "Built-in report (no LLM)", "cloud": False, "needs_key": False,
              "limit": None, "call": _call_local_provider},
}


def _default_provider():
    return AI_BACKEND if AI_BACKEND in PROVIDERS else "local"


def _usage_payload(messages, answer, provider=None):
    """Token usage for the last call; falls back to a ~4 chars/token estimate."""
    u = getattr(_usage, "value", None) or {}
    used = u.get("total_tokens")
    if not used:
        chars = sum(len(str(m.get("content", ""))) for m in messages) + len(answer or "")
        used = chars // 4
    limit = (PROVIDERS.get(provider) or {}).get("limit") or CHAT_CONTEXT_LIMIT
    return {"used": int(used), "limit": limit}


def ask_ai(messages, provider=None, model=None):
    """Answer with an explicitly chosen provider, or the AI_BACKEND default when none is given."""
    _usage.value = None
    if provider:
        if PROVIDERS[provider]["cloud"]:
            _release_local_models()  # the local model is idle now; give its RAM back
        return PROVIDERS[provider]["call"](messages, model)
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


def _read_selection(body):
    """(provider, model, error_response) from a request body. provider None = server default."""
    provider = body.get("provider")
    model = body.get("model")
    if provider in (None, ""):
        return None, None, None
    if not isinstance(provider, str) or provider not in PROVIDERS:
        return None, None, (jsonify({"error": f"Unknown provider {provider!r}"}), 400)
    if model in (None, ""):
        return provider, None, None
    if not isinstance(model, str) or not _MODEL_RE.match(model):
        return None, None, (jsonify({"error": "Invalid model name"}), 400)
    return provider, model, None


def _ai_error(exc):
    if isinstance(exc, NeedsLogin):
        return jsonify({"error": str(exc), "needs_login": True, "provider": exc.provider}), 401
    if isinstance(exc, MissingKey):
        return jsonify({"error": str(exc), "needs_key": True, "provider": exc.provider}), 401
    return jsonify({"error": f"AI backend error: {exc}"}), 500


@app.route("/api/ai/providers")
def api_ai_providers():
    codex_ok = _codex_logged_in()
    out = []
    for pid, p in PROVIDERS.items():
        item = {"id": pid, "label": p["label"], "cloud": p["cloud"], "needs_key": p["needs_key"],
                "limit": p["limit"] or CHAT_CONTEXT_LIMIT, "configured": True, "key_source": None,
                "key_hint": None, "available": True, "detail": ""}
        if p["needs_key"]:
            key, source = get_api_key(pid)
            item.update(configured=bool(key), key_source=source,
                        key_hint=("…" + key[-4:]) if key and source == "saved" else None)
        if pid == "codex":
            item["available"] = codex_ok is not None
            item["configured"] = bool(codex_ok)
            item["detail"] = ("Logged in" if codex_ok else
                              "Not signed in" if codex_ok is False else "Codex CLI not installed")
        if pid == "ollama":
            item["available"] = _ollama_loaded() is not None
            item["detail"] = "" if item["available"] else "Ollama is not running"
        out.append(item)
    return jsonify({"providers": out, "default": {"provider": _default_provider(),
                                                  "model": OPENAI_MODEL if _default_provider() == "ollama" else ""}})


@app.route("/api/ai/models")
def api_ai_models():
    provider = request.args.get("provider", "")
    if provider not in PROVIDERS:
        return jsonify({"error": "Unknown provider"}), 400
    models, err = _list_models(provider)
    return jsonify({"provider": provider, "models": models, "warning": err})


@app.route("/api/ai/release-local", methods=["POST"])
def api_ai_release_local():
    if not _same_origin():
        return jsonify({"error": "Cross-origin requests are not allowed"}), 403
    freed = _release_local_models()
    return jsonify({"freed": freed, "freed_mb": sum(m["size_mb"] for m in freed)})


@app.route("/api/ai/key", methods=["POST", "DELETE"])
def api_ai_key():
    if not _same_origin():
        return jsonify({"error": "Cross-origin requests are not allowed"}), 403
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify({"error": "Request body must be a JSON object"}), 400
    provider = body.get("provider")
    if provider not in _KEY_ENV:
        return jsonify({"error": "That provider does not use an API key"}), 400
    if request.method == "DELETE":
        set_api_key(provider, "")
        return jsonify({"ok": True})
    key = body.get("key")
    if not isinstance(key, str) or not _KEY_RE.match(key.strip()):
        return jsonify({"error": "That does not look like an API key"}), 400
    set_api_key(provider, key.strip())
    return jsonify({"ok": True})


MAX_HISTORY_MESSAGES = int(os.getenv("MAX_HISTORY_MESSAGES", "4"))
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


def _log_snapshot():
    """Failed systemd units and the latest error-level journal lines (this boot)."""
    failed = [
        l.split()[0]
        for l in run(["systemctl", "--failed", "--no-legend", "--plain"], timeout=2).splitlines()
        if l.strip()
    ]
    errors = [
        l[:240]
        for l in run(["journalctl", "-p", "3", "-b", "--no-pager", "-n", "8"], timeout=2).splitlines()
        if l and not l.startswith("--")
    ]
    return failed, errors


_LOG_WORDS = ("log", "journal", "service", "systemd", "error", "fail", "crash", "dmesg", "boot", "kernel")


@app.route("/api/scan", methods=["GET"])
def api_scan():
    failed, errors = _log_snapshot()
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


def _compact_telemetry(s, include_pins=False):
    compact = dict(s)
    gpio_obj = dict(s.get("gpio") or {})
    if not include_pins:
        gpio_obj.pop("pins", None)
    compact["gpio"] = gpio_obj
    return json.dumps(compact, separators=(",", ":"))


@app.route("/api/diagnose", methods=["POST", "GET"])
def api_diagnose():
    body = request.get_json(silent=True)
    provider, model, bad = _read_selection(body if isinstance(body, dict) else {})
    if bad:
        return bad
    try:
        s = snapshot()
        messages = [
            {
                "role": "system",
                "content": (
                    f"{JETSON_SCOPE_PROMPT}\n\n"
                    "Diagnose compute, thermals, memory, storage, power, all 4 USB ports, "
                    "Gigabit Ethernet, DisplayPort, and 40-pin GPIO status using this telemetry JSON:\n"
                    f"{_compact_telemetry(s, include_pins=False)}"
                ),
            },
            {
                "role": "user",
                "content": "Diagnose this Jetson now, including CPU, GPU, top processes, USB, Ethernet, DisplayPort, and GPIO.",
            },
        ]
        ans = ask_ai(messages, provider=provider, model=model)
        return jsonify({"reply": ans, "answer": ans, "response": ans, "diagnosis": ans,
                        "usage": _usage_payload(messages, ans, provider)})
    except Exception as e:
        return _ai_error(e)


@app.route("/api/chat", methods=["POST"])
def api_chat():
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify({"error": "Request body must be a JSON object"}), 400
    provider, model, bad = _read_selection(body)
    if bad:
        return bad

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

    # Only the most recent turns are sent: keeps the small local model's context short.
    history = [
        {"role": message["role"], "content": message["content"]}
        for message in history[-MAX_HISTORY_MESSAGES:]
    ]
    if history[-1]["role"] != "user":
        return jsonify({"error": "The last message must come from the user"}), 400
    trimmed_history = history

    try:
        s = snapshot()
        last_text = " ".join(str(m.get("content", "")) for m in trimmed_history[-2:]).lower()
        need_pins = any(k in last_text for k in ("gpio", "pin", "header", "j12", "i2c", "spi", "uart", "pwm"))
        log_block = ""
        if any(k in last_text for k in _LOG_WORDS):
            failed, errors = _log_snapshot()
            log_block = "\n\nSystem logs JSON:\n" + json.dumps(
                {"failed_services": failed or "none", "recent_errors": errors or "none"},
                separators=(",", ":"))
        messages = [
            {
                "role": "system",
                "content": (
                    f"{JETSON_SCOPE_PROMPT}\n\n"
                    f"Live Jetson telemetry JSON:\n{_compact_telemetry(s, include_pins=need_pins)}"
                    f"{log_block}"
                ),
            }
        ] + trimmed_history
        ans = ask_ai(messages, provider=provider, model=model)
        return jsonify({"reply": ans, "answer": ans, "response": ans, "diagnosis": ans,
                        "usage": _usage_payload(messages, ans, provider)})
    except Exception as e:
        return _ai_error(e)


# ---------------------------------------------------------------------------
# PCB / carrier-board diagnosis
# ---------------------------------------------------------------------------
_PCB_ERR_RE = re.compile(
    r"pcie|aer:|i2c|regulator|over-?current|overcurrent|brown-?out|under-?volt|"
    r"nvme|thermal|throttl|tegra-pmc|ina3221|reset high-speed|device descriptor read",
    re.I,
)
_PCB_CRIT_RE = re.compile(r"uncorrect|fatal|over-?current|overcurrent|brown-?out|under-?volt|critical", re.I)
_PCI_SPEED = {"2.5": 1, "5.0": 2, "8.0": 3, "16.0": 4, "32.0": 5}


def _pci_links():
    """Endpoint PCIe devices with negotiated vs. maximum link speed/width."""
    out = []
    lspci = {}
    for line in run(["lspci"], timeout=2).splitlines():
        addr, _, desc = line.partition(" ")
        lspci[addr] = desc
    for dev in sorted(glob.glob("/sys/bus/pci/devices/*")):
        addr = os.path.basename(dev)
        short = addr.split(":", 1)[-1] if addr.count(":") == 2 else addr
        desc = lspci.get(short) or lspci.get(addr) or "PCIe device"
        if "bridge" in desc.lower():
            continue
        cur_s = read_file(os.path.join(dev, "current_link_speed")).split()[0:1]
        max_s = read_file(os.path.join(dev, "max_link_speed")).split()[0:1]
        cur_w = read_file(os.path.join(dev, "current_link_width"))
        max_w = read_file(os.path.join(dev, "max_link_width"))
        out.append({
            "addr": addr,
            "name": desc.split(": ", 1)[-1][:60],
            "speed": cur_s[0] if cur_s else "?",
            "max_speed": max_s[0] if max_s else "?",
            "width": cur_w or "?",
            "max_width": max_w or "?",
        })
    return out


def _nvme_temp():
    for p in glob.glob("/sys/class/nvme/nvme*/hwmon*/temp1_input"):
        raw = read_file(p)
        if raw.lstrip("-").isdigit():
            return round(int(raw) / 1000.0, 1)
    return None


def _pcb_report():
    checks = []

    def add(cid, name, status, detail):
        checks.append({"id": cid, "name": name, "status": status, "detail": detail})

    # Board identity
    model = read_file("/proc/device-tree/model").replace("\x00", "") or "unknown"
    add("board", "Board identity", "ok" if "jetson" in model.lower() else "warn", model)

    # Power input + INA3221 rails
    rails, pwr = _power_rails()
    if not rails:
        add("power", "Power rails (INA3221)", "warn", "INA3221 monitor not readable — cannot verify input rails")
    else:
        txt = " · ".join(f"{k} {v:.2f} W" for k, v in rails.items())
        st = "crit" if pwr and pwr >= 30 else "warn" if pwr and pwr >= 24 else "ok"
        add("power", "Power rails (INA3221)", st, txt)

    # Thermal sensors
    zones, tmax, _, _ = _temps()
    total = len(glob.glob("/sys/devices/virtual/thermal/thermal_zone*"))
    if not zones:
        add("thermal", "Board thermal sensors", "crit", "No thermal zones readable")
    else:
        hot = max(zones, key=zones.get)
        st = "crit" if tmax >= 85 else "warn" if tmax >= 70 else "ok"
        add("thermal", "Board thermal sensors", st, f"{len(zones)}/{total} zones readable · hottest {hot} {tmax:.1f}°C")

    # PCIe links
    links = _pci_links()
    if not links:
        add("pcie", "PCIe lanes", "warn", "No PCIe endpoints enumerated (M.2 / NIC / Wi-Fi)")
    for lk in links:
        down = (
            _PCI_SPEED.get(lk["speed"], 0) < _PCI_SPEED.get(lk["max_speed"], 0)
            or (lk["width"].isdigit() and lk["max_width"].isdigit() and int(lk["width"]) < int(lk["max_width"]))
        )
        add(
            "pcie", f"PCIe · {lk['name']}", "warn" if down else "ok",
            f"{lk['speed']} GT/s x{lk['width']} (max {lk['max_speed']} GT/s x{lk['max_width']})"
            + (" — link trained below capability" if down else ""),
        )

    # NVMe temperature
    nt = _nvme_temp()
    if nt is not None:
        add("nvme", "M.2 NVMe temperature", "crit" if nt >= 80 else "warn" if nt >= 70 else "ok", f"{nt:.1f}°C")

    # I2C buses on the carrier
    buses = run(["i2cdetect", "-l"], timeout=2).splitlines()
    nodes = sorted(glob.glob("/dev/i2c-*"))
    add("i2c", "I2C buses", "ok" if nodes else "warn",
        f"{len(nodes)} bus nodes · {len(buses)} adapters registered" if nodes else "No /dev/i2c-* nodes found")

    # Connector subsystems
    for cid, label, fn in (("usb", "USB-A ports", _usb_ports), ("eth", "Ethernet PHY", _ethernet_info),
                           ("dp", "DisplayPort", _displayport_info), ("gpio", "40-pin GPIO header", _gpio_info)):
        try:
            info = fn() or {}
            st = {"crit": "crit", "critical": "crit", "error": "crit", "warn": "warn", "warning": "warn"}.get(
                str(info.get("status", "ok")).lower(), "ok")
            add(cid, label, st, str(info.get("summary") or info.get("status") or "OK")[:120])
        except Exception as exc:  # keep the report usable if one probe fails
            add(cid, label, "warn", f"probe failed: {exc}")

    # SoC over-current protection (hardware throttling when current spikes)
    oc = _oc_events()
    if oc is not None:
        add("oc", "SoC over-current events", "warn" if oc > 0 else "ok",
            f"{oc} throttle events since boot (protective hardware throttling; frequent events point to a weak power supply)" if oc
            else "None since boot")

    # Kernel log: board-level hardware faults
    log = run(["journalctl", "-k", "-b", "-p", "4", "--no-pager", "-n", "300"], timeout=3)
    hits = [l for l in log.splitlines() if _PCB_ERR_RE.search(l) and "oom" not in l.lower()]
    crit_hit = any(_PCB_CRIT_RE.search(l) for l in hits)
    add("kernel", "Kernel hardware faults", "crit" if crit_hit else "warn" if hits else "ok",
        f"{len(hits)} board-related warnings this boot" if hits else "No PCIe / I2C / regulator / over-current errors")

    crit = sum(1 for c in checks if c["status"] == "crit")
    warn = sum(1 for c in checks if c["status"] == "warn")
    score = max(0, 100 - crit * 30 - warn * 10)
    return {
        "score": score,
        "status": "crit" if crit else "warn" if warn else "ok",
        "crit": crit,
        "warn": warn,
        "checks": checks,
        "log": [l[-200:] for l in hits[-6:]],
        "ts": int(time.time()),
    }


@app.route("/api/pcb", methods=["GET", "POST"])
def api_pcb():
    try:
        return jsonify(_pcb_report())
    except Exception as e:
        return jsonify({"error": f"PCB diagnosis failed: {e}"}), 500


# ---------------------------------------------------------------------------
# Stress test (CPU via stress-ng, GPU via a tiny CUDA burn kernel)
# ---------------------------------------------------------------------------
STRESS_MAX_TEMP = float(os.getenv("STRESS_MAX_TEMP", "80"))      # auto-stop above this (°C)
STRESS_MAX_SECONDS = int(os.getenv("STRESS_MAX_SECONDS", "600"))  # hard cap per run
STRESS_COOLDOWN_SECONDS = int(os.getenv("STRESS_COOLDOWN_SECONDS", "600"))  # wait between runs
STRESS_DEFAULT_SECONDS = 120
_STRESS_DIR = os.path.join(os.path.expanduser("~"), ".cache", "macmini-stress")
_NVCC = "/usr/local/cuda/bin/nvcc"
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
STRESS_MAX_OC_EVENTS = int(os.getenv("STRESS_MAX_OC_EVENTS", "25"))  # new over-current events tolerated per run
_stress_lock = threading.Lock()
_stress = {"oc_base": 0, "procs": [], "mode": None, "started": 0.0, "deadline": 0.0, "reason": "", "watchdog": False, "ended": 0.0}


def _oc_events():
    """Total SoC over-current throttle events since boot (Tegra soctherm_oc counters)."""
    total = None
    for hw in glob.glob("/sys/class/hwmon/hwmon*"):
        if read_file(os.path.join(hw, "name")) != "soctherm_oc":
            continue
        for f in glob.glob(os.path.join(hw, "oc*_event_cnt")):
            v = read_file(f)
            if v.isdigit():
                total = (total or 0) + int(v)
    return total


def _gpu_burn_binary():
    """Return the path of the compiled CUDA burner, compiling it on first use (or None)."""
    exe = os.path.join(_STRESS_DIR, "gpu_burn")
    if os.path.isfile(exe):
        return exe
    if not os.path.isfile(_NVCC):
        return None
    try:
        os.makedirs(_STRESS_DIR, exist_ok=True)
        src = os.path.join(_STRESS_DIR, "gpu_burn.cu")
        with open(src, "w") as f:
            f.write(_GPU_BURN_SRC)
        subprocess.run([_NVCC, "-O2", "-arch=sm_87", src, "-o", exe], check=True, timeout=120,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return exe
    except Exception as exc:
        app.logger.warning("GPU burner build failed: %s", exc)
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
            _, tmax, _, _ = _temps()
            if time.time() >= _stress["deadline"]:
                _stress_kill_locked("completed")
            elif (_oc_events() or 0) - _stress["oc_base"] >= STRESS_MAX_OC_EVENTS:
                _stress_kill_locked("over-current protection triggered - the power supply may be too weak; test stopped to protect the board")
            elif tmax is not None and tmax >= STRESS_MAX_TEMP:
                _stress_kill_locked(f"temperature limit reached ({tmax:.0f}°C ≥ {STRESS_MAX_TEMP:.0f}°C)")
            elif any(pr.poll() is not None for pr in _stress["procs"]):
                _stress_kill_locked("a stress worker exited unexpectedly")


def _stress_status():
    with _stress_lock:
        active = bool(_stress["procs"])
        _, tmax, _, _ = _temps()
        now = time.time()
        return {
            "active": active,
            "mode": _stress["mode"],
            "elapsed": int(now - _stress["started"]) if active else 0,
            "remaining": max(0, int(_stress["deadline"] - now)) if active else 0,
            "reason": "" if active else _stress["reason"],
            "tmax": tmax,
            "max_temp": STRESS_MAX_TEMP,
            "cpu_count": os.cpu_count() or 1,
            "gpu_available": os.path.isfile(os.path.join(_STRESS_DIR, "gpu_burn")) or os.path.isfile(_NVCC),
            "cpu_tool": "stress-ng" if shutil.which("stress-ng") else "python",
        }


def _stress_start(mode, seconds):
    with _stress_lock:
        if _stress["procs"]:
            return None
        wait = int(_stress["ended"] + STRESS_COOLDOWN_SECONDS - time.time())
        if _stress["ended"] and wait > 0:
            return f"Cooling down - wait {wait // 60}:{wait % 60:02d} before the next stress run."
        _, tmax, _, _ = _temps()
        if tmax is not None and tmax >= STRESS_MAX_TEMP - 5:
            return f"Board is already at {tmax:.0f}°C — let it cool below {STRESS_MAX_TEMP - 5:.0f}°C first."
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
                    return "GPU stress unavailable (CUDA toolkit / nvcc not found)."
        except Exception as exc:
            for pr in procs:
                try:
                    os.killpg(pr.pid, signal.SIGKILL)
                except Exception:
                    pass
            return f"Could not start stress workers: {exc}"
        if not procs:
            return "Nothing to run for the selected mode."
        _stress.update(oc_base=_oc_events() or 0, procs=procs, mode=mode, started=time.time(), deadline=time.time() + seconds, reason="")
        if not _stress["watchdog"]:
            _stress["watchdog"] = True
            threading.Thread(target=_stress_watchdog, daemon=True).start()
    return None


def _stress_stop_all():
    with _stress_lock:
        if _stress["procs"]:
            _stress_kill_locked("stopped by user")


atexit.register(_stress_stop_all)


def _same_origin():
    origin = request.headers.get("Origin")
    return not origin or origin.split("://", 1)[-1] == request.host


@app.route("/api/stress", methods=["GET", "POST"])
def api_stress():
    if request.method == "GET":
        return jsonify(_stress_status())
    if not _same_origin():
        return jsonify({"error": "Cross-origin requests are not allowed"}), 403
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify({"error": "Request body must be a JSON object"}), 400
    action = body.get("action")
    if action == "stop":
        _stress_stop_all()
    elif action == "start":
        mode = body.get("mode", "both")
        if mode not in ("cpu", "gpu", "both"):
            return jsonify({"error": "mode must be cpu, gpu or both"}), 400
        try:
            seconds = int(body.get("seconds", STRESS_DEFAULT_SECONDS))
        except (TypeError, ValueError):
            return jsonify({"error": "seconds must be an integer"}), 400
        seconds = max(10, min(seconds, STRESS_MAX_SECONDS))
        err = _stress_start(mode, seconds)
        if err:
            return jsonify({"error": err, **_stress_status()}), 409
    else:
        return jsonify({"error": "action must be start or stop"}), 400
    return jsonify(_stress_status())


# ---------------------------------------------------------------------------
# RAM reclaim: unload models held in memory by Ollama (no root required)
# ---------------------------------------------------------------------------
OLLAMA_API = os.getenv("OLLAMA_API", "http://127.0.0.1:11434").rstrip("/")


def _ollama_call(path, payload=None, timeout=10):
    data = json.dumps(payload).encode() if payload is not None else None
    req = urllib.request.Request(
        OLLAMA_API + path, data=data, headers={"Content-Type": "application/json"}
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode() or "{}")


def _ollama_loaded():
    """Models currently resident in memory, or None if Ollama is unreachable."""
    try:
        models = _ollama_call("/api/ps", timeout=3).get("models", [])
    except (urllib.error.URLError, OSError, ValueError):
        return None
    return [
        {"name": m.get("name") or m.get("model"), "size_mb": round(m.get("size", 0) / 1048576)}
        for m in models
    ]


# Optional tasks the Clear RAM dialog may stop. The browser only ever sends these ids; the
# server resolves them to PIDs itself. Only processes owned by this user whose command line
# contains the marker are eligible. VS Code, Claude, the desktop, system services, Ollama and
# this dashboard are deliberately NOT listed.
RAM_TASKS = {
    "camera_ai": {
        "label": "Camera AI detection",
        "marker": "d4_web_dashboard.py",
        "note": "Live camera object-detection demo (port 5001). Stops the camera stream; restart it by hand.",
        "default": True,
    },
}
# Extra tasks via env, e.g. RAM_CLEAR_EXTRA="demo_app.py=My demo,other.py=Other". Same safety rules.
for _i, _item in enumerate(filter(None, os.getenv("RAM_CLEAR_EXTRA", "").split(","))):
    _marker, _, _label = _item.partition("=")
    if _marker.strip():
        RAM_TASKS[f"extra{_i}"] = {
            "label": _label.strip() or _marker.strip(), "marker": _marker.strip(),
            "note": "Extra task from RAM_CLEAR_EXTRA.", "default": False,
        }


def _protected_pids():
    pids = {0, 1, os.getpid(), os.getppid()}
    pid = os.getppid()
    for _ in range(32):  # walk up our own ancestry (systemd, shell, ...)
        try:
            fields = read_file(f"/proc/{pid}/stat").rsplit(")", 1)[1].split()
            pid = int(fields[1])
        except (IndexError, ValueError):
            break
        if pid <= 1:
            break
        pids.add(pid)
    return pids


def _task_pids(task_id):
    """PIDs of running, user-owned processes matching the task marker."""
    marker = RAM_TASKS[task_id]["marker"]
    me, protected, found = os.getuid(), _protected_pids(), []
    for entry in os.listdir("/proc"):
        if not entry.isdigit() or int(entry) in protected:
            continue
        try:
            if os.stat(f"/proc/{entry}").st_uid != me:
                continue
            cmd = open(f"/proc/{entry}/cmdline", "rb").read().replace(b"\0", b" ").decode(errors="replace")
        except OSError:
            continue
        if marker in cmd:
            found.append(int(entry))
    return found


def _rss_mb(pids):
    kb = 0
    for pid in pids:
        for line in read_file(f"/proc/{pid}/status").splitlines():
            if line.startswith("VmRSS:"):
                kb += int(line.split()[1])
    return round(kb / 1024)


def _running_tasks():
    out = []
    for tid, t in RAM_TASKS.items():
        pids = _task_pids(tid)
        if pids:
            out.append({"id": tid, "label": t["label"], "note": t["note"], "default": t["default"],
                        "processes": len(pids), "rss_mb": _rss_mb(pids)})
    return out


def _pid_alive(pid):
    try:
        state = read_file(f"/proc/{pid}/stat").rsplit(")", 1)[1].split()[0]
    except IndexError:
        return False
    return state != "Z"  # zombies are already gone as far as RAM goes


def _stop_task(task_id):
    """SIGTERM the task's processes (no SIGKILL escalation). Returns (found, still_running)."""
    pids = _task_pids(task_id)
    for pid in pids:
        try:
            os.kill(pid, signal.SIGTERM)
        except OSError:
            pass
    deadline = time.time() + 6
    while time.time() < deadline and any(_pid_alive(p) for p in pids):
        time.sleep(0.3)
    return bool(pids), [p for p in pids if _pid_alive(p)]


def _ram_status():
    used_pct, total_mb, swap_pct = _mem_info()
    loaded = _ollama_loaded()
    return {
        "tasks": _running_tasks(),
        "used_pct": used_pct,
        "total_mb": total_mb,
        "swap_pct": swap_pct,
        "ollama_reachable": loaded is not None,
        "models": loaded or [],
        "reclaimable_mb": sum(m["size_mb"] for m in loaded or []),
    }


@app.route("/api/ram", methods=["GET", "POST"])
def api_ram():
    if request.method == "GET":
        return jsonify(_ram_status())
    if not _same_origin():
        return jsonify({"error": "Cross-origin requests are not allowed"}), 403
    body = request.get_json(silent=True)
    if not isinstance(body, dict) or body.get("action") != "clear":
        return jsonify({"error": 'Body must be {"action": "clear"}'}), 400
    want_models = body.get("models", True)
    want_tasks = body.get("tasks", [])
    if not isinstance(want_models, bool) or not isinstance(want_tasks, list) \
            or any(t not in RAM_TASKS for t in want_tasks):
        return jsonify({"error": "models must be a boolean and tasks a list of known task ids"}), 400
    before = _ram_status()
    if want_models and not want_tasks and not before["ollama_reachable"]:
        return jsonify({"error": "Ollama is not reachable, nothing to unload", **before}), 503
    errors, stopped_tasks = [], []
    if want_models and before["ollama_reachable"]:
        for m in before["models"]:
            try:
                # keep_alive=0 tells Ollama to evict the model immediately
                _ollama_call("/api/generate", {"model": m["name"], "keep_alive": 0}, timeout=15)
            except (urllib.error.URLError, OSError, ValueError) as exc:
                errors.append(f'{m["name"]}: {exc}')
    for tid in dict.fromkeys(want_tasks):
        found, alive = _stop_task(tid)
        if alive:
            errors.append(f'{RAM_TASKS[tid]["label"]}: still running after SIGTERM (pids {alive})')
        elif found:
            stopped_tasks.append(RAM_TASKS[tid]["label"])
    time.sleep(1.5)  # let the runners exit and the kernel reclaim pages
    after = _ram_status()
    still = {x["name"] for x in after["models"]}
    return jsonify({
        "before_pct": before["used_pct"],
        "after_pct": after["used_pct"],
        "unloaded": [m["name"] for m in before["models"] if want_models and m["name"] not in still],
        "stopped_tasks": stopped_tasks,
        "errors": errors,
        **{k: after[k] for k in ("total_mb", "swap_pct", "models", "tasks")},
    })


# ---------------------------------------------------------------------------
# Camera AI: start / stop / status via the user systemd unit (Clear RAM stops it, this brings it back; also stoppable)
# ---------------------------------------------------------------------------
CAMERA_UNIT = "ai_camera.service"


def _user_systemctl(*args, timeout=15):
    env = dict(os.environ, XDG_RUNTIME_DIR=f"/run/user/{os.getuid()}")
    return subprocess.run(["systemctl", "--user", *args], capture_output=True, text=True,
                          timeout=timeout, env=env)


def _camera_status():
    try:
        state = _user_systemctl("is-active", CAMERA_UNIT, timeout=5).stdout.strip()
    except (OSError, subprocess.TimeoutExpired):
        state = "unknown"
    return {"state": state, "running": state in ("active", "activating")}


@app.route("/api/camera", methods=["GET", "POST"])
def api_camera():
    if request.method == "GET":
        return jsonify(_camera_status())
    if not _same_origin():
        return jsonify({"error": "Cross-origin requests are not allowed"}), 403
    body = request.get_json(silent=True)
    action = body.get("action") if isinstance(body, dict) else None
    if action not in ("start", "stop"):
        return jsonify({"error": 'Body must be {"action": "start"} or {"action": "stop"}'}), 400
    try:
        proc = _user_systemctl(action, CAMERA_UNIT, timeout=30)
    except (OSError, subprocess.TimeoutExpired) as exc:
        return jsonify({"error": f"Could not {action} camera: {exc}"}), 500
    if proc.returncode != 0:
        return jsonify({"error": (proc.stderr.strip().splitlines() or [f"{action} failed"])[-1]}), 500
    return jsonify(_camera_status())


# ---------------------------------------------------------------------------
# Power mode toggle: MAXN_SUPER <-> normal (25W) via nvpmodel
# ---------------------------------------------------------------------------
NVPMODEL = "/usr/sbin/nvpmodel"
# "normal" is the board default (25W, id 1); "maxn" is MAXN_SUPER (id 2).
POWER_MODES = {"normal": 1, "maxn": 2}


def _power_status():
    out = run([NVPMODEL, "-q"], timeout=5)
    name = ""
    for line in out.splitlines():
        if line.startswith("NV Power Mode:"):
            name = line.split(":", 1)[1].strip()
    return {
        "mode_name": name,
        "maxn": name == "MAXN_SUPER",
        "normal_name": "25W",
        "available": bool(name),
    }


@app.route("/api/power", methods=["GET", "POST"])
def api_power():
    if request.method == "GET":
        return jsonify(_power_status())
    if not _same_origin():
        return jsonify({"error": "Cross-origin requests are not allowed"}), 403
    body = request.get_json(silent=True)
    mode = body.get("mode") if isinstance(body, dict) else None
    if mode not in POWER_MODES:
        return jsonify({"error": 'mode must be "normal" or "maxn"'}), 400
    if mode == "maxn" and _stress_status()["active"]:
        return jsonify({"error": "Stop the stress test before switching to MAXN_SUPER"}), 409
    try:
        # sudoers only allows these two exact commands (see deploy/macmini-nvpmodel.sudoers)
        proc = subprocess.run(
            ["sudo", "-n", NVPMODEL, "-m", str(POWER_MODES[mode])],
            capture_output=True, text=True, timeout=30,
        )
    except (OSError, subprocess.TimeoutExpired) as exc:
        return jsonify({"error": f"nvpmodel failed: {exc}"}), 500
    if proc.returncode != 0:
        detail = (proc.stderr or proc.stdout).strip().splitlines()
        hint = " (sudoers rule not installed?)" if "password" in " ".join(detail).lower() else ""
        return jsonify({"error": (detail[-1] if detail else "nvpmodel failed") + hint}), 500
    return jsonify(_power_status())


if __name__ == "__main__":
    # Make sure stress workers never outlive the server (systemd stop / restart sends SIGTERM).
    signal.signal(signal.SIGTERM, lambda *_: (_stress_stop_all(), sys.exit(0)))
    app.run(host="0.0.0.0", port=int(os.getenv("PORT", "5000")), debug=False)