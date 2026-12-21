import type { Sample } from "../app/telemetry";

/** A tiny line of the last two minutes. Draws nothing until there are two readings. */
export function Sparkline({ history, k }: { history: readonly Sample[]; k: keyof Sample }) {
  const v = history.map((h) => h[k]).filter((x): x is number => typeof x === "number");
  if (v.length < 2) return <span className="hs-spark" aria-hidden="true" />;
  const lo = Math.min(...v);
  const hi = Math.max(...v);
  const span = Math.max(hi - lo, 1); // a flat line stays flat instead of filling the box
  const pts = v
    .map(
      (x, i) =>
        `${((i / (v.length - 1)) * 100).toFixed(1)},${(18 - ((x - lo) / span) * 16 - 1).toFixed(1)}`,
    )
    .join(" ");
  return (
    <svg className="hs-spark" viewBox="0 0 100 18" preserveAspectRatio="none" aria-hidden="true">
      <polyline points={pts} fill="none" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
