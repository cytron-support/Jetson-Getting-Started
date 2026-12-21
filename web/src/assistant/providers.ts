import type { AiProvider } from "../api/types";

/** Can answer right now: reachable, and has a key if it needs one. */
export function usable(p: AiProvider) {
  return p.available && (!p.needs_key || p.configured);
}

/** Why it cannot answer, in a few words. */
export function whyNot(p: AiProvider): string {
  if (p.needs_key && !p.configured) return "Not connected";
  return p.detail || "Unavailable";
}
