import { describe, expect, it } from "vitest";
import { initialDemoStats } from "../api/mock";
import type { PcbReport, Stats } from "../api/types";
import { clock, f0, num, uptime, withUnit } from "./format";
import { level, reading, scoreTone, summarize } from "./health";

const base = (o: Partial<Stats> = {}): Stats => ({
  ...initialDemoStats(),
  cpu: 20,
  tmax: 45,
  mem: 40,
  disk: 30,
  pwr: 8,
  rpm: 2000,
  pwm: 40,
  ...o,
});

describe("health levels", () => {
  it("is healthy with normal readings", () => {
    const h = summarize(base());
    expect(h.score).toBe(100);
    expect(h.issues).toEqual([]);
  });

  it("uses the same thresholds as the current dashboard", () => {
    expect(level("soc", base({ tmax: 70 }))).toBe(1);
    expect(level("soc", base({ tmax: 85 }))).toBe(2);
    expect(level("soc", base({ cpu: 96 }))).toBe(2);
    expect(level("ram", base({ mem: 80 }))).toBe(1);
    expect(level("ram", base({ mem: 92 }))).toBe(2);
    expect(level("ssd", base({ disk: 91 }))).toBe(1);
    expect(level("psu", base({ pwr: 26 }))).toBe(2);
  });

  it("detects a stalled fan", () => {
    expect(level("fan", base({ rpm: 0, pwm: 60 }))).toBe(2);
    expect(level("fan", base({ pwm: 5, tmax: 70 }))).toBe(2);
    expect(level("fan", base({ pwm: 98 }))).toBe(1);
  });

  it("treats a missing sensor as healthy, not as a fault", () => {
    expect(level("soc", base({ tmax: null }))).toBe(0);
    expect(level("psu", base({ pwr: null }))).toBe(0);
    expect(level("fan", base({ rpm: null, pwm: null }))).toBe(0);
  });

  it("takes 6 points per warning and 18 per critical", () => {
    const h = summarize(base({ mem: 85, disk: 95 }));
    expect(h.score).toBe(100 - 6 - 18);
    expect(h.issues).toEqual(["ram", "ssd"]);
  });

  it("counts the carrier board only after a diagnosis", () => {
    const pcb: PcbReport = {
      score: 70,
      status: "crit",
      crit: 1,
      warn: 0,
      checks: [],
      log: [],
      ts: 0,
    };
    expect(level("pcb", base())).toBe(0);
    expect(level("pcb", base(), pcb)).toBe(2);
    expect(reading("pcb", base())).toBe("Not checked yet");
    expect(reading("pcb", base(), pcb)).toBe("70/100 · 0 warnings · 1 critical");
  });

  it("colours the score", () => {
    expect(scoreTone(90)).toBe("ok");
    expect(scoreTone(70)).toBe("warn");
    expect(scoreTone(40)).toBe("bad");
  });
});

describe("format", () => {
  it("shows n/a for missing values", () => {
    expect(f0(null)).toBe("n/a");
    expect(f0(41.6)).toBe("42");
    expect(withUnit(undefined, "W")).toBe("n/a");
    expect(withUnit(7.25, "W", 1)).toBe("7.3 W");
  });

  it("formats clocks and uptime", () => {
    expect(clock(125)).toBe("2:05");
    expect(clock(-3)).toBe("0:00");
    expect(uptime(93784)).toBe("1d 2h 3m");
    expect(uptime(3600)).toBe("1h 0m");
  });

  it("reads ps strings as numbers", () => {
    expect(num("12.5")).toBe(12.5);
    expect(num("")).toBe(0);
    expect(num(undefined)).toBe(0);
  });
});
