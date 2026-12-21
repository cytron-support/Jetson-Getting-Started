import { describe, expect, it, vi } from "vitest";
import { createDemoSource, initialDemoStats } from "./mock";
import { createTelemetryClient, fetchTelemetry, resetTelemetry } from "./telemetry";

describe("telemetry", () => {
  it("returns live stats when the API answers", async () => {
    const live = { ...initialDemoStats(), cpu: 77 };
    const client = createTelemetryClient({ fetchStats: () => Promise.resolve(live) });
    const res = await client.fetchTelemetry();
    expect(res.source).toBe("live");
    expect(res.stats.cpu).toBe(77);
  });

  it("falls back to demo data when fetch rejects", async () => {
    resetTelemetry();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    try {
      const res = await fetchTelemetry();
      expect(res.source).toBe("demo");
      expect(res.stats.usb.ports).toHaveLength(4);
      expect(typeof res.stats.cpu).toBe("number");
    } finally {
      vi.unstubAllGlobals();
      resetTelemetry();
    }
  });

  it("re-probes live at most every 6 s while in demo", async () => {
    let t = 0;
    const fetchStats = vi.fn().mockRejectedValue(new Error("down"));
    const client = createTelemetryClient({ fetchStats, now: () => t, demo: createDemoSource() });

    await client.fetchTelemetry();
    expect(fetchStats).toHaveBeenCalledTimes(1);
    t = 2200;
    await client.fetchTelemetry();
    t = 4400;
    await client.fetchTelemetry();
    expect(fetchStats).toHaveBeenCalledTimes(1);

    t = 6600;
    fetchStats.mockResolvedValueOnce(initialDemoStats());
    const res = await client.fetchTelemetry();
    expect(fetchStats).toHaveBeenCalledTimes(2);
    expect(res.source).toBe("live");
  });

  it("passes the fault through to the demo source", async () => {
    const client = createTelemetryClient({
      fetchStats: () => Promise.reject(new Error("down")),
      now: () => 0,
    });
    let res = await client.fetchTelemetry("fan");
    for (let i = 0; i < 5; i++) res = await client.fetchTelemetry("fan");
    expect(res.source).toBe("demo");
    expect(res.stats.rpm).toBe(0);
  });
});
