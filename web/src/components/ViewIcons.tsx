/** Icons for the 3D view's camera angles and tools, on the same 24px grid as components/icons. */
import type { IconProps } from "./icons";
import { Line } from "./icons";

export const OverviewIcon = (p: IconProps) => (
  <Line {...p}>
    <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" />
    <path d="M4 7.5l8 4.5 8-4.5M12 12v9" />
  </Line>
);

export const TopViewIcon = (p: IconProps) => (
  <Line {...p}>
    <rect x="3" y="5.5" width="18" height="13" rx="1.5" />
    <rect x="8.5" y="9" width="7" height="6" rx="1" />
  </Line>
);

export const UnderViewIcon = (p: IconProps) => (
  <Line {...p}>
    <rect x="3" y="5.5" width="18" height="13" rx="1.5" strokeDasharray="3 2.4" />
    <rect x="6" y="9" width="12" height="3" rx="0.8" />
    <rect x="6" y="14" width="6" height="2" rx="0.6" />
  </Line>
);

/** The I/O edge: the sockets seen end-on. */
export const PortsEdgeIcon = (p: IconProps) => (
  <Line {...p}>
    <path d="M3 19h18" />
    <rect x="4.5" y="9" width="6" height="10" rx="0.8" />
    <rect x="12.5" y="12" width="7" height="7" rx="0.8" />
    <path d="M6.5 13h2M14.5 15h3" />
  </Line>
);

export const RotateIcon = (p: IconProps) => (
  <Line {...p}>
    <path d="M20 12a8 8 0 1 1-2.6-5.9" />
    <path d="M20 4v4.5h-4.5" />
  </Line>
);

/** A tag: part labels on or off. */
export const LabelsIcon = (p: IconProps) => (
  <Line {...p}>
    <path d="M3.5 12.5V4.5a1 1 0 0 1 1-1h8l8 8a1 1 0 0 1 0 1.4l-7.6 7.6a1 1 0 0 1-1.4 0z" />
    <circle cx="8.5" cy="8.5" r="1.3" />
  </Line>
);

/** Layers pulled apart. */
export const ExplodeIcon = (p: IconProps) => (
  <Line {...p}>
    <path d="M12 3l8 3.5-8 3.5-8-3.5z" />
    <path d="M4 11.5l8 3.5 8-3.5" />
    <path d="M4 16.5l8 3.5 8-3.5" />
  </Line>
);
