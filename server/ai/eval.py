"""Evaluation set for the assistant: fixed board data, questions, and the facts a good answer has.

Run it against a real provider to compare models (needs that provider's key, or Ollama running):

    python -m server.ai.eval --provider anthropic
    python -m server.ai.eval --provider ollama --model nemotron-3-nano:4b
    python -m server.ai.eval --provider openrouter --model openrouter/auto --case fan-stopped

A case passes when every "expect" group matches the answer (a group is a list of regular
expressions, any one of which may match) and no "forbid" pattern does. The cases live in
eval_cases.json next to this file.
"""
import argparse
import copy
import json
import os
import re
import sys
import time

CASES_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "eval_cases.json")

BASE_SNAPSHOT = {
    "cpu": 18.0, "cores": [22.0, 15.0, 19.0, 12.0, 25.0, 14.0], "freq": 1510, "gpu": 9.0,
    "mem": 41.0, "mem_total_mb": 7620, "swap": 3.0, "disk": 54.0, "disk_free_gb": 108.2,
    "temps": {"cpu": 47.5, "gpu": 46.1, "soc0": 45.9, "tj": 48.0}, "tmax": 48.0, "tcpu": 47.5,
    "tgpu": 46.1, "rpm": 2150, "pwm": 28, "rails": {"VDD_IN": 8.6, "VDD_CPU_GPU_CV": 2.4, "VDD_SOC": 2.1},
    "pwr": 8.6,
    "usb": {"status": "ok", "connected_count": 2, "errors": [], "ports": [
        {"port": 1, "connected": True, "device": "Logitech USB Receiver", "speed": "12M", "status": "ok"},
        {"port": 2, "connected": True, "device": "SanDisk Ultra USB 3.0", "speed": "5000M", "status": "ok"},
        {"port": 3, "connected": False, "device": None, "speed": None, "status": "ok"},
        {"port": 4, "connected": False, "device": None, "speed": None, "status": "ok"}]},
    "eth": {"status": "ok", "iface": "enP8p1s0", "link_up": True, "speed": 1000, "duplex": "full",
            "ip": "192.168.1.42", "rx_errors": 0, "tx_errors": 0, "summary": "Link Up · 1000 Mbps (full)"},
    "dp": {"status": "ok", "connected": True, "monitor": "DELL U2723QE", "resolution": "2560x1440",
           "errors": [], "summary": "Connected · DELL U2723QE (2560x1440)"},
    "gpio": {"status": "ok", "total_pins": 40, "signal_pins": 28, "power_pins": 12, "active_count": 0,
             "summary": "40 Pins Verified · 0/28 signals active", "pins": [
                 {"pin": 1, "name": "3.3V", "type": "power", "active": True},
                 {"pin": 3, "name": "I2C1_SDA", "type": "i2c", "active": False},
                 {"pin": 7, "name": "GPIO09", "type": "gpio", "active": False}]},
    "procs": [{"name": "python3", "cpu": "6.0", "mem": "1.9"}, {"name": "Xorg", "cpu": "3.1", "mem": "1.2"},
              {"name": "gnome-shell", "cpu": "2.4", "mem": "3.0"}],
    "uptime": 15720,
    "info": {"model": "NVIDIA Jetson Orin Nano Engineering Reference Developer Kit Super", "host": "jetson",
             "ip": "192.168.1.42", "os": "Ubuntu 22.04.5 LTS", "kernel": "5.15.148-tegra",
             "l4t": "# R36 (release), REVISION: 4.3"},
}

BASE_BOARD = {"score": 100, "status": "ok", "log": [], "checks": [
    {"id": "rails", "name": "Power rails", "status": "ok", "detail": "INA3221 rails readable"},
    {"id": "nvme", "name": "NVMe", "status": "ok", "detail": "Samsung 980 · 41 °C"},
    {"id": "pcie", "name": "PCIe links", "status": "ok", "detail": "2 links at expected speed"},
    {"id": "oc", "name": "Over-current events", "status": "ok", "detail": "0 since boot"}]}


def _merge(base, over):
    out = copy.deepcopy(base)
    for k, v in (over or {}).items():
        out[k] = _merge(out[k], v) if isinstance(v, dict) and isinstance(out.get(k), dict) else v
    return out


class FixtureSource:
    """The same interface as tools.LiveSource, answering from a case's fixed data."""

    def __init__(self, case):
        self.snap = _merge(BASE_SNAPSHOT, case.get("state"))
        self.board = _merge(BASE_BOARD, case.get("board"))
        self.logs = case.get("journal") or []
        self.failed = case.get("failed") or []
        self.kmsg = case.get("kernel") or []
        self.mode = case.get("power_mode", "25W")
        self.stress_state = case.get("stress") or {"active": False}
        self.calls = []

    def snapshot(self):
        return copy.deepcopy(self.snap)

    def journal(self, service, level, lines):
        self.calls.append("journal")
        rows = [r for r in self.logs if not service or service.split(".")[0] in r]
        return rows[-lines:]

    def failed_services(self):
        self.calls.append("failed")
        return list(self.failed)

    def kernel(self):
        self.calls.append("kernel")
        return list(self.kmsg)

    def board_check(self):
        self.calls.append("board")
        return copy.deepcopy(self.board)

    def power_mode(self):
        return self.mode

    def stress(self):
        return self.stress_state


def load_cases():
    with open(CASES_FILE, encoding="utf-8") as f:
        return json.load(f)


def score(case, answer):
    """(passed, missing groups, forbidden matches) for one answer."""
    missing = [g for g in case.get("expect", []) if not any(re.search(p, answer, re.I) for p in g)]
    forbidden = [p for p in case.get("forbid", []) if re.search(p, answer, re.I)]
    return not missing and not forbidden, missing, forbidden


def run_case(case, provider, model):
    from . import assistant  # noqa: PLC0415

    src = FixtureSource(case)
    history = [{"role": "user", "content": case["question"]}]
    text, checks, suggests, usage, mode = "", [], [], {}, ""
    t0 = time.monotonic()
    for ev in assistant.answer(provider, model, history, case.get("focus"), src=src):
        if ev["type"] == "text":
            text += ev["delta"]
        elif ev["type"] == "check":
            checks.append(ev["label"])
        elif ev["type"] == "suggest":
            suggests.append(ev["action"])
        elif ev["type"] == "start":
            mode = ev["mode"]
        elif ev["type"] == "done":
            usage = ev["usage"]
    seconds = time.monotonic() - t0
    passed, missing, forbidden = score(case, text + "\n" + " ".join(suggests))
    return {"id": case["id"], "passed": passed, "missing": missing, "forbidden": forbidden,
            "seconds": round(seconds, 1), "checks": checks, "suggested": suggests, "usage": usage,
            "mode": mode, "answer": text}


def main(argv=None):
    from . import providers  # noqa: PLC0415

    ap = argparse.ArgumentParser(description="Score the assistant on the evaluation set.")
    ap.add_argument("--provider", required=True, choices=list(providers.PROVIDERS))
    ap.add_argument("--model", default="")
    ap.add_argument("--case", action="append", help="only this case id (repeatable)")
    ap.add_argument("--json", action="store_true", help="print full results as JSON")
    args = ap.parse_args(argv)
    model = args.model or providers.default_model(args.provider)

    cases = [c for c in load_cases() if not args.case or c["id"] in args.case]
    results = []
    for case in cases:
        try:
            r = run_case(case, args.provider, model)
        except Exception as exc:
            r = {"id": case["id"], "passed": False, "error": str(exc), "seconds": 0, "checks": []}
        results.append(r)
        if not args.json:
            mark = "PASS" if r["passed"] else "FAIL"
            why = r.get("error") or "; ".join(
                [f"missing {g}" for g in r.get("missing", [])] + [f"forbidden {p}" for p in r.get("forbidden", [])])
            print(f"{mark}  {r['id']:<24} {r['seconds']:>6.1f}s  {len(r['checks'])} lookups  {why}")
    passed = sum(r["passed"] for r in results)
    total_s = sum(r["seconds"] for r in results)
    if args.json:
        print(json.dumps({"provider": args.provider, "model": model, "results": results}, indent=2))
    else:
        print(f"\n{args.provider} {model}: {passed}/{len(results)} passed, "
              f"{total_s / max(1, len(results)):.1f} s per answer on average")
    return 0 if passed == len(results) else 1


if __name__ == "__main__":
    sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
    sys.exit(main())
