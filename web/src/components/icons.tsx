/**
 * Line icons on a 24px grid. One system: round caps and joins, currentColor, and a stroke that
 * thickens a little at small sizes so a 14px icon is as bold as a 24px one. Size with `size`
 * (default 20); CSS may still override width and height, as the nav rail does.
 *
 * Provider icons are generic (cloud, chip), not company logos.
 */
import type { SVGProps } from "react";

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, "ref"> {
  /** Width and height in px. */
  size?: number;
}

const strokeFor = (size: number) => (size <= 16 ? 1.9 : size >= 24 ? 1.5 : 1.7);

export const Line = ({ children, size = 20, strokeWidth, ...props }: IconProps) => (
  <svg
    viewBox="0 0 24 24"
    width={size}
    height={size}
    fill="none"
    stroke="currentColor"
    strokeWidth={strokeWidth ?? strokeFor(size)}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    focusable="false"
    {...props}
  >
    {children}
  </svg>
);

/* Navigation */

export const HomeIcon = (p: IconProps) => (
  <Line {...p}>
    <path d="M3 11l9-7 9 7" />
    <path d="M5 10v10h5v-6h4v6h5V10" />
  </Line>
);

export const SystemIcon = (p: IconProps) => (
  <Line {...p}>
    <rect x="3" y="4" width="18" height="12" rx="2" />
    <path d="M9 20h6M12 16v4M7 12l3-3 2 2 4-4" />
  </Line>
);

export const DiagnoseIcon = (p: IconProps) => (
  <Line {...p}>
    <path d="M3 12h4l2.5-6 4 12 2.5-6h5" />
  </Line>
);

export const SettingsIcon = (p: IconProps) => (
  <Line {...p}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </Line>
);

export const SunIcon = (p: IconProps) => (
  <Line {...p}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
  </Line>
);

export const MoonIcon = (p: IconProps) => (
  <Line {...p}>
    <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />
  </Line>
);

export const BookIcon = (p: IconProps) => (
  <Line {...p}>
    <path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5z" />
    <path d="M5 19.5A1.5 1.5 0 0 0 6.5 21H19v-3M9 7h6M9 10.5h4" />
  </Line>
);

/* Assistant */

export const ChatIcon = (p: IconProps) => (
  <Line {...p}>
    <path d="M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-7l-4.5 4v-4H6a2 2 0 0 1-2-2z" />
    <path d="M8 9h8M8 12h5" />
  </Line>
);

export const RobotIcon = (p: IconProps) => (
  <Line {...p}>
    <rect x="4" y="8" width="16" height="11" rx="3" />
    <path d="M12 8V4.5M2.5 12.5v3M21.5 12.5v3" />
    <circle cx="12" cy="3.6" r="1" />
    <circle cx="9" cy="13" r="1.1" />
    <circle cx="15" cy="13" r="1.1" />
    <path d="M9.5 16.5h5" />
  </Line>
);

export const SparkleIcon = (p: IconProps) => (
  <Line {...p}>
    <path d="M11 3.5l1.9 5.6 5.6 1.9-5.6 1.9L11 18.5l-1.9-5.6L3.5 11l5.6-1.9z" />
    <path d="M19 16v4M17 18h4" />
  </Line>
);

export const ArrowUpIcon = (p: IconProps) => (
  <Line size={18} strokeWidth={2.1} {...p}>
    <path d="M12 19V5M6 11l6-6 6 6" />
  </Line>
);

export const StopIcon = (p: IconProps) => (
  <Line size={16} {...p}>
    <rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor" />
  </Line>
);

export const RefreshIcon = (p: IconProps) => (
  <Line {...p}>
    <path d="M20 11a8 8 0 0 0-14.5-4M4 4v4h4M4 13a8 8 0 0 0 14.5 4M20 20v-4h-4" />
  </Line>
);

export const CopyIcon = (p: IconProps) => (
  <Line {...p}>
    <rect x="9" y="9" width="11" height="11" rx="2" />
    <path d="M5 15V6a2 2 0 0 1 2-2h9" />
  </Line>
);

/* Actions and arrows */

export const CloseIcon = (p: IconProps) => (
  <Line size={18} {...p}>
    <path d="M6 6l12 12M18 6L6 18" />
  </Line>
);

export const PlusIcon = (p: IconProps) => (
  <Line {...p}>
    <path d="M12 5v14M5 12h14" />
  </Line>
);

export const CheckIcon = (p: IconProps) => (
  <Line {...p}>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </Line>
);

export const ChevronDownIcon = (p: IconProps) => (
  <Line size={14} {...p}>
    <path d="M6 9l6 6 6-6" />
  </Line>
);

export const ChevronRightIcon = (p: IconProps) => (
  <Line size={16} {...p}>
    <path d="M9 6l6 6-6 6" />
  </Line>
);

export const ExternalIcon = (p: IconProps) => (
  <Line size={16} {...p}>
    <path d="M14 4h6v6M20 4l-8 8M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" />
  </Line>
);

/* Status */

export const WarningIcon = (p: IconProps) => (
  <Line {...p}>
    <path d="M12 4l9 16H3z" />
    <path d="M12 10v4M12 17.2v.01" />
  </Line>
);

export const InfoIcon = (p: IconProps) => (
  <Line {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5M12 7.8v.01" />
  </Line>
);

/* Providers and accounts */

export const CloudIcon = (p: IconProps) => (
  <Line {...p}>
    <path d="M7 18a4 4 0 0 1-.6-7.96A6 6 0 0 1 18 9.5 4.25 4.25 0 0 1 17.5 18z" />
  </Line>
);

export const ChipIcon = (p: IconProps) => (
  <Line {...p}>
    <rect x="7" y="7" width="10" height="10" rx="2" />
    <path d="M10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4" />
  </Line>
);

export const BoltIcon = (p: IconProps) => (
  <Line {...p}>
    <path d="M13 3 5 13.5h6L10 21l8-10.5h-6L13 3Z" />
  </Line>
);

export const ThermometerIcon = (p: IconProps) => (
  <Line {...p}>
    <path d="M10 14.5V5a2 2 0 1 1 4 0v9.5a4 4 0 1 1-4 0Z" />
    <path d="M12 9v7" />
  </Line>
);

export const NetworkIcon = (p: IconProps) => (
  <Line {...p}>
    <rect x="9" y="3" width="6" height="5" rx="1" />
    <rect x="3" y="16" width="6" height="5" rx="1" />
    <rect x="15" y="16" width="6" height="5" rx="1" />
    <path d="M12 8v4M6 16v-4h12v4" />
  </Line>
);

export const DriveIcon = (p: IconProps) => (
  <Line {...p}>
    <rect x="3" y="7" width="18" height="10" rx="2" />
    <path d="M7 12h3M17 12h.01" />
  </Line>
);

export const KeyIcon = (p: IconProps) => (
  <Line {...p}>
    <circle cx="8" cy="15" r="4" />
    <path d="M10.8 12.2L20 3M16 7l3 3" />
  </Line>
);

/* 3D view controls */

export const SlidersIcon = (p: IconProps) => (
  <Line size={16} {...p}>
    <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
    <circle cx="16" cy="7" r="2" />
    <circle cx="10" cy="17" r="2" />
  </Line>
);

export const FocusIcon = (p: IconProps) => (
  <Line size={16} {...p}>
    <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
  </Line>
);

/** Cytron Technologies mark (brand colours, not themed). */
export const CytronMark = (p: IconProps) => (
  <svg viewBox="0 0 256 256" aria-hidden="true" focusable="false" {...p}>
    <circle cx="128" cy="128" r="128" fill="#0FA6DD" />
    <path
      fill="#FFFFFF"
      d="M92 48A9 9 0 0 1 101 39H187A9 9 0 0 1 196 48V66A9 9 0 0 1 187 75H102A10 10 0 0 0 92 85V171A10 10 0 0 0 102 181H187A9 9 0 0 1 196 190V208A9 9 0 0 1 187 217H101A9 9 0 0 1 92 208V191A10 10 0 0 0 82 181H65A9 9 0 0 1 56 172V84A9 9 0 0 1 65 75H82A10 10 0 0 0 92 65Z"
    />
  </svg>
);
