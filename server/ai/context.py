"""What the model sees about the board without asking: a short summary of the readings, and in
guided mode (models that cannot call tools) the lookups the server picks from the question."""
import re


def _v(x, unit="", nd=0):
    if x is None or x == "n/a":
        return "n/a"
    try:
        return f"{float(x):.{nd}f}{unit}"
    except (TypeError, ValueError):
        return str(x)


def summary(s, src=None):
    """About 15 short lines: enough to answer most questions and to know what to look up."""
    info = s.get("info") or {}
    usb = s.get("usb") or {}
    eth = s.get("eth") or {}
    dp = s.get("dp") or {}
    gpio = s.get("gpio") or {}
    cores = s.get("cores") or []
    lines = [
        f"Board: {info.get('model', 'n/a')} · {info.get('l4t', 'n/a')} · host {info.get('host', 'n/a')}"
        f" · up {_uptime(s.get('uptime'))}",
        f"CPU: {_v(s.get('cpu'), '%')} over {len(cores)} cores"
        + (f" (busiest core {_v(max(cores), '%')})" if cores else "")
        + f" · {_v(s.get('freq'), ' MHz')} · {_v(s.get('tcpu'), ' °C', 1)}",
        f"GPU: {_v(s.get('gpu'), '%')} · {_v(s.get('tgpu'), ' °C', 1)}",
        f"Hottest zone: {_v(s.get('tmax'), ' °C', 1)}",
        f"Fan: {_v(s.get('rpm'), ' rpm')} · PWM {_v(s.get('pwm'), '%')}",
        f"Memory: {_v(s.get('mem'), '%')} of {_v((s.get('mem_total_mb') or 0) / 1024, ' GB', 1)}"
        f" · swap {_v(s.get('swap'), '%')}",
        f"Storage: {_v(s.get('disk'), '%')} used · {_v(s.get('disk_free_gb'), ' GB', 1)} free",
        f"Power: {_v(s.get('pwr'), ' W', 1)}",
        f"USB: {usb.get('connected_count', 'n/a')} of 4 ports in use · {usb.get('status', 'n/a')}",
        f"Ethernet: {eth.get('summary', 'n/a')}",
        f"DisplayPort: {dp.get('summary', 'n/a')}",
        f"40-pin header: {gpio.get('summary', 'n/a')}",
    ]
    if src is not None:
        mode = src.power_mode()
        if mode:
            lines.append(f"Power mode: {mode}")
        st = src.stress()
        if st and st.get("active"):
            lines.append(f"Stress test running: {st.get('mode')} · {st.get('remaining')} s left")
    procs = s.get("procs") or []
    if procs:
        lines.append("Busiest processes: " + ", ".join(f"{p.get('name')} {p.get('cpu')}%" for p in procs[:3]))
    return "\n".join(lines)


def _uptime(sec):
    try:
        sec = int(sec)
    except (TypeError, ValueError):
        return "n/a"
    d, rem = divmod(sec, 86400)
    h, m = divmod(rem // 60, 60)
    return f"{d}d {h}h" if d else f"{h}h {m}m"


# Guided mode: the server picks lookups from words in the question.
_PICKS = [
    (r"\blogs?\b|journal|service|systemd|error|fail|crash|boot|restart", ("list_failed_services", {})),
    (r"\blogs?\b|journal|error|crash|warn", ("get_logs", {"level": "warning", "lines": 20})),
    (r"kernel|dmesg|driver|pcie|nvme|i2c|usb|throttl|over.?current", ("get_kernel_messages", {})),
    (r"gpio|\bpins?\b|header|j12|i2c|spi|uart|pwm|wiring", ("get_gpio_pins", {})),
    (r"diagnos|health|check|broken|faulty|carrier|pcb|rail|nvme|ssd|everything", ("run_board_check", {})),
    (r"hot|temp|thermal|fan|cool|throttl", ("get_readings", {"area": "thermal"})),
    (r"slow|busy|process|lag|load|cpu", ("get_readings", {"area": "processes"})),
    (r"power|watt|rail|nvpmodel|maxn|25 ?w|supply", ("get_readings", {"area": "power"})),
    (r"usb", ("get_readings", {"area": "usb"})),
    (r"ethernet|network|\blan\b|cable|internet|\bip\b", ("get_readings", {"area": "ethernet"})),
    (r"display|monitor|screen|\bdp\b|resolution", ("get_readings", {"area": "displayport"})),
]


def pick_lookups(question, limit):
    """Lookups that probably help with this question, most specific first, at most limit."""
    q = question.lower()
    out = []
    for pattern, call in _PICKS:
        if re.search(pattern, q) and call not in out:
            out.append(call)
    return out[:limit]
