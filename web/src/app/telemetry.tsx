/* eslint-disable react-refresh/only-export-components -- provider and its hook belong together */
/**
 * One telemetry poll for the whole app. Every page reads the same sample, and a short
 * history is kept here (not in a chart) so the Monitoring charts are already filled
 * when you open them.
 */
import { loadHistory, saveHistory } from "../lib/historyStore";
import { useQuery } from "@tanstack/react-query";
import { createContext, useContext, useRef, type ReactNode } from "react";
import { fetchTelemetry, type TelemetrySource } from "../api/telemetry";
import type { Stats } from "../api/types";
import { useSettings } from "./settings";

export const HISTORY_LENGTH = 60; // about two minutes at the default poll

export interface Sample {
  tcpu: number | null;
  tgpu: number | null;
  pwm: number | null;
  cpu: number | null;
  gpu: number | null;
  mem: number | null;
  pwr: number | null;
  rpm: number | null;
  gfreq: number | null;
  /** When the sample was taken (ms), and the since-boot counters the activity charts difference. */
  t: number;
  rx: number | null;
  tx: number | null;
  dr: number | null;
  dw: number | null;
}

export interface Telemetry {
  /** null until the first sample arrives. */
  source: TelemetrySource | null;
  stats: Stats | null;
  history: readonly Sample[];
  error: unknown;
}

const TelemetryContext = createContext<Telemetry | null>(null);

const toSample = (s: Stats): Sample => ({
  tcpu: s.tcpu,
  tgpu: s.tgpu,
  pwm: s.pwm,
  cpu: s.cpu,
  gpu: s.gpu,
  mem: s.mem,
  pwr: s.pwr,
  rpm: s.rpm,
  gfreq: s.gpu_freq,
  t: Date.now(),
  rx: s.net_rx,
  tx: s.net_tx,
  dr: s.disk_read,
  dw: s.disk_write,
});

export function TelemetryProvider({ children }: { children: ReactNode }) {
  const { fault, refreshMs } = useSettings();
  const history = useRef<Sample[] | null>(null);

  const { data, error } = useQuery({
    queryKey: ["telemetry", fault],
    queryFn: async () => {
      const result = await fetchTelemetry(fault);
      const kept = (history.current ??= loadHistory());
      history.current = [...kept, toSample(result.stats)].slice(-HISTORY_LENGTH);
      saveHistory(history.current);
      return { ...result, history: history.current };
    },
    refetchInterval: refreshMs,
    refetchIntervalInBackground: false,
    placeholderData: (previous) => previous,
  });

  const value: Telemetry = {
    source: data?.source ?? null,
    stats: data?.stats ?? null,
    history: data?.history ?? [],
    error,
  };
  return <TelemetryContext.Provider value={value}>{children}</TelemetryContext.Provider>;
}

export function useTelemetry(): Telemetry {
  const ctx = useContext(TelemetryContext);
  if (!ctx) throw new Error("useTelemetry must be used inside TelemetryProvider");
  return ctx;
}

/** True when talking to a real board, so controls can be used. */
export const useIsLive = () => useTelemetry().source === "live";
