/** Keeps the recent readings across a page reload (this browser tab only). */
import type { Sample } from "../app/telemetry";

const KEY = "jetson-dashboard-history";
/** Readings older than this are not worth drawing after a reload. */
const MAX_AGE_MS = 10 * 60 * 1000;

export function loadHistory(
  now = Date.now(),
  storage: Storage | undefined = safeStorage(),
): Sample[] {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(KEY) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (s): s is Sample =>
        typeof s === "object" &&
        s !== null &&
        typeof (s as Sample).t === "number" &&
        now - (s as Sample).t < MAX_AGE_MS,
    );
  } catch {
    return [];
  }
}

export function saveHistory(
  history: readonly Sample[],
  storage: Storage | undefined = safeStorage(),
): void {
  try {
    storage?.setItem(KEY, JSON.stringify(history));
  } catch {
    // storage full or blocked: the charts just start empty next time
  }
}

function safeStorage(): Storage | undefined {
  try {
    return typeof sessionStorage === "undefined" ? undefined : sessionStorage;
  } catch {
    return undefined;
  }
}
