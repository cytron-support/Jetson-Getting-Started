/** Questions to start with, chosen from what the board is doing now. */
import type { Stats } from "../api/types";
import { deg } from "../lib/format";
import { META, type HealthSummary } from "../lib/health";

const GENERAL = [
  "How is my Jetson doing?",
  "How do I check that CUDA works?",
  "Which JetPack version is installed?",
  "How do I connect a CSI camera?",
];

/** Up to four questions: problems first, then general ones. */
export function suggestedQuestions(stats: Stats | null, health: HealthSummary | null): string[] {
  const out: string[] = [];
  if (stats) {
    if (stats.rpm === 0 && (stats.pwm ?? 0) > 0) out.push("Why is the fan stopped?");
    if ((stats.tmax ?? 0) >= 75) out.push(`Why is the board at ${deg(stats.tmax)}?`);
    if ((stats.mem ?? 0) >= 85) out.push("Why is memory almost full, and what can I free?");
    if ((stats.disk ?? 0) >= 90) out.push("What is filling up my storage?");
    if (stats.eth && !stats.eth.link_up) out.push("Why is Ethernet not connected?");
    if (stats.usb?.status === "crit") out.push("Why are my USB devices having problems?");
  }
  for (const key of health?.issues ?? []) {
    const q = `What is wrong with the ${META[key].shortName}?`;
    if (out.length < 3 && !out.some((x) => x.includes(META[key].shortName))) out.push(q);
  }
  for (const q of GENERAL) if (out.length < 4 && !out.includes(q)) out.push(q);
  return out.slice(0, 4);
}
