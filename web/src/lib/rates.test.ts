import { describe, expect, it } from "vitest";
import type { Sample } from "../app/telemetry";
import { mbPerSecond } from "./rates";

const sample = (t: number, rx: number | null): Sample => ({
  tcpu: null,
  tgpu: null,
  pwm: null,
  cpu: null,
  gpu: null,
  mem: null,
  pwr: null,
  rpm: null,
  gfreq: null,
  t,
  rx,
  tx: null,
  dr: null,
  dw: null,
});

describe("mbPerSecond", () => {
  it("differences a counter over the time between samples", () => {
    const r = mbPerSecond([sample(0, 0), sample(2000, 4_000_000), sample(4000, 6_000_000)], "rx");
    expect(r).toEqual([null, 2, 1]);
  });

  it("gives null for a missing counter, no elapsed time or a counter that went down", () => {
    expect(mbPerSecond([sample(0, 5), sample(1000, null)], "rx")).toEqual([null, null]);
    expect(mbPerSecond([sample(0, 5), sample(0, 9)], "rx")).toEqual([null, null]);
    expect(mbPerSecond([sample(0, 9), sample(1000, 5)], "rx")).toEqual([null, null]);
  });
});
