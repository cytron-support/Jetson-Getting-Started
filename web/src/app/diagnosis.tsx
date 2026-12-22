/* eslint-disable react-refresh/only-export-components -- provider and its hook belong together */
/**
 * The latest diagnosis report. Kept above the pages so it survives navigation, and so
 * the carrier-board result also feeds the health score everywhere else.
 */
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { getPcb, getScan } from "../api/client";
import type { TelemetrySource } from "../api/telemetry";
import type { PcbReport, ScanResult, Stats } from "../api/types";
import { summarize, type HealthSummary } from "../lib/health";
import { useTelemetry } from "./telemetry";

/** How long to wait for the board checks before showing what we have. */
export const DIAGNOSIS_TIMEOUT_MS = 15000;
/**
 * The scan can finish in under a second, so the progress box stays up for 4 s: the bar fills over
 * the first 3.6 s (FILL_MS in DiagnosisProgress) and rests at 100% for the rest. A slower scan keeps it up longer.
 */
const MIN_RUN_MS = import.meta.env.MODE === "test" ? 0 : 4000;

export interface DiagnosisReport {
  at: Date;
  source: TelemetrySource;
  stats: Stats;
  health: HealthSummary;
  pcb: PcbReport | null;
  scan: ScanResult | null;
  /** Parts of the scan that failed, in plain words. */
  problems: string[];
}

interface Diagnosis {
  report: DiagnosisReport | null;
  running: boolean;
  /** `hold`: keep `running` on for at least MIN_RUN_MS, so the progress box can be read. */
  run(opts?: { hold?: boolean }): Promise<DiagnosisReport | null>;
  clear(): void;
}

const DiagnosisContext = createContext<Diagnosis | null>(null);

function demoScan(stats: Stats): ScanResult {
  return {
    failed: [],
    errors: [],
    jetpack: stats.info.l4t,
    cuda: true,
    usb: stats.usb,
    eth: stats.eth,
    dp: stats.dp,
    gpio: stats.gpio,
  };
}

export function DiagnosisProvider({ children }: { children: ReactNode }) {
  const { source, stats } = useTelemetry();
  const [report, setReport] = useState<DiagnosisReport | null>(null);
  const [running, setRunning] = useState(false);

  const run = useCallback(
    async (opts?: { hold?: boolean }) => {
      if (!stats || !source) return null;
      setRunning(true);
      const minShow = new Promise((done) => setTimeout(done, opts?.hold ? MIN_RUN_MS : 0));
      const problems: string[] = [];
      let pcb: PcbReport | null = null;
      let scan: ScanResult | null = null;
      try {
        if (source === "live") {
          const signal = AbortSignal.timeout(DIAGNOSIS_TIMEOUT_MS);
          const [p, s] = await Promise.allSettled([getPcb({ signal }), getScan({ signal })]);
          if (p.status === "fulfilled") pcb = p.value;
          else problems.push("The carrier-board checks did not finish.");
          if (s.status === "fulfilled") scan = s.value;
          else problems.push("The system scan (services, JetPack, kernel log) did not finish.");
        } else {
          scan = demoScan(stats);
        }
        const next: DiagnosisReport = {
          at: new Date(),
          source,
          stats,
          health: summarize(stats, pcb),
          pcb,
          scan,
          problems,
        };
        await minShow;
        setReport(next);
        return next;
      } finally {
        setRunning(false);
      }
    },
    [source, stats],
  );

  const clear = useCallback(() => setReport(null), []);
  const value = useMemo(() => ({ report, running, run, clear }), [report, running, run, clear]);
  return <DiagnosisContext.Provider value={value}>{children}</DiagnosisContext.Provider>;
}

export function useDiagnosis(): Diagnosis {
  const ctx = useContext(DiagnosisContext);
  if (!ctx) throw new Error("useDiagnosis must be used inside DiagnosisProvider");
  return ctx;
}

/** Live health, including the latest carrier-board result once a diagnosis has run. */
export function useHealth(): HealthSummary | null {
  const { stats } = useTelemetry();
  const { report } = useDiagnosis();
  return useMemo(() => (stats ? summarize(stats, report?.pcb ?? null) : null), [stats, report]);
}
