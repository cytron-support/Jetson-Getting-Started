/**
 * What the 3D Home view needs about each subsystem on top of lib/health: icon (see components/PartIcon),
 * where it sits in the stack, a one-line spec, a short value for labels, and a 0..1 heat
 * figure for the Thermal view. Ported from the original single-page dashboard (META, heatNorm, shortVal).
 */
import type { PcbReport, Stats } from "../api/types";
import { clamp, deg, has, pct } from "./format";
import type { Subsystem } from "./health";

interface PartInfo {
  /** Text on the 3D label: the component as it is printed on the kit, short. */
  label: string;
  layer: string;
  spec: string;
}

export const PART_INFO: Record<Subsystem, PartInfo> = {
  soc: {
    label: "Orin SoC",
    layer: "Module",
    spec: "6-core Arm Cortex-A78AE · 1024-core Ampere GPU",
  },
  ram: {
    label: "LPDDR5 memory",
    layer: "Module",
    spec: "8 GB 128-bit LPDDR5 · 68 GB/s shared by CPU and GPU",
  },
  fan: {
    label: "Fan",
    layer: "Cooling",
    spec: "5 V 4-pin PWM axial fan",
  },
  ssd: {
    label: "NVMe SSD",
    layer: "Carrier · M.2 Key-M",
    spec: "PCIe Gen3 ×4 NVMe M.2 2280",
  },
  psu: {
    label: "DC power jack",
    layer: "Carrier · DC input",
    spec: "9–19 V DC barrel jack · INA3221 3-rail power monitor",
  },
  usb: {
    label: "USB-A ×4",
    layer: "Carrier · rear I/O",
    spec: "4× USB 3.2 Gen2 Type-A in two stacked cages",
  },
  eth: {
    label: "Gigabit Ethernet",
    layer: "Carrier · rear I/O",
    spec: "10/100/1000BASE-T RJ45",
  },
  dp: {
    label: "DisplayPort",
    layer: "Carrier · rear I/O",
    spec: "Full-size DisplayPort 1.2 · up to 4K60",
  },
  gpio: {
    label: "40-pin header",
    layer: "Carrier · expansion",
    spec: "2×20 2.54 mm header · I2C, SPI, UART, I2S, PWM",
  },
  pcb: {
    label: "Carrier board",
    layer: "Carrier board",
    spec: "Developer kit carrier · power monitor · PCIe M.2 · I2C · 40-pin header",
  },
};

/**
 * Components that are on the model but not monitored, so they get a plain label with no
 * value and no click. `side` says which view shows them: from above or from underneath.
 */
export interface StaticLabel {
  id: string;
  name: string;
  side: "top" | "under";
  /** Preferred offset of the label from its anchor, in pixels. */
  offset: [number, number];
}

export const STATIC_LABELS: readonly StaticLabel[] = [
  { id: "heatsink", name: "Heatsink", side: "top", offset: [-96, -36] },
  { id: "module", name: "Orin Nano module", side: "top", offset: [-100, 38] },
  { id: "csi", name: "Camera ports ×2", side: "top", offset: [-86, -26] },
  { id: "buttons", name: "Button header", side: "top", offset: [-70, -46] },
  { id: "usbc", name: "USB-C (recovery)", side: "top", offset: [70, 42] },
  { id: "wifi", name: "Wi-Fi card (M.2 Key E)", side: "under", offset: [96, -34] },
  { id: "slot", name: "Empty M.2 Key M slot", side: "under", offset: [-96, -30] },
];

/** 0 (cool or idle) to 1 (hot or busy), for the Thermal view's colour ramp. */
export function heat(key: Subsystem, s: Stats, pcb: PcbReport | null = null): number {
  const v = (() => {
    switch (key) {
      case "soc":
        return ((s.tmax ?? 30) - 30) / 65;
      case "ram":
        return s.mem / 100;
      case "fan":
        return (s.pwm ?? 0) / 100;
      case "ssd":
        return (s.disk ?? 0) / 100;
      case "psu":
        return (s.pwr ?? 0) / 28;
      case "usb":
        return (s.usb?.connected_count ?? 0) / 4;
      case "eth":
        return s.eth?.link_up ? 0.45 : 0.1;
      case "dp":
        return s.dp?.connected ? 0.5 : 0.1;
      case "gpio":
        return (s.gpio?.active_count ?? 0) / 28;
      case "pcb":
        return pcb ? (100 - pcb.score) / 100 + 0.15 : 0.15;
    }
  })();
  return clamp(Number.isFinite(v) ? v : 0, 0, 1);
}

/** Compact value for list rows and 3D labels. */
export function shortValue(key: Subsystem, s: Stats, pcb: PcbReport | null = null): string {
  switch (key) {
    case "soc":
      return deg(s.tmax);
    case "ram":
      return pct(s.mem);
    case "fan":
      return has(s.rpm) ? `${Math.round(s.rpm)} rpm` : pct(s.pwm);
    case "ssd":
      return pct(s.disk);
    case "psu":
      return has(s.pwr) ? `${s.pwr.toFixed(1)} W` : "n/a";
    case "usb":
      return `${s.usb?.connected_count ?? 0}/4`;
    case "eth":
      return s.eth?.link_up ? `${s.eth.speed ?? 1000}M` : "Down";
    case "dp":
      return s.dp?.connected ? s.dp.resolution || "On" : "None";
    case "gpio":
      return `${s.gpio?.active_count ?? 0}/28`;
    case "pcb":
      return pcb ? `${pcb.score}/100` : "Not run";
  }
}
