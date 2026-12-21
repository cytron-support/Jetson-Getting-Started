import { describe, expect, it } from "vitest";
import type { Sample } from "../app/telemetry";
import { readingsToCsv } from "./exportReadings";
import { loadHistory, saveHistory } from "./historyStore";

const sample = (t: number): Sample => ({
  tcpu: 51.5,
  tgpu: null,
  pwm: 30,
  cpu: 12,
  gpu: null,
  mem: 40,
  pwr: 8.2,
  rpm: null,
  gfreq: null,
  t,
  rx: 100,
  tx: null,
  dr: null,
  dw: null,
});

function fakeStorage(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
  } as Storage;
}

describe("readingsToCsv", () => {
  it("writes a header, then one row per reading with blanks for missing values", () => {
    const [head, row, end] = readingsToCsv([sample(0)]).split("\n");
    expect(head?.startsWith("Time (UTC),CPU temp (C),GPU temp (C)")).toBe(true);
    expect(row?.startsWith("1970-01-01T00:00:00.000Z,51.5,,30,")).toBe(true);
    expect(end).toBe("");
  });
});

describe("history store", () => {
  it("round-trips readings and drops ones that are too old", () => {
    const storage = fakeStorage();
    saveHistory([sample(1_000), sample(900_000)], storage);
    expect(loadHistory(1_000_000, storage).map((s) => s.t)).toEqual([900_000]);
  });

  it("returns nothing for bad stored data", () => {
    const storage = fakeStorage();
    storage.setItem("jetson-dashboard-history", "{oops");
    expect(loadHistory(0, storage)).toEqual([]);
  });
});
