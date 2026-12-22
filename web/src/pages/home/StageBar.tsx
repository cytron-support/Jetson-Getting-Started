/** Bottom-left toolbar: camera, rotate, explode, Thermal tools, view options, focus. */
import { useEffect, useId, useRef, useState } from "react";
import { FocusIcon, SlidersIcon } from "../../components/icons";
import {
  ExplodeIcon,
  LabelsIcon,
  OverviewIcon,
  PortsEdgeIcon,
  RotateIcon,
  TopViewIcon,
  UnderViewIcon,
} from "../../components/ViewIcons";
import type { CameraPreset, ViewMode } from "../../three/BoardScene";

export interface ViewOptions {
  labels: boolean;
  /** null follows the view mode (on in Thermal). */
  airflow: boolean | null;
  values: boolean;
}

interface StageBarProps {
  mode: ViewMode;
  camera: CameraPreset | null;
  rotate: boolean;
  explode: number;
  options: ViewOptions;
  airflowOn: boolean;
  onCamera(p: CameraPreset): void;
  onRotate(on: boolean): void;
  onExplode(pct: number): void;
  onOptions(patch: Partial<ViewOptions>): void;
  onHottest(): void;
  onSnapshot(): void;
  onFocus(): void;
  ref: React.Ref<HTMLDivElement>;
}

type BarActions = Omit<StageBarProps, "ref">;

interface CameraButton {
  id: CameraPreset;
  label: string;
  /** What the angle shows: the tooltip. */
  hint: string;
  icon: (p: { size?: number }) => React.JSX.Element;
}

/** Named by what you see, not by compass point. The other edges are one drag away. */
const CAMERAS: CameraButton[] = [
  { id: "iso", label: "Overview", hint: "Three-quarter view of the whole kit", icon: OverviewIcon },
  { id: "top", label: "Top", hint: "Straight down on the heatsink and fan", icon: TopViewIcon },
  {
    id: "under",
    label: "Underside",
    hint: "From below: the SSD and the Wi-Fi card",
    icon: UnderViewIcon,
  },
  {
    id: "rear",
    label: "Ports",
    hint: "The ports edge: DC jack, DisplayPort, USB, Ethernet",
    icon: PortsEdgeIcon,
  },
];

function Toggle({
  on,
  label,
  onChange,
}: {
  on: boolean;
  label: string;
  onChange(on: boolean): void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      className="vp-switch"
      onClick={() => onChange(!on)}
    >
      <span aria-hidden="true" />
    </button>
  );
}

function ViewOptionsPopover(p: BarActions) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const o = p.options;
  return (
    <div className="sb-pop-wrap" ref={wrap}>
      <button
        type="button"
        className="sb-btn sb-icon"
        aria-expanded={open}
        aria-controls={id}
        aria-label="View options"
        title="View options"
        onClick={() => setOpen((v) => !v)}
      >
        <SlidersIcon />
      </button>
      {open ? (
        <div className="view-pop" id={id} role="group" aria-label="View options">
          <div className="vp-row">
            <span>Part labels</span>
            <Toggle
              label="Part labels"
              on={o.labels}
              onChange={(labels) => p.onOptions({ labels })}
            />
          </div>
          <div className="vp-row">
            <span>Airflow</span>
            <Toggle
              label="Airflow"
              on={p.airflowOn}
              onChange={(airflow) => p.onOptions({ airflow })}
            />
          </div>
          <div className="vp-actions">
            <button type="button" className="btn btn-secondary" onClick={p.onSnapshot}>
              Save image
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function StageBar({ ref, ...p }: StageBarProps) {
  return (
    <div className="ov stage-bar" role="toolbar" aria-label="3D view controls" ref={ref}>
      <div className="sb-group" role="group" aria-label="Camera">
        {CAMERAS.map((c) => (
          <button
            key={c.id}
            type="button"
            className={`sb-btn sb-cam sb-cam-${c.id}`}
            aria-pressed={p.camera === c.id}
            aria-label={c.label}
            title={c.hint}
            onClick={() => p.onCamera(c.id)}
          >
            <c.icon size={17} />
            <span className="sb-label">{c.label}</span>
          </button>
        ))}
      </div>
      <span className="sb-sep" aria-hidden="true" />
      <button
        type="button"
        className="sb-btn sb-cam"
        aria-pressed={p.rotate}
        aria-label="Auto-rotate"
        onClick={() => p.onRotate(!p.rotate)}
        title="Turn the kit slowly"
      >
        <RotateIcon size={17} />
        <span className="sb-label">Rotate</span>
      </button>
      <label className="sb-slider" title="Pull the hardware stack apart">
        <ExplodeIcon size={17} />
        <span className="sb-slider-label">Exploded</span>
        <input
          type="range"
          min={0}
          max={100}
          value={p.explode}
          aria-label="Exploded view"
          aria-valuetext={`${p.explode}%`}
          onChange={(e) => p.onExplode(Number(e.target.value))}
        />
        <span className="mono sb-slider-val">{p.explode}%</span>
      </label>
      {p.mode === "thermal" ? (
        <>
          <span className="sb-sep" aria-hidden="true" />
          <button
            type="button"
            className="sb-btn"
            onClick={p.onHottest}
            title="Fly to the hottest subsystem"
          >
            Hottest
          </button>
          <button
            type="button"
            className="sb-btn"
            aria-pressed={p.options.values}
            onClick={() => p.onOptions({ values: !p.options.values })}
            title="Show live values on the labels"
          >
            Values
          </button>
        </>
      ) : null}
      <span className="sb-sep" aria-hidden="true" />
      <button
        type="button"
        className="sb-btn sb-cam"
        aria-pressed={p.options.labels}
        aria-label="Part labels"
        onClick={() => p.onOptions({ labels: !p.options.labels })}
        title={p.options.labels ? "Hide part labels" : "Show part labels"}
      >
        <LabelsIcon size={17} />
        <span className="sb-label">Labels</span>
      </button>
      <ViewOptionsPopover {...p} />
      <button
        type="button"
        className="sb-btn sb-icon"
        onClick={p.onFocus}
        aria-label="Focus mode (F)"
        title="Focus mode: hide panels (F)"
      >
        <FocusIcon />
      </button>
    </div>
  );
}
