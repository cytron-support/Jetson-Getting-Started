/**
 * Alerts for a live Jetson: which readings are past a limit the person chose. Pure, so it can be
 * tested; app/alerts.tsx runs it on every telemetry sample.
 */
import type { Stats } from "../api/types";
import { deg } from "./format";

export type AlertId = "temp" | "mem" | "disk" | "fan" | "oc";

export interface AlertPrefs {
  temp: { on: boolean; limit: number };
  mem: { on: boolean; limit: number };
  disk: { on: boolean; limit: number };
  fan: { on: boolean };
  oc: { on: boolean };
  /** Also show a system notification (needs the browser's permission). */
  notify: boolean;
}

export const DEFAULT_ALERTS: AlertPrefs = {
  temp: { on: true, limit: 85 },
  mem: { on: true, limit: 90 },
  disk: { on: true, limit: 90 },
  fan: { on: true },
  oc: { on: true },
  notify: false,
};

export const LIMIT_CHOICES = {
  temp: [70, 75, 80, 85, 90],
  mem: [80, 85, 90, 95],
  disk: [80, 85, 90, 95],
} as const;

/** How far a reading must fall back before the same alert can fire again. */
const REARM_MARGIN = { temp: 5, mem: 5, disk: 2 } as const;

export interface AlertState {
  /** An alert is armed until it fires, and again once the reading has recovered. */
  armed: Record<AlertId, boolean>;
  /** Over-current events seen so far; null until the first sample. */
  oc: number | null;
}

export const initialAlertState = (): AlertState => ({
  armed: { temp: true, mem: true, disk: true, fan: true, oc: true },
  oc: null,
});

export function evaluate(
  stats: Stats,
  prefs: AlertPrefs,
  state: AlertState,
): { messages: string[]; state: AlertState } {
  const armed = { ...state.armed };
  const messages: string[] = [];

  const level = (id: "temp" | "mem" | "disk", value: number | null, text: string) => {
    if (!prefs[id].on || value === null) return;
    if (value >= prefs[id].limit) {
      if (armed[id]) messages.push(text);
      armed[id] = false;
    } else if (value < prefs[id].limit - REARM_MARGIN[id]) {
      armed[id] = true;
    }
  };

  level("temp", stats.tmax, `The board is at ${deg(stats.tmax)}.`);
  level("mem", stats.mem, `Memory is ${Math.round(stats.mem)}% full.`);
  level("disk", stats.disk, `Storage is ${Math.round(stats.disk ?? 0)}% full.`);

  if (prefs.fan.on) {
    const stalled = stats.rpm === 0 && (stats.pwm ?? 0) >= 30;
    if (stalled && armed.fan)
      messages.push("The fan is not spinning although it is being asked to.");
    if (stalled) armed.fan = false;
    else if ((stats.rpm ?? 0) > 0) armed.fan = true;
  }

  let oc = state.oc;
  if (stats.oc_events !== null) {
    if (prefs.oc.on && oc !== null && stats.oc_events > oc) {
      messages.push(
        "Over-current throttling happened. The power supply may be too weak for the load.",
      );
    }
    oc = stats.oc_events;
  }

  return { messages, state: { armed, oc } };
}
