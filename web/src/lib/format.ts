/** Display helpers shared by every page. A missing reading always shows as "n/a". */
import { tempNum, tempUnitLabel } from "./temp";

export type Maybe = number | null | undefined;

export const has = (v: Maybe): v is number => v !== null && v !== undefined && !Number.isNaN(v);

/** Rounded whole number, or "n/a". */
export const f0 = (v: Maybe): string => (has(v) ? String(Math.round(v)) : "n/a");

/** "42%", or "n/a" with no unit. */
export const pct = (v: Maybe): string => (has(v) ? `${Math.round(v)}%` : "n/a");

/** "42 °C" (or °F, as chosen in Settings), or "n/a" with no unit. Takes °C. */
export const deg = (v: Maybe): string =>
  has(v) ? `${Math.round(tempNum(v))} ${tempUnitLabel()}` : "n/a";

/** Fixed decimals, or "n/a". */
export const fx = (v: Maybe, digits: number): string => (has(v) ? v.toFixed(digits) : "n/a");

/** Value with a unit, or "n/a" with no unit. */
export const withUnit = (v: Maybe, unit: string, digits = 0): string =>
  has(v) ? `${v.toFixed(digits)} ${unit}` : "n/a";

/** 125 -> "2:05" */
export const clock = (seconds: number): string => {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** 93784 -> "1d 2h 3m" */
export const uptime = (seconds: number): string => {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return `${d ? `${d}d ` : ""}${h}h ${m}m`;
};

/** ps reports CPU and memory as strings; read them as numbers for bars. */
export const num = (v: string | number | null | undefined): number => {
  const n = typeof v === "number" ? v : Number.parseFloat(v ?? "");
  return Number.isFinite(n) ? n : 0;
};

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** A token count in a few characters: 940, 3.1k, 12k. */
export const tokens = (n: number): string =>
  n < 1000
    ? String(Math.round(n))
    : n < 10000
      ? `${(n / 1000).toFixed(1)}k`
      : `${Math.round(n / 1000)}k`;

/**
 * What one assistant answer cost, for the line under it: lookups made and tokens used.
 * Parts the provider did not report (0 tokens, as some local models do) are left out.
 */
export function answerCost(usage?: { input: number; output: number }, lookups?: number): string {
  const parts: string[] = [];
  if (lookups) parts.push(`${lookups} ${lookups === 1 ? "lookup" : "lookups"}`);
  if (usage && usage.input + usage.output > 0) {
    parts.push(`${tokens(usage.input)} in, ${tokens(usage.output)} out tokens`);
  }
  return parts.join(" · ");
}
