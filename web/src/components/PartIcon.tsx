/**
 * One line icon for each part of the kit, on the same 24px grid and stroke as components/icons.
 * They replace the old colour swatches: a part is recognised by its shape, not by a colour that
 * has to be remembered, and colour stays free to mean health.
 */
import type { IconProps } from "./icons";
import { Line } from "./icons";

const dot = (cx: number, cy: number, r = 0.9) => (
  <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r} fill="currentColor" stroke="none" />
);

const ICONS: Record<string, (p: IconProps) => React.JSX.Element> = {
  // the Orin SoC: a package with its pins
  soc: (p) => (
    <Line {...p}>
      <rect x="6" y="6" width="12" height="12" rx="2" />
      <rect x="9.5" y="9.5" width="5" height="5" rx="0.8" />
      <path d="M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3" />
    </Line>
  ),
  // LPDDR5: a memory module with its packages and edge contacts
  ram: (p) => (
    <Line {...p}>
      <rect x="2.5" y="6.5" width="19" height="10" rx="1.5" />
      <rect x="5" y="9.5" width="3.2" height="4" rx="0.6" />
      <rect x="10.4" y="9.5" width="3.2" height="4" rx="0.6" />
      <rect x="15.8" y="9.5" width="3.2" height="4" rx="0.6" />
      <path d="M6 16.5v2.5M10 16.5v2.5M14 16.5v2.5M18 16.5v2.5" />
    </Line>
  ),
  fan: (p) => (
    <Line {...p}>
      <circle cx="12" cy="12" r="9.5" />
      <circle cx="12" cy="12" r="1.6" />
      <path d="M12 10.4C10.6 7.6 10.9 5.2 12.6 3.6c2.3 1.2 3 3.6 1.3 7" />
      <path d="M13.4 12.8c3 .1 5 1.4 5.7 3.7-2.1 1.7-4.6 1.4-6.9-1.3" />
      <path d="M10.6 12.8C9 15.4 6.8 16.5 4.5 15.7c-.2-2.6 1.5-4.5 5.5-4.6" />
    </Line>
  ),
  // M.2 stick with its notched connector edge
  ssd: (p) => (
    <Line {...p}>
      <rect x="2.5" y="7.5" width="19" height="9" rx="1.5" />
      <path d="M2.5 11v2" />
      <rect x="8" y="10" width="4" height="4" rx="0.7" />
      <rect x="14" y="10" width="4" height="4" rx="0.7" />
    </Line>
  ),
  // DC barrel plug
  psu: (p) => (
    <Line {...p}>
      <path d="M9 3v5M15 3v5" />
      <path d="M6 8h12v3.5a6 6 0 0 1-12 0z" />
      <path d="M12 17.5V21" />
    </Line>
  ),
  usb: (p) => (
    <Line {...p}>
      <path d="M12 5v12.5" />
      <circle cx="12" cy="19.5" r="1.8" />
      <path d="M12 13.5 7.5 11V8.6" />
      <rect x="6" y="6" width="3" height="2.6" />
      <path d="M12 10.5l4-2V7.4" />
      <circle cx="16" cy="6.4" r="1.2" />
      <path d="m10.4 5 1.6-2.4L13.6 5z" />
    </Line>
  ),
  // RJ45 socket
  eth: (p) => (
    <Line {...p}>
      <path d="M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-4v-2.5H8V19H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z" />
      <path d="M8 9v3M11 9v3M14 9v3M17 9v3" />
    </Line>
  ),
  // DisplayPort: the D-shaped plug
  dp: (p) => (
    <Line {...p}>
      <path d="M3 8.5h18v6.5l-2.6 2.5H3z" />
      <path d="M7 12.5h10" />
    </Line>
  ),
  // 2 × 20 header
  gpio: (p) => (
    <Line {...p}>
      <rect x="2.5" y="8" width="19" height="8" rx="1.5" />
      {[6, 9.7, 13.4, 17.1].flatMap((x) => [dot(x, 10.6), dot(x, 13.4)])}
    </Line>
  ),
  // the carrier board: outline, traces and a via
  pcb: (p) => (
    <Line {...p}>
      <rect x="3" y="3" width="18" height="18" rx="2.5" />
      <path d="M7 9h4l2 3h4" />
      <path d="M7 16h6" />
      <circle cx="17" cy="16" r="1.2" />
      <circle cx="7" cy="9" r="0.6" />
    </Line>
  ),

  /* components that are on the model but not monitored */
  heatsink: (p) => (
    <Line {...p}>
      <path d="M3 20h18" />
      <path d="M5 20V10M9 20V5M13 20V5M17 20V10M21 20v-6" />
    </Line>
  ),
  // the Orin Nano module: a card with its connector edge
  module: (p) => (
    <Line {...p}>
      <rect x="3" y="5" width="18" height="12" rx="1.5" />
      <rect x="9" y="8.5" width="6" height="5" rx="0.8" />
      <path d="M6 17v3M9 17v3M12 17v3M15 17v3M18 17v3" />
    </Line>
  ),
  csi: (p) => (
    <Line {...p}>
      <path d="M3 8.5A1.5 1.5 0 0 1 4.5 7H8l1.5-2h5L16 7h3.5A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z" />
      <circle cx="12" cy="13" r="3.4" />
    </Line>
  ),
  buttons: (p) => (
    <Line {...p}>
      <rect x="2.5" y="8" width="19" height="8" rx="2" />
      <circle cx="7.5" cy="12" r="1.8" />
      <circle cx="12" cy="12" r="1.8" />
      <circle cx="16.5" cy="12" r="1.8" />
    </Line>
  ),
  usbc: (p) => (
    <Line {...p}>
      <rect x="3" y="8.5" width="18" height="7" rx="3.5" />
      <path d="M8 12h8" />
    </Line>
  ),
  wifi: (p) => (
    <Line {...p}>
      <path d="M2.5 9.2a14 14 0 0 1 19 0M5.6 12.6a9.6 9.6 0 0 1 12.8 0M8.8 16a5 5 0 0 1 6.4 0" />
      {dot(12, 19.2, 1.1)}
    </Line>
  ),
  // an empty M.2 slot: the stick, dashed
  slot: (p) => (
    <Line {...p}>
      <rect x="2.5" y="7.5" width="19" height="9" rx="1.5" strokeDasharray="3 2.6" />
      <path d="M2.5 11v2" />
    </Line>
  ),
};

/** The icon for a part or a static label id (see lib/parts). */
export function PartIcon({ id, ...p }: IconProps & { id: string }) {
  const Icon = ICONS[id] ?? ICONS.pcb!;
  return <Icon {...p} />;
}
