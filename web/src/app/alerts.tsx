/* eslint-disable react-refresh/only-export-components -- the preference store and the watcher belong together */
/** Alert preferences (kept in this browser) and the watcher that raises them. */
import { useEffect, useRef, useSyncExternalStore } from "react";
import {
  DEFAULT_ALERTS,
  evaluate,
  initialAlertState,
  type AlertPrefs,
  type AlertState,
} from "../lib/alerts";
import { useTelemetry } from "./telemetry";
import { useToast } from "./toast";

export const ALERTS_KEY = "jetson-alerts";

function load(): AlertPrefs {
  try {
    const raw = JSON.parse(
      localStorage.getItem(ALERTS_KEY) ?? "null",
    ) as Partial<AlertPrefs> | null;
    if (!raw || typeof raw !== "object") return DEFAULT_ALERTS;
    return {
      temp: { ...DEFAULT_ALERTS.temp, ...raw.temp },
      mem: { ...DEFAULT_ALERTS.mem, ...raw.mem },
      disk: { ...DEFAULT_ALERTS.disk, ...raw.disk },
      fan: { ...DEFAULT_ALERTS.fan, ...raw.fan },
      oc: { ...DEFAULT_ALERTS.oc, ...raw.oc },
      notify: raw.notify === true,
    };
  } catch {
    return DEFAULT_ALERTS;
  }
}

let current = load();
const listeners = new Set<() => void>();

export function setAlertPrefs(next: AlertPrefs) {
  current = next;
  try {
    localStorage.setItem(ALERTS_KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable: the choice lasts until reload */
  }
  listeners.forEach((l) => l());
}

export function useAlertPrefs(): AlertPrefs {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
  );
}

/** Watches live readings and tells the person when one passes a limit. Draws nothing. */
export function AlertWatcher() {
  const { stats, source } = useTelemetry();
  const prefs = useAlertPrefs();
  const toast = useToast();
  const state = useRef<AlertState>(initialAlertState());

  useEffect(() => {
    if (source !== "live" || !stats) return;
    const result = evaluate(stats, prefs, state.current);
    state.current = result.state;
    for (const message of result.messages) {
      toast(message);
      if (
        prefs.notify &&
        typeof Notification !== "undefined" &&
        Notification.permission === "granted"
      ) {
        new Notification("Jetson", { body: message });
      }
    }
  }, [stats, source, prefs, toast]);

  return null;
}
