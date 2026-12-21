/** Top-left: health and the five readings people check first. Hovering one lights its part. */
import { useState } from "react";
import { Link } from "react-router-dom";
import type { Stats } from "../../api/types";
import type { Sample } from "../../app/telemetry";
import { Sparkline } from "../../components/Sparkline";
import { f0, fx, has, pct, type Maybe } from "../../lib/format";
import { tempNum, tempUnitLabel } from "../../lib/temp";
import { scoreTone, type HealthSummary, type Subsystem } from "../../lib/health";

interface Tile {
  label: string;
  value: string;
  unit: string;
  sub: string;
  part: Subsystem;
  /** Which recent readings to draw under the number. */
  trend: keyof Sample;
  /** Hidden first when the stage is narrow. */
  extra?: boolean;
  tone?: string;
}

const band = (v: Maybe, warn: number, bad: number) =>
  !has(v) ? "" : v >= bad ? "is-bad" : v >= warn ? "is-warn" : "";

function tiles(s: Stats): Tile[] {
  return [
    {
      label: "CPU",
      value: f0(s.cpu),
      unit: "%",
      sub: has(s.freq) ? `${s.freq} MHz` : "clock n/a",
      part: "soc",
      trend: "cpu",
      extra: true,
    },
    {
      label: "GPU",
      value: f0(s.gpu),
      unit: "%",
      sub: "Ampere iGPU",
      part: "soc",
      trend: "gpu",
      extra: true,
    },
    {
      label: "Temp",
      value: f0(tempNum(s.tmax)),
      unit: tempUnitLabel(),
      sub: `fan ${pct(s.pwm)}`,
      part: "fan",
      trend: "tcpu",
      tone: band(s.tmax, 80, 90),
    },
    {
      label: "Power",
      value: fx(s.pwr, 1),
      unit: "W",
      sub: "VDD_IN",
      part: "psu",
      trend: "pwr",
    },
    {
      label: "Memory",
      value: f0(s.mem),
      unit: "%",
      sub: `swap ${pct(s.swap)}`,
      part: "ram",
      trend: "mem",
      extra: true,
      tone: band(s.mem, 85, 95),
    },
  ];
}

interface StatStripProps {
  stats: Stats | null;
  history: readonly Sample[];
  health: HealthSummary | null;
  onHighlight(key: Subsystem | null): void;
  ref: React.Ref<HTMLDivElement>;
}

export function StatStrip({ stats, history, health, onHighlight, ref }: StatStripProps) {
  const [all, setAll] = useState(false);
  const list = stats ? tiles(stats) : [];
  const hiddenCount = list.filter((t) => t.extra).length;

  return (
    <div
      className={`ov stat-strip${all ? " show-all" : ""}`}
      ref={ref}
      aria-label="Live statistics"
      role="group"
    >
      <Link to="/diagnose" className="hs hs-health" title="Open the Diagnose page">
        <span className="hs-k">Health</span>
        <span className="hs-v">
          <b className={health ? `tone-${scoreTone(health.score)} score-num` : "score-num"}>
            {health ? health.score : "--"}
          </b>
        </span>
        <span
          className={`hs-sub${health?.issues.length ? ` tone-${scoreTone(health.score)}` : ""}`}
        >
          {!health
            ? "Waiting for telemetry"
            : health.issues.length
              ? `${health.issues.length} ${health.issues.length > 1 ? "alerts" : "alert"}`
              : "All nominal"}
        </span>
      </Link>
      {list.map((t) => (
        <div
          key={t.label}
          className={`hs${t.extra ? " hs-extra" : ""}${t.tone ? ` ${t.tone}` : ""}`}
          onPointerEnter={() => onHighlight(t.part)}
          onPointerLeave={() => onHighlight(null)}
        >
          <span className="hs-k">{t.label}</span>
          <span className="hs-v">
            <b>{t.value}</b>
            {t.value !== "n/a" ? <small>{t.unit}</small> : null}
          </span>
          <span className="hs-sub">{t.sub}</span>
          <Sparkline history={history} k={t.trend} />
        </div>
      ))}
      {list.length ? (
        <button
          type="button"
          className="hs-more"
          aria-expanded={all}
          onClick={() => setAll((v) => !v)}
          title={all ? "Show fewer statistics" : "Show all statistics"}
        >
          {all ? "Less" : `+${hiddenCount}`}
        </button>
      ) : null}
    </div>
  );
}
