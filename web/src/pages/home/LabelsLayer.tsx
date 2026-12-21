/**
 * Part labels over the 3D view. React renders the buttons once per telemetry update; their
 * positions are written straight to the DOM every frame through `controller.update`, so
 * the render loop never goes through React state.
 */
import { useImperativeHandle, useRef } from "react";
import { SUBSYSTEMS, type Subsystem } from "../../lib/health";
import { PartIcon } from "../../components/PartIcon";
import { PART_INFO, STATIC_LABELS } from "../../lib/parts";
import type { Anchor } from "../../three/BoardScene";
import { layoutLabels, type Rect } from "../../three/layout";

/** Preferred offset of each label from its part, in pixels (from the current dashboard). */
const OFFSETS: Record<Subsystem, [number, number]> = {
  soc: [-84, -34],
  ram: [82, -26],
  fan: [84, -40],
  ssd: [84, 18],
  psu: [-88, 12],
  usb: [0, -48],
  eth: [-78, -36],
  dp: [78, -34],
  gpio: [-58, 30],
  pcb: [-84, 26],
};

/** Every label: the monitored parts first, then the plain ones. */
const IDS: string[] = [...SUBSYSTEMS, ...STATIC_LABELS.map((l) => l.id)];
const STATIC_BY_ID = new Map(STATIC_LABELS.map((l) => [l.id, l]));
const isPart = (id: string): id is Subsystem => (SUBSYSTEMS as readonly string[]).includes(id);
const offsetOf = (id: string): [number, number] =>
  isPart(id) ? OFFSETS[id] : (STATIC_BY_ID.get(id)?.offset ?? [60, -30]);
const nameOf = (id: string) =>
  isPart(id) ? PART_INFO[id].label : (STATIC_BY_ID.get(id)?.name ?? id);

export interface LabelsController {
  update(anchors: Anchor[], width: number, height: number): void;
}

interface LabelsLayerProps {
  visible: boolean;
  selected: Subsystem | null;
  /** Text after the name, e.g. a live value. */
  suffix: Partial<Record<Subsystem, string>>;
  /** Panels the labels must not sit under, relative to the stage. */
  getObstacles(): Rect[];
  ref: React.Ref<LabelsController>;
  onSelect(key: Subsystem): void;
}

export function LabelsLayer({
  visible,
  selected,
  suffix,
  getObstacles,
  ref,
  onSelect,
}: LabelsLayerProps) {
  const buttons = useRef<Record<string, HTMLButtonElement | null>>({});
  const lines = useRef<Record<string, SVGLineElement | null>>({});
  const dots = useRef<Record<string, SVGCircleElement | null>>({});
  const sizes = useRef<Record<string, { w: number; h: number; text: string }>>({});

  useImperativeHandle(
    ref,
    () => ({
      update(anchors, width, height) {
        const input = anchors.map((a) => {
          const btn = buttons.current[a.key];
          const text = btn?.textContent ?? "";
          let size = sizes.current[a.key];
          if (btn && (!size || size.text !== text || !size.w)) {
            size = { w: btn.offsetWidth || 90, h: btn.offsetHeight || 24, text };
            sizes.current[a.key] = size;
          }
          const [ox, oy] = offsetOf(a.key);
          return {
            key: a.key,
            ax: a.x,
            ay: a.y,
            ox,
            oy,
            w: size?.w ?? 90,
            h: size?.h ?? 24,
            optional: !isPart(a.key),
          };
        });
        const placed = layoutLabels(
          input,
          { x: 8, y: 8, w: width - 16, h: height - 16 },
          getObstacles(),
        );
        const shown = new Set<string>();
        for (const p of placed) {
          const k = p.key;
          shown.add(k);
          const btn = buttons.current[k];
          const line = lines.current[k];
          const dot = dots.current[k];
          if (btn) {
            btn.style.transform = `translate(${Math.round(p.lx)}px, ${Math.round(p.ly)}px) translate(-50%, -50%)`;
            btn.style.visibility = "visible";
          }
          if (line) {
            line.setAttribute("x1", String(p.ax));
            line.setAttribute("y1", String(p.ay));
            line.setAttribute("x2", String(p.lx));
            line.setAttribute("y2", String(p.ly));
            line.style.visibility = "visible";
          }
          if (dot) {
            dot.setAttribute("cx", String(p.ax));
            dot.setAttribute("cy", String(p.ay));
            dot.style.visibility = "visible";
          }
        }
        for (const k of IDS) {
          if (shown.has(k)) continue;
          for (const el of [buttons.current[k], lines.current[k], dots.current[k]]) {
            if (el) el.style.visibility = "hidden";
          }
        }
      },
    }),
    [getObstacles],
  );

  return (
    <div className="labels-layer" hidden={!visible}>
      <svg className="labels-lines" aria-hidden="true">
        {IDS.map((k) => (
          <g key={k}>
            <line
              ref={(el) => {
                lines.current[k] = el;
              }}
              style={{ visibility: "hidden" }}
            />
            <circle
              ref={(el) => {
                dots.current[k] = el;
              }}
              r={3.2}
              style={{ visibility: "hidden" }}
            />
          </g>
        ))}
      </svg>
      {IDS.map((k) =>
        isPart(k) ? (
          <button
            key={k}
            type="button"
            className={`part-label${selected === k ? " is-active" : ""}`}
            ref={(el) => {
              buttons.current[k] = el;
            }}
            style={{ visibility: "hidden" }}
            onClick={() => onSelect(k)}
            tabIndex={-1}
            aria-hidden="true"
          >
            <PartIcon id={k} size={15} />
            <span>
              {nameOf(k)}
              {suffix[k] ? ` · ${suffix[k]}` : ""}
            </span>
          </button>
        ) : (
          <button
            key={k}
            type="button"
            className="part-label is-static"
            ref={(el) => {
              buttons.current[k] = el;
            }}
            style={{ visibility: "hidden" }}
            tabIndex={-1}
            aria-hidden="true"
          >
            <PartIcon id={k} size={14} />
            {nameOf(k)}
          </button>
        ),
      )}
    </div>
  );
}
