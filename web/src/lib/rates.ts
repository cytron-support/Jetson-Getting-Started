/** Per-second rates from since-boot counters sampled over time. */
import type { Sample } from "../app/telemetry";

type Counter = "rx" | "tx" | "dr" | "dw";

/**
 * Megabytes per second between each pair of neighbouring samples. A pair gives null when a
 * counter is missing, the clock did not move, or the counter went down (a reboot).
 */
export function mbPerSecond(history: readonly Sample[], key: Counter): (number | null)[] {
  return history.map((cur, i) => {
    const prev = history[i - 1];
    const a = prev?.[key];
    const b = cur[key];
    if (!prev || a === null || a === undefined || b === null || b === undefined) return null;
    const seconds = (cur.t - prev.t) / 1000;
    if (seconds <= 0 || b < a) return null;
    return (b - a) / 1e6 / seconds;
  });
}
