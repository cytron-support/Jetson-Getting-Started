import { describe, expect, it } from "vitest";
import { createDemoSource, DEMO_FAULTS, type DemoFault } from "./mock";
import type { Stats } from "./types";

function seeded(seed = 42): () => number {
  let x = seed;
  return () => {
    x = (x * 1664525 + 1013904223) % 4294967296;
    return x / 4294967296;
  };
}

function expectValidStats(s: Stats) {
  expect(s.cpu).toBeGreaterThanOrEqual(0);
  expect(s.cpu).toBeLessThanOrEqual(100);
  expect(s.cores).toHaveLength(6);
  for (const key of ["gpu", "disk", "tmax", "tcpu", "tgpu", "rpm", "pwm", "pwr", "freq"] as const) {
    expect(typeof s[key]).toBe("number");
    expect(Number.isFinite(s[key])).toBe(true);
  }
  expect(s.mem).toBeGreaterThan(0);
  expect(s.mem).toBeLessThan(100);
  expect(s.rails.VDD_IN).toBe(s.pwr);
  expect(Object.keys(s.temps).length).toBeGreaterThan(0);
  expect(s.usb.ports).toHaveLength(4);
  expect(s.gpio.pins).toHaveLength(40);
  expect(s.procs).toHaveLength(5);
  for (const p of s.procs) {
    expect(typeof p.cpu).toBe("string");
    expect(Number.isNaN(Number(p.cpu))).toBe(false);
  }
  expect(s.info.model).toMatch(/Orin Nano/);
}

function run(fault: DemoFault, steps = 30): Stats {
  const src = createDemoSource({ random: seeded() });
  let s = src.peek();
  for (let i = 0; i < steps; i++) s = src.next(fault);
  return s;
}

describe("demo source", () => {
  it("returns valid Stats for every fault", () => {
    for (const { id } of DEMO_FAULTS) {
      const src = createDemoSource({ random: seeded() });
      for (let i = 0; i < 10; i++) expectValidStats(src.next(id));
    }
  });

  it("returns independent snapshots", () => {
    const src = createDemoSource({ random: seeded() });
    const a = src.next();
    a.cpu = -1;
    expect(src.peek().cpu).not.toBe(-1);
  });

  it("advances uptime each step", () => {
    const src = createDemoSource({ random: seeded() });
    const u0 = src.peek().uptime;
    src.next();
    src.next();
    expect(src.peek().uptime).toBe(u0 + 2);
  });

  const normal = run("normal");

  it("hot raises tmax and power", () => {
    const hot = run("hot");
    expect(hot.tmax!).toBeGreaterThan(normal.tmax! + 30);
    expect(hot.pwr!).toBeGreaterThan(normal.pwr! + 10);
  });

  it("ai raises GPU load", () => {
    expect(run("ai").gpu!).toBeGreaterThan(80);
    expect(normal.gpu!).toBeLessThan(30);
  });

  it("fan stalls the fan while temperatures climb", () => {
    const fan = run("fan");
    expect(fan.rpm).toBe(0);
    expect(fan.tmax!).toBeGreaterThan(80);
  });

  it("mem raises memory and swap", () => {
    const mem = run("mem");
    expect(mem.mem).toBeGreaterThan(90);
    expect(mem.swap).toBeGreaterThan(normal.swap + 20);
  });

  it("disk raises disk use and lowers free space", () => {
    const disk = run("disk");
    expect(disk.disk!).toBeGreaterThan(90);
    expect(disk.disk_free_gb!).toBeLessThan(normal.disk_free_gb!);
  });
});
