/**
 * Diagnose: one scan of the whole board. Before a run it says what will be checked; after, it
 * shows a score, the problems first as cards, and folds the healthy checks away.
 */
import type { ReactNode } from "react";
import { useDiagnosis, type DiagnosisReport } from "../app/diagnosis";
import { useOpenRequest } from "../app/openRequest";
import { useTelemetry } from "../app/telemetry";
import { useToast } from "../app/toast";
import { useAssistant } from "../assistant/store";
import {
  BoltIcon,
  ChevronDownIcon,
  ChipIcon,
  CopyIcon,
  DiagnoseIcon,
  DriveIcon,
  NetworkIcon,
  RefreshIcon,
  SparkleIcon,
  ThermometerIcon,
} from "../components/icons";
import { Page } from "../components/Page";
import {
  LEVEL_LABEL,
  LEVEL_TONE,
  META,
  reading,
  scoreTone,
  statusLevel,
  SUBSYSTEMS,
  type Level,
} from "../lib/health";
import "./diagnose.css";

const SCANS = [
  "Power rails",
  "Thermal zones",
  "PCIe and NVMe",
  "I2C bus",
  "Over-current events",
  "Kernel faults",
  "Failed services",
  "JetPack and CUDA install",
] as const;

/** One line in the report: a subsystem or a carrier board check. */
interface Finding {
  id: string;
  name: string;
  detail: string;
  level: Level;
  tip?: string;
  mono?: boolean;
}

/** A small icon for the area a finding belongs to, picked from its name. */
function AreaIcon({ name }: { name: string }) {
  const n = name.toLowerCase();
  const Icon = /power|rail|ina|current|psu|supply/.test(n)
    ? BoltIcon
    : /therm|temp|fan|cool/.test(n)
      ? ThermometerIcon
      : /ethernet|phy|network|usb|display|dp\b/.test(n)
        ? NetworkIcon
        : /nvme|ssd|storage|pcie|m\.2|disk/.test(n)
          ? DriveIcon
          : ChipIcon;
  return <Icon size={18} className="dx-area" />;
}

function findings(report: DiagnosisReport): Finding[] {
  const { stats, health, pcb } = report;
  // The carrier board's own checks stand in for the overall "pcb" row, so it is not listed twice.
  const keys = pcb?.checks.length ? SUBSYSTEMS.filter((k) => k !== "pcb") : SUBSYSTEMS;
  const subsystems = keys.map((key) => ({
    id: `sub-${key}`,
    name: META[key].name,
    detail: reading(key, stats, pcb),
    level: health.levels[key],
    tip: META[key].tip[health.levels[key]],
    mono: true,
  }));
  const board = (pcb?.checks ?? []).map((c, i) => ({
    id: `pcb-${c.id}-${i}`,
    name: c.name,
    detail: c.detail,
    level: statusLevel(c.status),
  }));
  return [...subsystems, ...board];
}

/** Plain text for a support request. Leaves out the hostname and address on purpose. */
function reportText(report: DiagnosisReport, all: Finding[]): string {
  const lines = [
    `Diagnosis ${report.health.score}/100, ${report.at.toLocaleString()}${
      report.source === "demo" ? " (simulated demo data)" : ""
    }`,
  ];
  const bad = all.filter((f) => f.level > 0);
  if (!bad.length) lines.push("All checks passed.");
  for (const f of bad) lines.push(`${LEVEL_LABEL[f.level]}: ${f.name}: ${f.detail}`);
  const { scan } = report;
  if (scan) {
    lines.push(
      `Failed services: ${scan.failed.length ? scan.failed.join(", ") : "none"}`,
      `Jetson Linux: ${scan.jetpack || "n/a"}`,
      `CUDA toolkit: ${scan.cuda ? "installed" : "not found"}`,
    );
  }
  return lines.join("\n");
}

function ScoreRing({ score }: { score: number }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const value = Math.max(0, Math.min(100, score));
  return (
    <div
      className={`dx-ring tone-${scoreTone(score)}`}
      role="img"
      aria-label={`Score ${score} out of 100`}
    >
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <circle className="dx-ring-track" cx="60" cy="60" r={r} />
        <circle
          className="dx-ring-value"
          cx="60"
          cy="60"
          r={r}
          strokeDasharray={`${(c * value) / 100} ${c}`}
          transform="rotate(-90 60 60)"
        />
      </svg>
      <span className="dx-ring-num">
        <b>{score}</b>
        <small>/100</small>
      </span>
    </div>
  );
}

function Count({ level, n }: { level: Level; n: number }) {
  return (
    <li className={`tone-${LEVEL_TONE[level]}`}>
      <b>{n}</b> {LEVEL_LABEL[level]}
    </li>
  );
}

function AskButton({ label, detail }: { label: string; detail: string }) {
  const { ask } = useAssistant();
  return (
    <button
      type="button"
      className="btn-text check-ask"
      onClick={() => ask({ kind: "finding", label, detail })}
    >
      Ask about this
    </button>
  );
}

function Problem({ f }: { f: Finding }) {
  return (
    <li className={`dx-problem tone-${LEVEL_TONE[f.level]}`}>
      <div className="dx-problem-head">
        <span className="dx-problem-name">
          <AreaIcon name={f.name} />
          <span className="check-name">{f.name}</span>
        </span>
        <span className={`pill tone-${LEVEL_TONE[f.level]}`}>{LEVEL_LABEL[f.level]}</span>
      </div>
      <p className={`check-detail${f.mono ? " mono" : ""}`}>{f.detail}</p>
      {f.tip ? <p className="check-tip">{f.tip}</p> : null}
      <AskButton label={f.name} detail={`${LEVEL_LABEL[f.level]} · ${f.detail}`} />
    </li>
  );
}

function Fold({
  title,
  hint,
  tone,
  open,
  children,
}: {
  title: string;
  hint?: string;
  tone?: "ok" | "warn" | "bad";
  open?: boolean;
  children: ReactNode;
}) {
  return (
    <details className={`dx-fold${tone ? ` tone-${tone}` : ""}`} open={open}>
      <summary>
        <span className="dx-fold-text">
          <span className="dx-fold-title">{title}</span>
          {hint ? <span className="dx-fold-hint">{hint}</span> : null}
        </span>
        <ChevronDownIcon />
      </summary>
      <div className="dx-fold-body">{children}</div>
    </details>
  );
}

function Report({
  report,
  running,
  onRun,
}: {
  report: DiagnosisReport;
  running: boolean;
  onRun: () => void;
}) {
  const { health, pcb, scan } = report;
  const toast = useToast();
  const { ask } = useAssistant();
  const all = findings(report);
  const bad = all.filter((f) => f.level > 0).sort((a, b) => b.level - a.level);
  const good = all.filter((f) => f.level === 0);
  const count = (l: Level) => all.filter((f) => f.level === l).length;
  const kernel = [...(pcb?.log ?? []).slice(-5), ...(scan?.errors ?? []).slice(0, 5)];
  const softwareBad = !!scan && (scan.failed.length > 0 || !scan.cuda);

  const verdict = bad.length
    ? `${bad.length} ${bad.length > 1 ? "things need" : "thing needs"} attention`
    : "Everything looks healthy";
  const text = reportText(report, all);

  const copy = () => {
    void navigator.clipboard?.writeText(text).then(
      () => toast("Report copied"),
      () => toast("Could not copy. Select the text and copy it by hand."),
    );
  };

  return (
    <div className="dx-report" aria-live="polite">
      <div className="dx-summary">
        <ScoreRing score={health.score} />
        <div className="dx-summary-text">
          <h2 className="dx-verdict">{verdict}</h2>
          <p className="note">
            Scanned {report.at.toLocaleTimeString()}
            {report.source === "demo" ? " · simulated demo data" : ""}
            {pcb ? ` · carrier board ${pcb.score}/100` : ""}
          </p>
          <ul className="dx-counts" aria-label="Results">
            <Count level={0} n={count(0)} />
            <Count level={1} n={count(1)} />
            <Count level={2} n={count(2)} />
          </ul>
          <div className="dx-actions">
            <button type="button" className="btn btn-primary" onClick={onRun} disabled={running}>
              <RefreshIcon size={16} />
              {running ? "Scanning…" : "Run again"}
            </button>
            <button type="button" className="btn btn-secondary" onClick={copy}>
              <CopyIcon size={16} />
              Copy report
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => ask({ kind: "finding", label: "Diagnosis report", detail: text })}
            >
              <SparkleIcon size={16} />
              Ask the assistant
            </button>
          </div>
        </div>
      </div>

      {report.problems.length ? (
        <div className="callout tone-warn" role="alert">
          {report.problems.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </div>
      ) : null}

      {bad.length ? (
        <section aria-labelledby="dx-attention">
          <h2 className="sec-title" id="dx-attention">
            Needs attention
          </h2>
          <ul className="dx-problems">
            {bad.map((f) => (
              <Problem key={f.id} f={f} />
            ))}
          </ul>
        </section>
      ) : (
        <div className="callout tone-ok" role="status">
          <p>All {all.length} checks are healthy.</p>
        </div>
      )}

      <div className="dx-folds">
        {good.length ? (
          <Fold title={`${good.length} checks passed`} hint="Subsystems and carrier board checks">
            <ul className="check-list">
              {good.map((f) => (
                <li key={f.id} className="check tone-ok">
                  <div className="check-main">
                    <span className="check-name">{f.name}</span>
                    <span className={`check-detail${f.mono ? " mono" : ""}`}>{f.detail}</span>
                  </div>
                  <span className="pill tone-ok">Healthy</span>
                </li>
              ))}
            </ul>
          </Fold>
        ) : null}

        {scan ? (
          <Fold
            title="Software"
            hint={`${scan.failed.length ? `${scan.failed.length} failed` : "No failed services"} · ${
              scan.jetpack || "n/a"
            } · CUDA ${scan.cuda ? "found" : "not found"}`}
            tone={softwareBad ? "warn" : undefined}
            open={softwareBad}
          >
            <dl className="kv">
              <div>
                <dt>Failed services</dt>
                <dd className={scan.failed.length ? "text-bad" : undefined}>
                  {scan.failed.length ? scan.failed.join(", ") : "None"}
                </dd>
              </div>
              <div>
                <dt>JetPack / L4T</dt>
                <dd className="mono">{scan.jetpack || "n/a"}</dd>
              </div>
              <div>
                <dt>CUDA toolkit</dt>
                <dd className={scan.cuda ? undefined : "text-warn"}>
                  {scan.cuda ? "Installed" : "Not found"}
                </dd>
              </div>
            </dl>
          </Fold>
        ) : null}

        {kernel.length ? (
          <Fold title="Recent kernel messages" hint={`${kernel.length} lines`}>
            <pre className="log">{kernel.join("\n")}</pre>
          </Fold>
        ) : null}
      </div>
    </div>
  );
}

export function DiagnosePage() {
  const { stats, source } = useTelemetry();
  const { report, running, run } = useDiagnosis();
  const toast = useToast();

  const start = async () => {
    const r = await run();
    if (!r) return;
    const n = r.health.issues.length;
    toast(
      n
        ? `Diagnosis found ${n} ${n > 1 ? "issues" : "issue"}.`
        : `Diagnosis complete · ${r.health.score}/100.`,
    );
  };

  // "Run diagnosis" suggested by the assistant
  useOpenRequest(
    (s) => s.run === true,
    () => {
      if (!running) void start();
    },
  );

  return (
    <Page title="Diagnose">
      {report ? (
        <section className="sec sec-first">
          <Report report={report} running={running} onRun={start} />
        </section>
      ) : (
        <section className="sec sec-first dx-intro" aria-labelledby="dx-intro-title">
          <span className="dx-intro-icon" aria-hidden="true">
            <DiagnoseIcon size={28} />
          </span>
          <div className="dx-intro-body">
            <h2 className="dx-intro-title" id="dx-intro-title">
              Check the whole board in one go
            </h2>
            <p className="dx-intro-sub">
              One scan reads every subsystem and builds a report with a score. It only reads sensors
              and logs. Nothing on the board is changed.
            </p>
            <div className="dx-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={start}
                disabled={running || !stats}
              >
                <DiagnoseIcon size={16} />
                {running ? "Scanning…" : source === "demo" ? "Run demo diagnosis" : "Run diagnosis"}
              </button>
              {running ? <span className="dx-spinner" aria-hidden="true" /> : null}
            </div>
            <h3 className="dx-scans-title">What it checks</h3>
            <ul className="dx-scans">
              {SCANS.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ul>
          </div>
        </section>
      )}
    </Page>
  );
}
