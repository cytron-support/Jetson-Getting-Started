"""Carrier-board (PCB) diagnosis: rails, thermals, PCIe links, NVMe, I2C, connectors, kernel faults."""
import glob
import os
import re
import time

from . import telemetry
from .util import read_file, run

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


def pcb_report():
    checks = []

    def add(cid, name, status, detail):
        checks.append({"id": cid, "name": name, "status": status, "detail": detail})

    # Board identity
    model = read_file("/proc/device-tree/model").replace("\x00", "") or "unknown"
    add("board", "Board identity", "ok" if "jetson" in model.lower() else "warn", model)

    # Power input + INA3221 rails
    rails, pwr = telemetry.power_rails()
    if not rails:
        add("power", "Power rails (INA3221)", "warn", "The INA3221 power monitor could not be read, so the input rails were not checked")
    else:
        txt = " · ".join(f"{k} {v:.2f} W" for k, v in rails.items())
        st = "crit" if pwr and pwr >= 30 else "warn" if pwr and pwr >= 24 else "ok"
        add("power", "Power rails (INA3221)", st, txt)

    # Thermal sensors
    zones, tmax, _, _ = telemetry.temps()
    total = len(glob.glob("/sys/devices/virtual/thermal/thermal_zone*"))
    if not zones:
        add("thermal", "Board thermal sensors", "crit", "No temperature sensor could be read")
    else:
        hot = max(zones, key=zones.get)
        st = "crit" if tmax >= 85 else "warn" if tmax >= 70 else "ok"
        add("thermal", "Board thermal sensors", st, f"{len(zones)}/{total} zones readable · hottest {hot} {tmax:.1f}°C")

    # PCIe links
    links = _pci_links()
    if not links:
        add("pcie", "PCIe lanes", "warn", "No PCIe devices found (NVMe SSD, Wi-Fi card)")
    for lk in links:
        down = (
            _PCI_SPEED.get(lk["speed"], 0) < _PCI_SPEED.get(lk["max_speed"], 0)
            or (lk["width"].isdigit() and lk["max_width"].isdigit() and int(lk["width"]) < int(lk["max_width"]))
        )
        add(
            "pcie", f"PCIe · {lk['name']}", "warn" if down else "ok",
            f"{lk['speed']} GT/s x{lk['width']} (max {lk['max_speed']} GT/s x{lk['max_width']})"
            + ("; running slower than it can" if down else ""),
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
    for cid, label, fn in (("usb", "USB-A ports", telemetry.usb_ports), ("eth", "Ethernet PHY", telemetry.ethernet_info),
                           ("dp", "DisplayPort", telemetry.displayport_info), ("gpio", "40-pin GPIO header", telemetry.gpio_info)):
        try:
            info = fn() or {}
            st = {"crit": "crit", "critical": "crit", "error": "crit", "warn": "warn", "warning": "warn"}.get(
                str(info.get("status", "ok")).lower(), "ok")
            add(cid, label, st, str(info.get("summary") or info.get("status") or "OK")[:120])
        except Exception as exc:  # keep the report usable if one probe fails
            add(cid, label, "warn", f"Could not be checked: {exc}")

    # SoC over-current protection (hardware throttling when current spikes)
    oc = telemetry.oc_events()
    if oc is not None:
        add("oc", "SoC over-current events", "warn" if oc > 0 else "ok",
            f"{oc} throttle events since boot (protective hardware throttling; frequent events point to a weak power supply)" if oc
            else "None since boot")

    # Kernel log: board-level hardware faults
    log = run(["journalctl", "-k", "-b", "-p", "4", "--no-pager", "-n", "300"], timeout=3)
    hits = [l for l in log.splitlines() if _PCB_ERR_RE.search(l) and "oom" not in l.lower()]
    crit_hit = any(_PCB_CRIT_RE.search(l) for l in hits)
    add("kernel", "Kernel hardware faults", "crit" if crit_hit else "warn" if hits else "ok",
        f"{len(hits)} board-related warnings this boot" if hits else "No PCIe, I2C, regulator or over-current errors")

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
