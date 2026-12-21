/**
 * Live charts and sensor readings for the board. Colours come from the design
 * tokens and are re-read when the theme changes.
 */
import {
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Filler,
  Legend,
  LinearScale,
  LineElement,
  PointElement,
  RadialLinearScale,
  Tooltip,
  type ChartOptions,
} from "chart.js";
import { useMemo } from "react";
import { Bar, Line, Radar } from "react-chartjs-2";
import { useHealth } from "../../app/diagnosis";
import { useSettings } from "../../app/settings";
import { HISTORY_LENGTH, useTelemetry, type Sample } from "../../app/telemetry";
import { deg, has, pct, withUnit } from "../../lib/format";
import { META, SUBSYSTEMS } from "../../lib/health";
import { downloadReadings } from "../../lib/exportReadings";
import { mbPerSecond } from "../../lib/rates";
import { tempNum, tempUnitLabel } from "../../lib/temp";

// Chart text in the app font (Chart.js defaults to Helvetica).
ChartJS.defaults.font.family = "'Inter', system-ui, -apple-system, sans-serif";
ChartJS.defaults.font.size = 12;

ChartJS.register(
  CategoryScale,
  LinearScale,
  RadialLinearScale,
  PointElement,
  LineElement,
  BarElement,
  Filler,
  Legend,
  Tooltip,
);

interface Palette {
  grid: string;
  tick: string;
  s1: string;
  s2: string;
  s3: string;
  s4: string;
  s5: string;
  ok: string;
  warn: string;
  bad: string;
}

/** `theme` only keys the memo: the colours come from the CSS custom properties. */
function readPalette(theme: string): Palette {
  void theme;
  const css = getComputedStyle(document.documentElement);
  const v = (name: string) => css.getPropertyValue(name).trim();
  return {
    grid: v("--chart-grid"),
    tick: v("--chart-tick"),
    s1: v("--series-1"),
    s2: v("--series-2"),
    s3: v("--series-3"),
    s4: v("--series-4"),
    s5: v("--series-5"),
    ok: v("--ok"),
    warn: v("--warn"),
    bad: v("--bad"),
  };
}

/** "#76b900" + 0.2 -> "rgba(118, 185, 0, 0.2)". Canvas fills need a plain colour. */
function alpha(hex: string, a: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return hex;
  const n = Number.parseInt(m[1] ?? "", 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

/** Pad the history on the left so lines scroll in from the right. */
function series(history: readonly Sample[], key: keyof Sample): (number | null)[] {
  const pad = Array<null>(Math.max(0, HISTORY_LENGTH - history.length)).fill(null);
  return [...pad, ...history.map((h) => h[key])];
}

/** A temperature history in the unit chosen in Settings. */
function tempSeries(history: readonly Sample[], key: "tcpu" | "tgpu"): (number | null)[] {
  return series(history, key).map((v) => tempNum(v));
}

const LABELS = Array<string>(HISTORY_LENGTH).fill("");
/** Radar radius for healthy, warning and critical. */
const RADAR_VALUE = [100, 56, 16] as const;

function lineOptions(p: Palette, yMin: number, yMax: number, y1 = false): ChartOptions<"line"> {
  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    spanGaps: true,
    interaction: { mode: "index", intersect: false },
    elements: { point: { radius: 0 }, line: { borderWidth: 2, tension: 0.3 } },
    plugins: {
      legend: { labels: { color: p.tick, boxWidth: 9, boxHeight: 9, usePointStyle: true } },
      tooltip: { enabled: true },
    },
    scales: {
      x: { display: false },
      y: {
        min: yMin,
        max: yMax,
        grid: { color: p.grid },
        ticks: { color: p.tick },
        ...(y1 ? { title: { display: true, text: tempUnitLabel(), color: p.tick } } : {}),
      },
      ...(y1
        ? {
            y1: {
              position: "right" as const,
              min: 0,
              max: 100,
              grid: { drawOnChartArea: false },
              ticks: { color: p.tick },
              title: { display: true, text: "Fan %", color: p.tick },
            },
          }
        : {}),
    },
  };
}

function ChartCard({
  title,
  meta,
  children,
  tall,
}: {
  title: string;
  meta?: string;
  children: React.ReactNode;
  tall?: boolean;
}) {
  return (
    <section className="card">
      <div className="card-head">
        <h2>{title}</h2>
        {meta ? <span className="card-meta mono">{meta}</span> : null}
      </div>
      <div className={tall ? "chart chart-tall" : "chart"}>{children}</div>
    </section>
  );
}

/** y axis that starts at zero and grows with the traffic, instead of a fixed range. */
function activityScales(p: Palette): ChartOptions<"line">["scales"] {
  return {
    x: { display: false },
    y: {
      beginAtZero: true,
      suggestedMax: 1,
      grid: { color: p.grid },
      ticks: { color: p.tick },
    },
  };
}

/** Every thermal sensor the board reports, plus the throttling counter and GPU clock. */
function SensorsCard({
  temps,
  oc,
  gpuMhz,
  gpuLoad,
}: {
  temps: Record<string, number>;
  oc: number | null;
  gpuMhz: number | null;
  gpuLoad: number | null;
}) {
  const sensors = Object.entries(temps).sort((a, b) => b[1] - a[1]);
  const toneOf = (c: number) => (c >= 90 ? "bad" : c >= 80 ? "warn" : "ok");
  return (
    <section className="card">
      <div className="card-head">
        <h2>Sensors and throttling</h2>
        <span className="card-meta mono">
          {has(gpuMhz) ? `GPU ${gpuMhz} MHz` : has(gpuLoad) ? `GPU ${pct(gpuLoad)}` : ""}
        </span>
      </div>
      <p className={`throttle-note${has(oc) ? ` tone-${oc > 0 ? "warn" : "ok"}` : ""}`}>
        {!has(oc)
          ? "Over-current throttling: not reported on this board."
          : oc === 0
            ? "No over-current throttling since boot."
            : `${oc} over-current throttle ${oc === 1 ? "event" : "events"} since boot. The board slowed down to protect its power supply.`}
      </p>
      {sensors.length ? (
        <ul className="sensor-list">
          {sensors.map(([name, c]) => (
            <li key={name}>
              <span className="sensor-name">{name}</span>
              <span className="bar" aria-hidden="true">
                <span
                  className={`bar-fill tone-${toneOf(c)}`}
                  style={{ width: `${Math.min(100, Math.max(0, c))}%` }}
                />
              </span>
              <span className="mono sensor-val">
                {tempNum(c).toFixed(1)} {tempUnitLabel()}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty-note">No temperature sensors reported.</p>
      )}
    </section>
  );
}

export default function MonitoringTab() {
  const { stats: s, history } = useTelemetry();
  const health = useHealth();
  const { theme } = useSettings();
  const p = useMemo(() => readPalette(theme), [theme]);

  if (!s) return <p className="empty-note">Waiting for telemetry…</p>;

  const cores = (s.cores?.length ? s.cores : [0, 0, 0, 0, 0, 0]).slice(0, 12);
  const ramTotal = s.mem_total_mb / 1024;
  const rails = s.rails ?? {};
  const railW = (v: number | undefined) => (has(v) ? `${v.toFixed(1)} W` : "n/a");

  return (
    <div className="tabpanel card-grid">
      <div className="grid-toolbar">
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => downloadReadings(history)}
          disabled={!history.length}
        >
          Download readings (CSV)
        </button>
      </div>
      <ChartCard
        title="Temperature and fan"
        meta={`${deg(s.tmax)} · fan ${pct(s.pwm)}${has(s.rpm) ? ` · ${s.rpm} rpm` : ""}`}
      >
        <Line
          aria-label="CPU and GPU temperature and fan duty over the last two minutes"
          role="img"
          options={lineOptions(p, tempNum(20), tempNum(105), true)}
          data={{
            labels: LABELS,
            datasets: [
              {
                label: `CPU (${tempUnitLabel()})`,
                data: tempSeries(history, "tcpu"),
                borderColor: p.s4,
                yAxisID: "y",
              },
              {
                label: `GPU (${tempUnitLabel()})`,
                data: tempSeries(history, "tgpu"),
                borderColor: p.s5,
                yAxisID: "y",
              },
              {
                label: "Fan (%)",
                data: series(history, "pwm"),
                borderColor: p.s2,
                yAxisID: "y1",
                borderDash: [4, 3],
              },
            ],
          }}
        />
      </ChartCard>

      <ChartCard title="CPU, GPU and memory load" meta={`CPU ${pct(s.cpu)} · GPU ${pct(s.gpu)}`}>
        <Line
          aria-label="CPU, GPU and memory load over the last two minutes"
          role="img"
          options={lineOptions(p, 0, 100)}
          data={{
            labels: LABELS,
            datasets: [
              { label: "CPU (%)", data: series(history, "cpu"), borderColor: p.s1 },
              { label: "GPU (%)", data: series(history, "gpu"), borderColor: p.s2 },
              { label: "Memory (%)", data: series(history, "mem"), borderColor: p.s3 },
            ],
          }}
        />
      </ChartCard>

      <ChartCard
        title="Per-core CPU load"
        meta={
          has(s.freq) ? `${s.freq}${has(s.freq_max) ? ` of ${s.freq_max}` : ""} MHz` : undefined
        }
      >
        <Bar
          aria-label="Load of each CPU core"
          role="img"
          options={{
            responsive: true,
            maintainAspectRatio: false,
            animation: false,
            plugins: { legend: { display: false } },
            scales: {
              x: { grid: { display: false }, ticks: { color: p.tick } },
              y: { min: 0, max: 100, grid: { color: p.grid }, ticks: { color: p.tick } },
            },
          }}
          data={{
            labels: cores.map((_, i) => `C${i + 1}`),
            datasets: [
              {
                label: "Core load (%)",
                data: cores,
                backgroundColor: cores.map((v) => (v >= 85 ? p.bad : v >= 60 ? p.warn : p.ok)),
                borderRadius: 2,
                maxBarThickness: 28,
              },
            ],
          }}
        />
      </ChartCard>

      <ChartCard title="Power draw and INA3221 rails" meta={withUnit(s.pwr, "W", 1)}>
        <div className="rail-chips">
          <span>
            VDD_IN <b className="mono">{railW(rails.VDD_IN ?? s.pwr ?? undefined)}</b>
          </span>
          <span>
            CPU_GPU_CV <b className="mono">{railW(rails.VDD_CPU_GPU_CV)}</b>
          </span>
          <span>
            VDD_SOC <b className="mono">{railW(rails.VDD_SOC)}</b>
          </span>
        </div>
        <div className="chart-fill">
          <Line
            aria-label="Board power draw over the last two minutes"
            role="img"
            options={lineOptions(p, 0, 32)}
            data={{
              labels: LABELS,
              datasets: [
                {
                  label: "VDD_IN (W)",
                  data: series(history, "pwr"),
                  borderColor: p.s1,
                  backgroundColor: alpha(p.s1, 0.2),
                  fill: true,
                },
              ],
            }}
          />
        </div>
      </ChartCard>

      <ChartCard title="Network and disk activity" meta="MB per second">
        <Line
          aria-label="Network and disk traffic over the last two minutes"
          role="img"
          options={{ ...lineOptions(p, 0, 0), scales: activityScales(p) }}
          data={{
            labels: LABELS,
            datasets: [
              { label: "Network in", data: mbPerSecond(history, "rx"), borderColor: p.s1 },
              { label: "Network out", data: mbPerSecond(history, "tx"), borderColor: p.s2 },
              { label: "Disk read", data: mbPerSecond(history, "dr"), borderColor: p.s3 },
              { label: "Disk write", data: mbPerSecond(history, "dw"), borderColor: p.s4 },
            ],
          }}
        />
      </ChartCard>

      <SensorsCard temps={s.temps ?? {}} oc={s.oc_events} gpuMhz={s.gpu_freq} gpuLoad={s.gpu} />

      <ChartCard title="Memory, swap and storage" meta={`${s.disk_free_gb ?? "n/a"} GB free`}>
        <Bar
          aria-label="Memory, swap and storage use"
          role="img"
          options={{
            indexAxis: "y",
            responsive: true,
            maintainAspectRatio: false,
            animation: false,
            plugins: { legend: { display: false } },
            scales: {
              x: { min: 0, max: 100, grid: { color: p.grid }, ticks: { color: p.tick } },
              y: { grid: { display: false }, ticks: { color: p.tick } },
            },
          }}
          data={{
            labels: [
              `Memory (${((ramTotal * s.mem) / 100).toFixed(1)} of ${ramTotal.toFixed(1)} GB, ${pct(s.mem)})`,
              `Swap (${pct(s.swap)})`,
              `Storage (${s.disk_free_gb ?? "n/a"} GB free)`,
            ],
            datasets: [
              {
                label: "Used (%)",
                data: [s.mem ?? 0, s.swap ?? 0, s.disk ?? 0],
                backgroundColor: [p.s3, p.s2, p.s1],
                borderRadius: 2,
                barThickness: 18,
              },
            ],
          }}
        />
      </ChartCard>

      <ChartCard title="Subsystem health" meta={health ? `${health.score}/100` : undefined} tall>
        <Radar
          aria-label="Health of each of the ten subsystems"
          role="img"
          options={{
            responsive: true,
            maintainAspectRatio: false,
            animation: false,
            plugins: { legend: { display: false } },
            scales: {
              r: {
                min: 0,
                max: 100,
                ticks: { display: false },
                grid: { color: p.grid },
                angleLines: { color: p.grid },
                pointLabels: { color: p.tick, font: { size: 11, weight: 600 } },
              },
            },
          }}
          data={{
            labels: SUBSYSTEMS.map((k) => META[k].axis),
            datasets: [
              {
                label: "Health",
                data: SUBSYSTEMS.map((k) => RADAR_VALUE[health?.levels[k] ?? 0]),
                borderColor: p.ok,
                backgroundColor: alpha(p.ok, 0.22),
                borderWidth: 2,
                pointRadius: 3,
              },
            ],
          }}
        />
      </ChartCard>
    </div>
  );
}
