/**
 * Home: the board fills the stage and the panels sit in fixed edge zones (statistics
 * top-left, parts on the right, toolbar bottom-left). The camera is framed to the clear
 * area between them, labels stay out from under them, and Focus mode (F) hides them all.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { PANEL_ID } from "../../assistant/AssistantPanel";
import { useAssistant } from "../../assistant/store";
import { useDiagnosis, useHealth } from "../../app/diagnosis";
import { useOpenRequest } from "../../app/openRequest";
import { readQuality, useSettings } from "../../app/settings";
import { useTelemetry } from "../../app/telemetry";
import { useToast } from "../../app/toast";
import { clamp, deg, has } from "../../lib/format";
import { META, SUBSYSTEMS, type Subsystem } from "../../lib/health";
import { heat, shortValue } from "../../lib/parts";
import { tempNum } from "../../lib/temp";
import type { BoardScene, CameraPreset, ViewMode } from "../../three/BoardScene";
import { freeArea, GAP, type Rect } from "../../three/layout";
import { LabelsLayer, type LabelsController } from "./LabelsLayer";
import { PartsPanel } from "./PartsPanel";
import { StageBar, type ViewOptions } from "./StageBar";
import { StatStrip } from "./StatStrip";
import "./home.css";

const reducedMotion = () =>
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement &&
  (t.isContentEditable || ["INPUT", "SELECT", "TEXTAREA"].includes(t.tagName));

function ThermalLegend({
  tmax,
  ref,
}: {
  tmax: number | null | undefined;
  ref: React.Ref<HTMLDivElement>;
}) {
  const pos = has(tmax) ? clamp(((tmax - 30) / 65) * 100, 0, 100) : null;
  return (
    <div className="ov thermal-legend" aria-label="Temperature scale" ref={ref}>
      <div className="tl-head">
        <span>Thermal scale</span>
        <b className="mono">{deg(tmax)}</b>
      </div>
      <div className="tl-bar">{pos !== null ? <i style={{ left: `${pos}%` }} /> : null}</div>
      <div className="tl-ticks mono" aria-hidden="true">
        {[30, 50, 70, 95].map((c) => (
          <span key={c}>{Math.round(tempNum(c))}°</span>
        ))}
      </div>
    </div>
  );
}

/** The board draws its silkscreen text into canvases once, so the faces must be loaded first. */
function boardFontsReady(): Promise<unknown> {
  if (typeof document === "undefined" || !document.fonts) return Promise.resolve();
  return Promise.all([
    document.fonts.load("500 20px 'IBM Plex Mono'"),
    document.fonts.load("600 20px 'IBM Plex Mono'"),
    document.fonts.load("600 20px 'Inter'"),
  ]).catch(() => undefined);
}

export function HomePage() {
  const { stats, history } = useTelemetry();
  const health = useHealth();
  const diagnosis = useDiagnosis();
  const pcb = diagnosis.report?.pcb ?? null;
  const { theme } = useSettings();
  const toast = useToast();
  const assistant = useAssistant();

  const [mode, setMode] = useState<ViewMode>("showcase");
  const [selected, setSelected] = useState<Subsystem | null>(null);
  const [hovered, setHovered] = useState<Subsystem | null>(null);
  const [camera, setCamera] = useState<CameraPreset | null>("iso");
  const [rotate, setRotate] = useState(false);
  const [explode, setExplode] = useState(0);
  const [focus, setFocus] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [webgl, setWebgl] = useState<"loading" | "ok" | "off">("loading");
  const [options, setOptions] = useState<ViewOptions>({
    labels: true,
    airflow: null,
    values: false,
  });

  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const legendRef = useRef<HTMLDivElement>(null);
  const exitRef = useRef<HTMLButtonElement>(null);
  const engine = useRef<BoardScene | null>(null);
  const labels = useRef<LabelsController | null>(null);
  const obstacles = useRef<Rect[]>([]);

  useEffect(() => {
    document.title = "Home";
  }, []);

  /* ---------------------------------------------------------- the engine -- */

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    let scene: BoardScene | null = null;
    // three.js loads on first visit, so the other pages stay light
    void Promise.all([import("../../three/BoardScene"), boardFontsReady()]).then(
      ([{ BoardScene, webglAvailable }]) => {
        if (cancelled) return;
        if (!webglAvailable()) {
          setWebgl("off");
          return;
        }
        try {
          scene = new BoardScene({
            canvas,
            dark: document.documentElement.dataset.theme !== "light",
            reducedMotion: reducedMotion(),
            quality: readQuality(),
            onPick: (key) => {
              setSelected(key);
              setCollapsed(false);
            },
            onHover: setHovered,
            onFrame: (anchors, w, h) => labels.current?.update(anchors, w, h),
          });
          engine.current = scene;
          setWebgl("ok");
        } catch {
          setWebgl("off");
        }
      },
    );
    return () => {
      cancelled = true;
      scene?.dispose();
      engine.current = null;
    };
  }, []);

  const ready = webgl === "ok";

  useEffect(() => {
    engine.current?.setTheme(theme === "dark");
  }, [theme, ready]);
  useEffect(() => {
    engine.current?.setMode(mode);
  }, [mode, ready]);
  useEffect(() => {
    engine.current?.setExplode(explode / 100);
  }, [explode, ready]);
  useEffect(() => {
    engine.current?.setAutoRotate(rotate);
  }, [rotate, ready]);
  useEffect(() => {
    engine.current?.setSelected(selected);
  }, [selected, ready]);
  useEffect(() => {
    const e = engine.current;
    if (!e) return;
    e.setAirflow(options.airflow);
  }, [options.airflow, ready]);
  useEffect(() => {
    engine.current?.setPcbStatus(pcb ? pcb.status : null);
  }, [pcb, ready]);
  useEffect(() => {
    if (!stats || !health) {
      engine.current?.setTelemetry(null);
      return;
    }
    const heatMap = Object.fromEntries(SUBSYSTEMS.map((k) => [k, heat(k, stats, pcb)])) as Record<
      Subsystem,
      number
    >;
    engine.current?.setTelemetry({
      stats,
      levels: health.levels,
      heat: heatMap,
      score: health.score,
    });
  }, [stats, health, pcb, ready]);

  const getObstacles = useCallback(() => obstacles.current, []);

  /** Select a part; one that is out of sight (under the board or heatsink) pulls the stack apart. */
  const selectPart = (key: Subsystem | null) => {
    setSelected(key);
    const hidden = key === "ssd" || (mode === "showcase" && (key === "soc" || key === "ram"));
    if (hidden && explode < 40) setExplode(60);
  };
  const highlight = useCallback((key: Subsystem | null) => engine.current?.setHighlight(key), []);

  /* ------------------------------------------- panels: free area, labels -- */

  const measure = useCallback(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const s = stage.getBoundingClientRect();
    // the assistant sidebar counts as a panel while it is open, so the board moves aside
    const sidebar = document.getElementById(PANEL_ID);
    const rects = [
      stripRef.current,
      panelRef.current,
      barRef.current,
      legendRef.current,
      exitRef.current,
      sidebar?.classList.contains("is-open") ? sidebar : null,
    ]
      .filter((el): el is HTMLElement => !!el && el.offsetParent !== null)
      .map((el) => {
        const r = el.getBoundingClientRect();
        return { x: r.left - s.left, y: r.top - s.top, w: r.width, h: r.height };
      });
    obstacles.current = rects;
    const free = freeArea({ w: s.width, h: s.height }, rects);
    // keep a margin around the clear area so the board does not touch the panels
    engine.current?.setFreeArea({
      x: free.x + (free.x > 0 ? GAP : 0),
      y: free.y + (free.y > 0 ? GAP : 0),
      w: free.w - (free.x > 0 ? GAP : 0) - (free.x + free.w < s.width ? GAP : 0),
      h: free.h - (free.y > 0 ? GAP : 0) - (free.y + free.h < s.height ? GAP : 0),
    });
  }, []);

  /** Give the statistics strip and the toolbar one shared width, so their edges line up. */
  const matchWidths = useCallback(() => {
    const strip = stripRef.current;
    const bar = barRef.current;
    const stage = stageRef.current;
    if (!strip || !bar) return;
    strip.style.minWidth = "";
    bar.style.minWidth = "";
    bar.classList.remove("is-compact");
    if (!stage || stage.clientWidth < 760) return;
    // too many buttons for the room: drop their text labels, keep the icons
    if (bar.scrollWidth > bar.clientWidth + 1) bar.classList.add("is-compact");
    const cap = (el: HTMLElement) => parseFloat(getComputedStyle(el).maxWidth) || Infinity;
    const width = (el: HTMLElement) => el.getBoundingClientRect().width;
    // one whole-pixel width for both, so the edges meet exactly
    const w = Math.floor(
      Math.min(Math.ceil(Math.max(width(strip), width(bar))), cap(strip), cap(bar)),
    );
    strip.style.minWidth = `${w}px`;
    bar.style.minWidth = `${w}px`;
  }, []);

  useLayoutEffect(() => {
    matchWidths();
    measure();
  });

  useEffect(() => {
    const ro = new ResizeObserver(() => {
      matchWidths();
      measure();
    });
    for (const el of [
      stageRef.current,
      stripRef.current,
      panelRef.current,
      barRef.current,
      legendRef.current,
    ])
      if (el) ro.observe(el);
    return () => ro.disconnect();
  }, [measure, matchWidths, focus, collapsed, ready, mode]);

  // The sidebar slides for 0.22 s: measure again once it has moved.
  useEffect(() => {
    const t = setTimeout(measure, 260);
    return () => clearTimeout(t);
  }, [assistant.open, measure]);

  // A part named in an assistant answer: show it on the board.
  useOpenRequest(
    (s) => SUBSYSTEMS.includes(s.part as Subsystem),
    (s) => {
      setCollapsed(false);
      setFocus(false);
      selectPart(s.part as Subsystem);
    },
  );

  /* ------------------------------------------------------- focus mode, F -- */

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (e.key === "f" || e.key === "F") {
        e.preventDefault();
        setFocus((v) => !v);
      } else if (e.key === "Escape") {
        setFocus(false);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  /* --------------------------------------------------------------- actions -- */

  const runDiagnosis = async () => {
    const [report] = await Promise.all([diagnosis.run(), engine.current?.scan()]);
    if (!report) return;
    const n = report.health.issues.length;
    toast(
      n
        ? `Diagnosis found ${n} ${n > 1 ? "issues" : "issue"}. Full report on the Diagnose page.`
        : `Diagnosis complete · ${report.health.score}/100.`,
    );
  };

  const changeOptions = (patch: Partial<ViewOptions>) => {
    setOptions((o) => ({ ...o, ...patch }));
  };

  const hottest = () => {
    if (!stats) return;
    const best = SUBSYSTEMS.filter((k) => k !== "pcb").reduce((a, b) =>
      heat(b, stats, pcb) > heat(a, stats, pcb) ? b : a,
    );
    engine.current?.focusPart(best);
    setCamera(null);
    setSelected(best);
    setCollapsed(false);
    toast(`Hottest subsystem: ${META[best].shortName} · ${shortValue(best, stats, pcb)}`);
  };

  const snapshot = () => {
    const url = engine.current?.snapshot();
    if (!url) return;
    const a = document.createElement("a");
    a.download = `jetson-orin-nano-${mode}.png`;
    a.href = url;
    a.click();
    toast("Image saved");
  };

  const suffix = useMemo(() => {
    if (!(mode === "thermal" && options.values) || !stats) return {};
    return Object.fromEntries(SUBSYSTEMS.map((k) => [k, shortValue(k, stats, pcb)]));
  }, [mode, options.values, stats, pcb]);

  return (
    <div className={`page home-page${focus ? " is-focus" : ""}`}>
      <div className="page-head home-head">
        <h1 className="page-title">
          {/jetson|nvidia|orin/i.test(stats?.info.model ?? "")
            ? stats?.info.model
            : "Jetson Orin Nano"}
        </h1>
        <div className="head-actions">
          <div className="seg" role="group" aria-label="View mode">
            {(["showcase", "thermal"] as const).map((m) => (
              <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)}>
                {m === "showcase" ? "Showcase" : "Thermal"}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void runDiagnosis()}
            disabled={diagnosis.running || !stats}
          >
            {diagnosis.running ? "Scanning…" : "Run diagnosis"}
          </button>
        </div>
      </div>

      <div className={`stage${assistant.open ? " has-assistant" : ""}`} ref={stageRef}>
        <canvas
          ref={canvasRef}
          className="stage-canvas"
          role="img"
          aria-label="Interactive 3D model of the Jetson Orin Nano developer kit. Use the parts panel to inspect each part."
        />

        {webgl === "off" ? (
          <p className="stage-fallback">
            The 3D view needs WebGL, which this browser cannot provide. Live readings are in the
            parts panel.
          </p>
        ) : null}

        <LabelsLayer
          visible={ready && options.labels}
          selected={selected}
          suffix={suffix}
          getObstacles={getObstacles}
          ref={labels}
          onSelect={(k) => {
            setSelected(k);
            setCollapsed(false);
          }}
        />

        {!focus ? (
          <>
            <StatStrip
              stats={stats}
              history={history}
              health={health}
              onHighlight={highlight}
              ref={stripRef}
            />
            <PartsPanel
              stats={stats}
              health={health}
              pcb={pcb}
              selected={selected}
              hovered={hovered}
              collapsed={collapsed}
              diagnosing={diagnosis.running}
              onToggle={() => setCollapsed((v) => !v)}
              onSelect={selectPart}
              onHighlight={highlight}
              onRunDiagnosis={() => void runDiagnosis()}
              ref={panelRef}
            />
            <StageBar
              mode={mode}
              camera={camera}
              rotate={rotate}
              explode={explode}
              options={options}
              airflowOn={options.airflow ?? mode === "thermal"}
              onCamera={(c) => {
                setCamera(c);
                engine.current?.setCamera(c);
              }}
              onRotate={setRotate}
              onExplode={setExplode}
              onOptions={changeOptions}
              onHottest={hottest}
              onSnapshot={snapshot}
              onFocus={() => setFocus(true)}
              ref={barRef}
            />
          </>
        ) : (
          <button
            type="button"
            className="ov focus-exit"
            onClick={() => setFocus(false)}
            ref={exitRef}
          >
            Exit focus <kbd>F</kbd>
          </button>
        )}

        {mode === "thermal" ? <ThermalLegend tmax={stats?.tmax} ref={legendRef} /> : null}

        {focus ? null : (
          <span className="visually-hidden" aria-live="polite">
            {hovered
              ? `${META[hovered].shortName}${stats ? `, ${shortValue(hovered, stats, pcb)}` : ""}`
              : ""}
          </span>
        )}
      </div>
    </div>
  );
}
