import type { Stats } from "../../api/types";
import type { Sample } from "../../app/telemetry";
import { Sparkline } from "../../components/Sparkline";
import { deg, f0, fx, has, type Maybe } from "../../lib/format";
import { tempNum, tempUnitLabel } from "../../lib/temp";

interface Tile {
  label: string;
  value: string;
  unit: string;
  /** One line of context under the number. */
  sub: string;
  /** Recent readings to draw as a line, when the history keeps them. */
  trend?: keyof Sample;
  /** Warning and critical thresholds; the value turns amber or red past them. */
  tone?: [warn: number, bad: number];
  raw?: Maybe;
}

const gb = (mb: number) => (mb / 1024).toFixed(1);

function tiles(s: Stats, powerMode?: string): Tile[] {
  const used = (s.mem_total_mb * s.mem) / 100;
  return [
    {
      label: "CPU clock",
      value: has(s.freq) ? String(s.freq) : "n/a",
      unit: "MHz",
      sub: has(s.freq_max) ? `Core 0 · max ${s.freq_max} MHz` : "Core 0",
    },
    {
      label: "CPU utilization",
      value: f0(s.cpu),
      unit: "%",
      sub: `${s.cores?.length ?? 0} cores`,
      trend: "cpu",
    },
    {
      label: "GPU utilization",
      value: f0(s.gpu),
      unit: "%",
      sub: has(s.gpu_freq) ? `Ampere iGPU · ${s.gpu_freq} MHz` : "Ampere iGPU",
      trend: "gpu",
    },
    {
      label: "Max temperature",
      value: f0(tempNum(s.tmax)),
      unit: tempUnitLabel(),
      sub:
        has(s.tcpu) && has(s.tgpu)
          ? `CPU ${f0(tempNum(s.tcpu))} · GPU ${f0(tempNum(s.tgpu))}`
          : `Warns at ${deg(80)}`,
      trend: "tcpu",
      tone: [80, 90],
      raw: s.tmax,
    },
    {
      label: "Board power",
      value: fx(s.pwr, 1),
      unit: "W",
      sub: powerMode ? `VDD_IN · ${powerMode}` : "VDD_IN",
      trend: "pwr",
    },
    {
      label: "Memory used",
      value: f0(s.mem),
      unit: "%",
      sub: `${gb(used)} of ${gb(s.mem_total_mb)} GB`,
      trend: "mem",
      tone: [85, 95],
      raw: s.mem,
    },
    {
      label: "Storage used",
      value: f0(s.disk),
      unit: "%",
      sub: has(s.disk_free_gb) ? `${s.disk_free_gb} GB free on /` : "Root disk",
      tone: [85, 95],
      raw: s.disk,
    },
    {
      label: "Fan speed",
      value: f0(s.rpm),
      unit: "RPM",
      sub: has(s.pwm) ? `${f0(s.pwm)}% duty` : "Duty n/a",
      trend: "pwm",
    },
  ];
}

function toneOf(t: Tile): string {
  if (!t.tone || !has(t.raw)) return "";
  if (t.raw >= t.tone[1]) return " is-bad";
  if (t.raw >= t.tone[0]) return " is-warn";
  return "";
}

export function StatGrid({
  stats,
  history = [],
  powerMode,
}: {
  stats: Stats | null;
  history?: readonly Sample[];
  /** Name of the current nvpmodel mode, when the board reports it. */
  powerMode?: string;
}) {
  const list = stats ? tiles(stats, powerMode) : [];
  return (
    <dl className="stat-grid" aria-busy={!stats}>
      {list.map((t) => (
        <div className={`stat${toneOf(t)}`} key={t.label}>
          <dt className="stat-k">{t.label}</dt>
          <dd className="stat-v">
            <b>{t.value}</b>
            {t.value !== "n/a" ? <small>{t.unit}</small> : null}
          </dd>
          <dd className="stat-sub">{t.sub}</dd>
          {t.trend ? <Sparkline history={history} k={t.trend} /> : null}
        </div>
      ))}
    </dl>
  );
}
