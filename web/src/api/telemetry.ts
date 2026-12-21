/**
 * Live telemetry with a demo fallback, matching the old page's poll():
 * try /api/stats; if it fails, simulate. While in demo mode, re-probe the live API
 * at most every LIVE_REPROBE_MS so a board coming back online is picked up.
 */
import { getStats } from "./client";
import { createDemoSource, type DemoFault, type DemoSource } from "./mock";
import type { Stats } from "./types";

export type TelemetrySource = "live" | "demo";

export interface TelemetryResult {
  source: TelemetrySource;
  stats: Stats;
}

export const POLL_INTERVAL_MS = 2200;
export const LIVE_REPROBE_MS = 6000;
export const LIVE_TIMEOUT_MS = 1400;

export interface TelemetryClientOptions {
  fetchStats?: (signal: AbortSignal) => Promise<Stats>;
  demo?: DemoSource;
  now?: () => number;
  timeoutMs?: number;
  reprobeMs?: number;
}

export interface TelemetryClient {
  fetchTelemetry(fault?: DemoFault): Promise<TelemetryResult>;
  readonly source: TelemetrySource | null;
}

export function createTelemetryClient(options: TelemetryClientOptions = {}): TelemetryClient {
  const timeoutMs = options.timeoutMs ?? LIVE_TIMEOUT_MS;
  const reprobeMs = options.reprobeMs ?? LIVE_REPROBE_MS;
  const now = options.now ?? Date.now;
  const demo = options.demo ?? createDemoSource();
  const fetchStats =
    options.fetchStats ?? ((signal: AbortSignal) => getStats({ signal, timeoutMs }));

  let source: TelemetrySource | null = null;
  let lastProbe = Number.NEGATIVE_INFINITY;

  async function probeLive(): Promise<Stats | null> {
    lastProbe = now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetchStats(controller.signal);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    get source() {
      return source;
    },
    async fetchTelemetry(fault = "normal") {
      const shouldProbe = source !== "demo" || now() - lastProbe >= reprobeMs;
      if (shouldProbe) {
        const live = await probeLive();
        if (live) {
          source = "live";
          demo.seed(live); // if the board drops off, the simulation continues from here
          return { source, stats: live };
        }
      }
      source = "demo";
      return { source, stats: demo.next(fault) };
    },
  };
}

let shared: TelemetryClient | null = null;

/** Fetch one telemetry sample using the app-wide client. */
export function fetchTelemetry(fault: DemoFault = "normal"): Promise<TelemetryResult> {
  shared ??= createTelemetryClient();
  return shared.fetchTelemetry(fault);
}

/** For tests: drop the shared client so the next call starts fresh. */
export function resetTelemetry(): void {
  shared = null;
}
