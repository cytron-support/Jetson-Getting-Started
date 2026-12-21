/**
 * Subsystem health, ported from the original single-page dashboard (KEYS, META, lvl, refreshUI).
 */
import type { PcbReport, Stats, Status } from "../api/types";
import { deg, f0, has, pct, type Maybe } from "./format";

export type Level = 0 | 1 | 2;
export const LEVEL_LABEL = ["Healthy", "Warning", "Critical"] as const;
export const LEVEL_TONE = ["ok", "warn", "bad"] as const;
/** Points taken off the score for a warning or critical subsystem. */
const PENALTY = [0, 6, 18] as const;

export const SUBSYSTEMS = [
  "soc",
  "ram",
  "fan",
  "ssd",
  "psu",
  "usb",
  "eth",
  "dp",
  "gpio",
  "pcb",
] as const;
export type Subsystem = (typeof SUBSYSTEMS)[number];

interface SubsystemMeta {
  name: string;
  shortName: string;
  /** Short axis label for the health radar. */
  axis: string;
  /** Advice for each level: healthy, warning, critical. */
  tip: readonly [string, string, string];
}

export const META: Record<Subsystem, SubsystemMeta> = {
  soc: {
    name: "Orin SoC (CPU + GPU)",
    shortName: "Orin SoC",
    axis: "SoC",
    tip: [
      "All 6 CPU cores and the Ampere GPU are within safe thermal and load limits.",
      "Elevated temperature or heavy compute load. Make sure the heatsink airflow is clear.",
      "Critical temperature or load. Reduce the AI batch size and check the fan.",
    ],
  },
  ram: {
    name: "LPDDR5 unified memory",
    shortName: "Memory",
    axis: "RAM",
    tip: [
      "Memory headroom is healthy with little swap activity.",
      "Memory use above 80%. Close unused containers or trim the TensorRT workspace.",
      "Memory nearly exhausted, with a high risk of the OOM killer. Free memory now.",
    ],
  },
  fan: {
    name: "PWM cooling fan",
    shortName: "Fan",
    axis: "Fan",
    tip: [
      "Fan speed is following the thermal curve.",
      "Fan running near 100%. Check the intake clearance and heatsink dust.",
      "Fan stall while the board is hot. Check the 4-pin fan cable and rotor.",
    ],
  },
  ssd: {
    name: "NVMe M.2 SSD",
    shortName: "NVMe SSD",
    axis: "NVMe",
    tip: [
      "Plenty of free storage for datasets, weights and container images.",
      "Storage above 80%. Prune unused Docker layers and old logs.",
      "Storage critically full. Delete or archive files now to avoid write stalls.",
    ],
  },
  psu: {
    name: "Power input and INA3221 rails",
    shortName: "Power",
    axis: "Power",
    tip: [
      "Input and regulated rails are within the normal power envelope.",
      "High power draw. Check the 19 V adapter rating and USB device load.",
      "Power draw near the carrier limit. Unplug bus-powered devices or lower the power mode.",
    ],
  },
  usb: {
    name: "4× USB 3.2 Type-A ports",
    shortName: "USB ports",
    axis: "USB 4×",
    tip: [
      "All USB ports enumerate cleanly with no bus or over-current faults.",
      "A USB device is unauthorized or had a bus reset. Check the cable and its power draw.",
      "USB over-current or hub fault. Unplug high-draw devices.",
    ],
  },
  eth: {
    name: "Gigabit Ethernet (RJ45)",
    shortName: "Ethernet",
    axis: "Ethernet",
    tip: [
      "Ethernet is healthy with no RX/TX or link errors.",
      "Ethernet below gigabit speed or reporting packet errors. Check the cable.",
      "Ethernet controller missing or with severe link faults.",
    ],
  },
  dp: {
    name: "DisplayPort output",
    shortName: "DisplayPort",
    axis: "DP",
    tip: [
      "DisplayPort output and hot-plug detection are normal.",
      "A display cable is connected without valid EDID modes. Reseat the cable or adapter.",
      "DisplayPort link training or display driver fault in the kernel log.",
    ],
  },
  gpio: {
    name: "40-pin GPIO header (J12)",
    shortName: "40-pin GPIO",
    axis: "GPIO 40P",
    tip: [
      "All 40 header pins verified with no pinmux conflicts.",
      "One or more GPIO lines report an unusual state. Check 3.3 V logic levels.",
      "GPIO conflict or short on the 40-pin header.",
    ],
  },
  pcb: {
    name: "Carrier board",
    shortName: "Carrier PCB",
    axis: "PCB",
    tip: [
      "Carrier board is healthy: power rails, PCIe links, thermals, I2C and connectors check out.",
      "The board diagnosis found warnings, such as a degraded PCIe link or kernel hardware warnings.",
      "Critical board-level fault. Check power input, cabling and the kernel log before continuing.",
    ],
  },
};

export function statusLevel(status: Status | string | undefined): Level {
  if (status === "crit" || status === "critical" || status === "error") return 2;
  if (status === "warn" || status === "warning") return 1;
  return 0;
}

const band = (v: Maybe, warn: number, crit: number): Level =>
  !has(v) ? 0 : v >= crit ? 2 : v >= warn ? 1 : 0;

export function level(key: Subsystem, s: Stats, pcb: PcbReport | null = null): Level {
  switch (key) {
    case "soc":
      return Math.max(band(s.tmax, 70, 85), band(s.cpu, 85, 95)) as Level;
    case "ram":
      return band(s.mem, 80, 92);
    case "ssd":
      return band(s.disk, 80, 92);
    case "psu":
      return band(s.pwr, 20, 26);
    case "usb":
      return statusLevel(s.usb?.status);
    case "eth":
      return statusLevel(s.eth?.status);
    case "dp":
      return statusLevel(s.dp?.status);
    case "gpio":
      return statusLevel(s.gpio?.status);
    case "pcb":
      return pcb ? statusLevel(pcb.status) : 0;
    case "fan": {
      const stalled =
        (has(s.rpm) && s.rpm < 200 && has(s.pwm) && s.pwm > 25) ||
        (has(s.pwm) && s.pwm < 8 && has(s.tmax) && s.tmax > 65);
      return stalled ? 2 : has(s.pwm) && s.pwm >= 95 ? 1 : 0;
    }
  }
}

export interface HealthSummary {
  score: number;
  levels: Record<Subsystem, Level>;
  issues: Subsystem[];
}

/** 100, minus 6 per warning and 18 per critical subsystem. */
export function summarize(s: Stats, pcb: PcbReport | null = null): HealthSummary {
  const levels = {} as Record<Subsystem, Level>;
  let score = 100;
  const issues: Subsystem[] = [];
  for (const key of SUBSYSTEMS) {
    const l = level(key, s, pcb);
    levels[key] = l;
    score -= PENALTY[l];
    if (l > 0) issues.push(key);
  }
  return { score: Math.max(0, score), levels, issues };
}

export const scoreTone = (score: number) => (score >= 85 ? "ok" : score >= 60 ? "warn" : "bad");

/** One-line reading for a subsystem, as on the parts list. */
export function reading(key: Subsystem, s: Stats, pcb: PcbReport | null = null): string {
  switch (key) {
    case "soc":
      return `${deg(s.tmax)} · CPU ${pct(s.cpu)} · GPU ${pct(s.gpu)}`;
    case "ram":
      return `${pct(s.mem)} of ${(s.mem_total_mb / 1024).toFixed(1)} GB`;
    case "fan":
      return has(s.rpm)
        ? `${f0(s.rpm)} RPM (${pct(s.pwm)} PWM)`
        : has(s.pwm)
          ? `${pct(s.pwm)} PWM`
          : "n/a";
    case "ssd":
      return `${pct(s.disk)} used · ${has(s.disk_free_gb) ? `${s.disk_free_gb} GB` : "n/a"} free`;
    case "psu":
      return has(s.pwr) ? `${s.pwr.toFixed(1)} W (VDD_IN)` : "n/a";
    case "usb":
      return `${s.usb?.connected_count ?? 0} of 4 ports in use`;
    case "eth":
      return s.eth?.summary || "n/a";
    case "dp":
      return s.dp?.summary || "n/a";
    case "gpio":
      return s.gpio?.summary || "n/a";
    case "pcb":
      return pcb
        ? `${pcb.score}/100 · ${pcb.warn} warnings · ${pcb.crit} critical`
        : "Not checked yet";
  }
}
