/** Right edge: the ten parts. The selected one opens in place with its live detail. */
import type { PcbReport, Stats } from "../../api/types";
import type { HealthSummary, Subsystem } from "../../lib/health";
import { LEVEL_LABEL, LEVEL_TONE, META, reading, SUBSYSTEMS } from "../../lib/health";
import { PART_INFO, shortValue } from "../../lib/parts";
import { useAssistant } from "../../assistant/store";
import { ChevronRightIcon } from "../../components/icons";
import { PartIcon } from "../../components/PartIcon";
import { Inspector } from "./Inspector";

interface PartsPanelProps {
  stats: Stats | null;
  health: HealthSummary | null;
  pcb: PcbReport | null;
  selected: Subsystem | null;
  /** Part under the pointer in the 3D view. */
  hovered: Subsystem | null;
  collapsed: boolean;
  diagnosing: boolean;
  onToggle(): void;
  onSelect(key: Subsystem | null): void;
  onHighlight(key: Subsystem | null): void;
  onRunDiagnosis(): void;
  ref: React.Ref<HTMLElement>;
}

export function PartsPanel({ ref, ...p }: PartsPanelProps) {
  const assistant = useAssistant();
  const alerts = p.health?.issues.length ?? 0;
  return (
    <aside
      className={`ov parts-panel${p.collapsed ? " is-min" : ""}`}
      aria-label="Hardware parts"
      ref={ref}
    >
      <div className="pp-head">
        <h2>Parts</h2>
        {!p.collapsed && p.health ? (
          <span
            className={`pill tone-${alerts ? (p.health.issues.some((k) => p.health?.levels[k] === 2) ? "bad" : "warn") : "ok"}`}
          >
            {alerts ? `${alerts} ${alerts > 1 ? "alerts" : "alert"}` : "All healthy"}
          </span>
        ) : null}
        <button
          type="button"
          className="icon-btn pp-toggle"
          onClick={p.onToggle}
          aria-expanded={!p.collapsed}
          aria-controls="parts-list"
          aria-label={p.collapsed ? "Show the parts panel" : "Hide the parts panel"}
          title={p.collapsed ? "Show parts" : "Hide parts"}
        >
          <ChevronRightIcon />
        </button>
      </div>

      {!p.collapsed ? (
        <ul className="pp-list" id="parts-list">
          {SUBSYSTEMS.map((key) => {
            const l = p.health?.levels[key] ?? 0;
            const open = p.selected === key;
            const value = p.stats ? shortValue(key, p.stats, p.pcb) : "";
            const noData = value === "n/a" || value === "";
            return (
              <li key={key} className={open ? "is-open" : undefined}>
                <button
                  type="button"
                  className={`pp-row tone-${LEVEL_TONE[l]}${noData ? " is-nodata" : ""}${p.hovered === key ? " is-hover" : ""}`}
                  aria-expanded={open}
                  onClick={() => p.onSelect(open ? null : key)}
                  onPointerEnter={() => p.onHighlight(key)}
                  onPointerLeave={() => p.onHighlight(null)}
                  onFocus={() => p.onHighlight(key)}
                  onBlur={() => p.onHighlight(null)}
                >
                  <span className="pp-icon" aria-hidden="true">
                    <PartIcon id={key} size={18} />
                  </span>
                  <span className="pp-text">
                    <span className="pp-name">{META[key].shortName}</span>
                    <span className="pp-where">{PART_INFO[key].layer}</span>
                  </span>
                  <span className="pp-value mono">{value}</span>
                  <span className="pp-dot" aria-hidden="true" />
                  <span className="visually-hidden">{noData ? "No data" : LEVEL_LABEL[l]}</span>
                </button>
                {open && p.stats ? (
                  <div className="pp-detail">
                    <div className="pp-detail-head">
                      <span className="card-meta">{PART_INFO[key].layer}</span>
                      <span className={`pill tone-${LEVEL_TONE[l]}`}>{LEVEL_LABEL[l]}</span>
                    </div>
                    <p className="pp-reading mono">{reading(key, p.stats, p.pcb)}</p>
                    <p className="note">{PART_INFO[key].spec}</p>
                    {l > 0 ? (
                      <p className={`pp-tip tone-${LEVEL_TONE[l]}`}>{META[key].tip[l]}</p>
                    ) : null}
                    <Inspector
                      part={key}
                      stats={p.stats}
                      pcb={p.pcb}
                      diagnosing={p.diagnosing}
                      onRunDiagnosis={p.onRunDiagnosis}
                    />
                    <button
                      type="button"
                      className="btn-text pp-ask"
                      onClick={() =>
                        assistant.ask({
                          kind: "part",
                          label: META[key].shortName,
                          detail: `${LEVEL_LABEL[l]} · ${p.stats ? reading(key, p.stats, p.pcb) : "n/a"}`,
                        })
                      }
                    >
                      Ask about this
                    </button>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </aside>
  );
}
