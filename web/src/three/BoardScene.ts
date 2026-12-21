/**
 * The Home stage: renders the board, follows live telemetry, and reports where each part
 * is on screen so React can draw the labels. No React in here; HomePage drives it through
 * the setters. Ported from the original single-page dashboard.
 */
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { Stats } from "../api/types";
import { SUBSYSTEMS, type Level, type Subsystem } from "../lib/health";
import { STATIC_LABELS } from "../lib/parts";
import { framing, type Rect } from "./layout";
import { buildBoard, type Board } from "./model";

// The board's colours were tuned without colour management (three r128). Keep that
// behaviour so they look the same as in the current dashboard.
THREE.ColorManagement.enabled = false;

export type ViewMode = "showcase" | "thermal";
export type CameraPreset = "iso" | "top" | "rear" | "under";

export interface Anchor {
  /** A subsystem, or the id of a static label. */
  key: string;
  x: number;
  y: number;
}

export interface BoardTelemetry {
  stats: Stats;
  levels: Record<Subsystem, Level>;
  heat: Record<Subsystem, number>;
  score: number;
}

export interface BoardSceneOptions {
  canvas: HTMLCanvasElement;
  dark: boolean;
  reducedMotion: boolean;
  /** "auto" lowers the resolution by itself when frames are slow; "high" and "low" stay fixed. */
  quality?: "auto" | "high" | "low";
  /** A part was clicked in the 3D view. */
  onPick(key: Subsystem): void;
  /** The pointer moved onto or off a part. */
  onHover(key: Subsystem | null): void;
  /** Called after every rendered frame with the on-screen position of each visible part. */
  onFrame(anchors: Anchor[], width: number, height: number): void;
}

const PRESETS: Record<CameraPreset, { pos: THREE.Vector3; tgt: THREE.Vector3 }> = {
  // The I/O edge (DC jack, DisplayPort, USB, Ethernet) faces +z: NVIDIA calls it the rear.
  iso: { pos: new THREE.Vector3(30.0, 25.0, 33.5), tgt: new THREE.Vector3(0, 3.0, 0) },
  top: { pos: new THREE.Vector3(0, 54.0, 7.0), tgt: new THREE.Vector3(0, 2.0, 0.6) },
  rear: { pos: new THREE.Vector3(0.01, 10.5, 37.0), tgt: new THREE.Vector3(0, 3.0, 2.0) },
  // from below, through the window in the base, at the SSD and Wi-Fi card
  under: { pos: new THREE.Vector3(-0.15, -44, 0.2), tgt: new THREE.Vector3(-0.15, 1.8, -1.2) },
};

const THEME = {
  dark: {
    hemi: 0.34,
    key: 0.74,
    floor: 0.38,
    accent: 0.35,
  },
  light: {
    hemi: 0.56,
    key: 0.8,
    floor: 0.2,
    accent: 0.12,
  },
};

/** three r155+ uses physical light units; r128 intensities × π give the same brightness. */
const LEGACY = Math.PI;

const LEVEL_HEX = [0x0b875b, 0xf59e0b, 0xef4444];
const SCAN_MS = 1700;
const AIR_COUNT = 260;

/** Scales the pixel ratio down, one step at a time, if the GPU cannot keep up. */
const QUALITY = [1, 0.8, 0.65];
const COOL = new THREE.Color(0x22d3ee);
const WARM = new THREE.Color(0xf59e0b);
const HOT = new THREE.Color(0xef4444);

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export class BoardScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(34, 1, 0.1, 260);
  private readonly controls: OrbitControls;
  private readonly board: Board;
  private readonly opts: BoardSceneOptions;

  private readonly hemi: THREE.HemisphereLight;
  private readonly key: THREE.DirectionalLight;
  private readonly accent: THREE.PointLight;
  private readonly floor: THREE.Mesh<THREE.PlaneGeometry, THREE.ShadowMaterial>;

  private readonly air: THREE.Points;
  private readonly airPos = new Float32Array(AIR_COUNT * 3);
  private readonly airCol = new Float32Array(AIR_COUNT * 3);
  private readonly airPhase = new Float32Array(AIR_COUNT);
  private airflow: boolean | null = null; // null: follow the view mode

  private readonly scanGroup = new THREE.Group();
  private scanT0 = 0;
  private scanDone: (() => void) | null = null;

  private telemetry: BoardTelemetry | null = null;
  private mode: ViewMode = "showcase";
  private explodeTarget = 0;
  private explode = 0;
  private selected: Subsystem | null = null;
  private hoveredInScene: Subsystem | null = null;
  private hoveredFromUi: Subsystem | null = null;
  private rotorRate = 0;
  private alerting = false;

  // Rendering is on demand: full rate while something is being moved, 30 fps while only the
  // fan or airflow animates, and a once-a-second heartbeat when the scene is still. The
  // Jetson's GPU is shared with the assistant, so a still board must cost almost nothing.
  private activeUntil = 0;
  private lastRender = 0;
  private shadowDirty = 3;
  private quality = 0;
  private adaptive = true;
  private frameEma = 16.7;
  private slowFrames = 0;
  private lastPick = 0;
  private lastSight = 0;
  private sightPool: THREE.Object3D[] = [];
  private readonly hidden = new Map<string, boolean>();
  private readonly wake = (ms = 900) => {
    this.activeUntil = performance.now() + ms;
  };
  private readonly onControlsChange = () => this.wake();

  private readonly camGoal = { pos: PRESETS.iso.pos.clone(), tgt: PRESETS.iso.tgt.clone() };
  private camAnim = 0;
  private view = { offsetX: 0, offsetY: 0, zoom: 1 };
  private viewGoal = { offsetX: 0, offsetY: 0, zoom: 1 };
  private free: Rect | null = null;

  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private downAt: { x: number; y: number } | null = null;

  private raf = 0;
  private last = performance.now();
  private disposed = false;
  private readonly resizeObserver: ResizeObserver;

  constructor(opts: BoardSceneOptions) {
    this.opts = opts;
    this.adaptive = (opts.quality ?? "auto") === "auto";
    this.quality = opts.quality === "low" ? QUALITY.length - 1 : 0;
    const { canvas } = opts;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: false,
    });
    this.renderer.setPixelRatio(this.pixelRatio());
    this.renderer.toneMapping = THREE.LinearToneMapping; // keeps colours saturated
    this.renderer.toneMappingExposure = 1.2;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false; // redrawn only when something moves (see frame)

    this.scene.environment = this.studioEnvironment();

    this.hemi = new THREE.HemisphereLight(0x9fc0ff, 0x1a1f28, 0.38 * LEGACY);
    this.key = new THREE.DirectionalLight(0xffe9c4, 1.15 * LEGACY);
    this.key.position.set(16, 30, 18);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(1024, 1024);
    Object.assign(this.key.shadow.camera, {
      near: 5,
      far: 75,
      left: -20,
      right: 20,
      top: 20,
      bottom: -20,
    });
    this.key.shadow.bias = -0.0005;
    this.accent = new THREE.PointLight(0x76ff00, 1.1 * LEGACY, 60, 1.6);
    this.accent.position.set(0, 9, 14);
    const rim = new THREE.DirectionalLight(0x4d8dff, 0.55 * LEGACY);
    rim.position.set(-18, 14, -20);
    // soft fill from underneath, so the SSD side is not black (it only lights downward faces)
    const under = new THREE.DirectionalLight(0xdfe8ff, 0.8 * LEGACY);
    under.position.set(4, -30, 12);
    this.scene.add(this.hemi, this.key, this.accent, rim, under);

    this.floor = new THREE.Mesh(
      new THREE.PlaneGeometry(120, 120),
      new THREE.ShadowMaterial({ opacity: 0.32 }),
    );
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.position.y = -0.02;
    this.floor.receiveShadow = true;
    this.scene.add(this.floor);

    this.board = buildBoard();
    this.scene.add(this.board.root, this.board.guides);

    // Airflow particles (Thermal view)
    for (let i = 0; i < AIR_COUNT; i++) this.airPhase[i] = Math.random();
    const airGeo = new THREE.BufferGeometry();
    airGeo.setAttribute("position", new THREE.BufferAttribute(this.airPos, 3));
    airGeo.setAttribute("color", new THREE.BufferAttribute(this.airCol, 3));
    this.air = new THREE.Points(
      airGeo,
      new THREE.PointsMaterial({
        size: 0.3,
        vertexColors: true,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
      }),
    );
    this.air.visible = false;
    // its bounding sphere comes from the all-zero start positions, so three.js would cull the
    // whole cloud (or crop it at the screen edge) whenever the origin is out of view
    this.air.frustumCulled = false;
    this.scene.add(this.air);

    // Diagnosis sweep plane
    const plane = new THREE.PlaneGeometry(30, 27);
    const sweep = new THREE.Mesh(
      plane,
      new THREE.MeshBasicMaterial({
        color: 0x76b900,
        transparent: true,
        opacity: 0.24,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    sweep.rotation.x = -Math.PI / 2;
    const border = new THREE.LineSegments(
      new THREE.EdgesGeometry(plane),
      new THREE.LineBasicMaterial({ color: 0xa3e635 }),
    );
    border.rotation.x = -Math.PI / 2;
    this.scanGroup.add(sweep, border);
    this.scanGroup.visible = false;
    this.scene.add(this.scanGroup);

    this.camera.position.copy(PRESETS.iso.pos);
    this.controls = new OrbitControls(this.camera, canvas);
    Object.assign(this.controls, {
      enableDamping: true,
      dampingFactor: 0.08,
      minDistance: 9,
      maxDistance: 75,
      maxPolarAngle: Math.PI, // all the way round, to look at the underside
      autoRotateSpeed: 1.6,
    });
    this.controls.target.copy(PRESETS.iso.tgt);
    this.controls.addEventListener("start", this.stopCameraAnimation);
    this.controls.addEventListener("change", this.onControlsChange);

    canvas.addEventListener("pointermove", this.onPointerMove);
    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("pointerup", this.onPointerUp);
    canvas.addEventListener("pointerleave", this.onPointerLeave);

    this.setTheme(opts.dark);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    this.resize();
    this.raf = requestAnimationFrame(this.frame);
  }

  /* ------------------------------------------------------------- setters -- */

  setTheme(dark: boolean) {
    const t = dark ? THEME.dark : THEME.light;
    this.wake();
    this.hemi.intensity = t.hemi * LEGACY;
    this.key.intensity = t.key * LEGACY;
    this.floor.material.opacity = t.floor;
    this.accent.intensity = t.accent * LEGACY;
  }

  setMode(mode: ViewMode) {
    this.mode = mode;
    this.wake();
    this.shadowDirty = 3;
    const { body, copper, plate } = this.board.heatsink;
    const solid = mode === "showcase";
    body.opacity = solid ? 1 : 0.035;
    copper.opacity = solid ? 1 : 0.05;
    plate.opacity = solid ? 1 : 0.12;
    body.depthWrite = copper.depthWrite = solid;
    this.syncAirflow();
  }

  /** 0 to 1. */
  setExplode(amount: number) {
    this.explodeTarget = clamp(amount, 0, 1);
    this.wake();
    if (this.opts.reducedMotion) this.explode = this.explodeTarget;
  }

  setCamera(preset: CameraPreset) {
    const p = PRESETS[preset];
    this.moveCamera(p.pos, p.tgt);
  }

  /** Fly to a part, e.g. the hottest one. */
  focusPart(key: Subsystem) {
    const wp = new THREE.Vector3();
    const part = this.board.parts[key];
    part.obj.getWorldPosition(wp);
    wp.add(part.callout);
    this.moveCamera(wp.clone().add(new THREE.Vector3(12, 11, 15)), wp);
  }

  setAutoRotate(on: boolean) {
    this.controls.autoRotate = on && !this.opts.reducedMotion;
    this.wake();
  }

  /** true or false forces the airflow on or off; null follows the view mode. */
  setAirflow(on: boolean | null) {
    this.airflow = on;
    this.wake();
    this.syncAirflow();
  }

  get airflowVisible() {
    return this.air.visible;
  }

  setSelected(key: Subsystem | null) {
    this.selected = key;
    this.wake();
  }

  /** Highlight from the panels (a stat tile or list row under the pointer). */
  setHighlight(key: Subsystem | null) {
    this.hoveredFromUi = key;
    this.wake();
  }

  setTelemetry(t: BoardTelemetry | null) {
    this.telemetry = t;
    this.alerting = !!t && SUBSYSTEMS.some((k) => t.levels[k] === 2);
    this.wake();
    const score = t?.score;
    this.board.statusLed.color.setHex(
      score === undefined ? 0x64748b : score >= 85 ? 0x76b900 : score >= 60 ? 0xf59e0b : 0xef4444,
    );
  }

  /** Carrier outline colour from the latest board diagnosis. */
  setPcbStatus(status: "ok" | "warn" | "crit" | null) {
    const edge = this.board.pcbEdge;
    this.wake();
    edge.color.setHex(status === "crit" ? 0xef4444 : status === "warn" ? 0xf5a524 : 0x76b900);
    edge.opacity = status ? 0.95 : 0.45;
  }

  /**
   * The clear part of the canvas, in CSS pixels, once the panels are placed. The board is
   * centred and scaled to fit it.
   */
  setFreeArea(free: Rect | null) {
    this.free = free;
    this.wake();
    this.updateViewGoal();
  }

  /** Run the green sweep up and down the board; resolves when it finishes. */
  scan(): Promise<void> {
    for (const k of SUBSYSTEMS) this.board.parts[k].hit = false;
    this.wake(SCAN_MS + 400);
    if (this.opts.reducedMotion) return Promise.resolve();
    this.scanT0 = performance.now();
    this.scanGroup.visible = true;
    return new Promise((resolve) => {
      this.scanDone = resolve;
    });
  }

  /** PNG of the current view. */
  snapshot(): string {
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL("image/png");
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    const canvas = this.opts.canvas;
    canvas.removeEventListener("pointermove", this.onPointerMove);
    canvas.removeEventListener("pointerdown", this.onPointerDown);
    canvas.removeEventListener("pointerup", this.onPointerUp);
    canvas.removeEventListener("pointerleave", this.onPointerLeave);
    this.controls.removeEventListener("start", this.stopCameraAnimation);
    this.controls.removeEventListener("change", this.onControlsChange);
    this.controls.dispose();
    this.scanDone?.();
    const textures = new Set<THREE.Texture>();
    this.scene.traverse((o) => {
      const any = o as THREE.Mesh;
      any.geometry?.dispose();
      const mats = Array.isArray(any.material) ? any.material : any.material ? [any.material] : [];
      for (const m of mats) {
        for (const v of Object.values(m)) if (v instanceof THREE.Texture) textures.add(v);
        m.dispose();
      }
    });
    textures.forEach((t) => t.dispose());
    this.scene.environment?.dispose();
    this.renderer.dispose();
  }

  /* ------------------------------------------------------------ internals -- */

  private studioEnvironment() {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const env = new THREE.Scene();
    env.background = new THREE.Color(0x1a2029);
    const panel = (
      w: number,
      h: number,
      col: THREE.Color,
      pos: THREE.Vector3,
      rot: THREE.Euler,
    ) => {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide }),
      );
      m.position.copy(pos);
      m.rotation.copy(rot);
      env.add(m);
    };
    panel(
      48,
      48,
      new THREE.Color(0xffffff).multiplyScalar(0.9),
      new THREE.Vector3(0, 24, 0),
      new THREE.Euler(Math.PI / 2, 0, 0),
    );
    panel(
      34,
      16,
      new THREE.Color(0xbfd4ff).multiplyScalar(0.6),
      new THREE.Vector3(26, 10, 14),
      new THREE.Euler(0, -Math.PI / 2.3, 0),
    );
    panel(
      34,
      16,
      new THREE.Color(0xa6ff3a).multiplyScalar(0.45),
      new THREE.Vector3(-26, 9, -12),
      new THREE.Euler(0, Math.PI / 2.3, 0),
    );
    panel(
      28,
      12,
      new THREE.Color(0xffd9a8).multiplyScalar(0.5),
      new THREE.Vector3(0, 7, 28),
      new THREE.Euler(0, Math.PI, 0),
    );
    const texture = pmrem.fromScene(env, 0.04).texture;
    pmrem.dispose();
    env.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
    });
    return texture;
  }

  private syncAirflow() {
    this.air.visible = this.airflow ?? this.mode === "thermal";
  }

  private pixelRatio() {
    return Math.min(window.devicePixelRatio, 2) * (QUALITY[this.quality] ?? 0.6);
  }

  private moveCamera(pos: THREE.Vector3, tgt: THREE.Vector3) {
    this.wake(2000);
    this.camGoal.pos.copy(pos);
    this.camGoal.tgt.copy(tgt);
    if (this.opts.reducedMotion) {
      this.camera.position.copy(pos);
      this.controls.target.copy(tgt);
    } else {
      this.camAnim = 1.6;
    }
  }

  private readonly stopCameraAnimation = () => {
    this.camAnim = 0;
  };

  private resize() {
    const canvas = this.opts.canvas;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    this.wake();
    if (w > 0 && h > 0) {
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.updateViewGoal();
      this.applyView();
    }
  }

  private updateViewGoal() {
    const canvas = this.opts.canvas;
    const stage = { w: canvas.clientWidth, h: canvas.clientHeight };
    this.viewGoal =
      this.free && stage.w > 0 ? framing(stage, this.free) : { offsetX: 0, offsetY: 0, zoom: 1 };
    if (this.opts.reducedMotion) this.view = { ...this.viewGoal };
  }

  private applyView() {
    const canvas = this.opts.canvas;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    this.camera.setViewOffset(w, h, this.view.offsetX, this.view.offsetY, w, h);
    this.camera.zoom = this.view.zoom;
    this.camera.updateProjectionMatrix();
  }

  /** Parts hidden from view are not pickable or labelled until the stack is pulled apart. */
  private covered(key: Subsystem) {
    // seen from below, only the SSD (and the Wi-Fi card beside it) can be seen
    if (this.camera.position.y < 0) return key !== "ssd";
    if (this.explode >= 0.22) return false;
    // the SSD is under the carrier; the SoC and memory are under the heatsink (see-through in Thermal)
    return key === "ssd" || (this.mode === "showcase" && (key === "soc" || key === "ram"));
  }

  /**
   * What the pointer (and a label's line of sight) can hit: the parts that are not hidden,
   * and everything else that is solid. The heatsink hides what is under it, except in
   * Thermal, where it is see-through.
   */
  private raycastPool(): THREE.Object3D[] {
    const pool: THREE.Object3D[] = [];
    for (const m of this.board.pickables) {
      if (!this.covered(m.userData.part as Subsystem)) pool.push(m);
    }
    for (const m of this.board.occluders) {
      if (m.userData.layer === "heatsink" && this.mode !== "showcase") continue;
      if (m.userData.layer === "carrier" && this.camera.position.y < 0) continue;
      pool.push(m);
    }
    return pool;
  }

  /** True when something solid is between the camera and `point` (a label's anchor). */
  private blocked(point: THREE.Vector3, pool: THREE.Object3D[]): boolean {
    const origin = this.camera.position;
    const dir = point.clone().sub(origin);
    const dist = dir.length();
    this.raycaster.set(origin, dir.normalize());
    this.raycaster.far = dist;
    const hit = this.raycaster.intersectObjects(pool, false)[0];
    this.raycaster.far = Infinity;
    return !!hit && hit.distance < dist - 0.35;
  }

  private pick(e: PointerEvent): Subsystem | null {
    const r = this.opts.canvas.getBoundingClientRect();
    this.pointer.set(
      ((e.clientX - r.left) / r.width) * 2 - 1,
      -((e.clientY - r.top) / r.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hit = this.raycaster.intersectObjects(this.raycastPool(), false)[0];
    return (hit?.object.userData.part as Subsystem | undefined) ?? null;
  }

  private readonly onPointerMove = (e: PointerEvent) => {
    const t = performance.now();
    if (t - this.lastPick < 32) return;
    this.lastPick = t;
    this.wake();
    const p = this.pick(e);
    this.opts.canvas.style.cursor = p ? "pointer" : "grab";
    if (p !== this.hoveredInScene) {
      this.hoveredInScene = p;
      this.opts.onHover(p);
    }
  };

  private readonly onPointerLeave = () => {
    if (this.hoveredInScene) {
      this.hoveredInScene = null;
      this.opts.onHover(null);
    }
  };

  private readonly onPointerDown = (e: PointerEvent) => {
    this.downAt = { x: e.clientX, y: e.clientY };
    this.wake();
  };

  private readonly onPointerUp = (e: PointerEvent) => {
    if (this.downAt && Math.hypot(e.clientX - this.downAt.x, e.clientY - this.downAt.y) < 5) {
      const p = this.pick(e);
      if (p) this.opts.onPick(p);
    }
    this.downAt = null;
  };

  private updateAirflow(dt: number) {
    if (!this.air.visible) return;
    const s = this.telemetry?.stats;
    // The air follows the rotor, which eases with the real RPM: a stopped fan moves no air, so
    // the particles fade out and freeze instead of drifting on their own. Reduced motion shows
    // them still.
    const calm = this.opts.reducedMotion;
    const flow = calm ? 1 : clamp(this.rotorRate / 13, 0, 1);
    const speed = calm ? 0 : flow < 0.02 ? 0 : clamp(0.14 + flow * 0.86, 0.14, 1);
    (this.air.material as THREE.PointsMaterial).opacity = calm
      ? 0.92
      : 0.92 * clamp(flow * 10, 0, 1);
    if (!calm && speed === 0) return;
    const heat = clamp(((s?.tmax ?? 45) - 35) / 55, 0.2, 1);
    const { fan, heatsink: hs } = this.board.geometry;
    const fanY = fan.top + this.explode * fan.explode;
    const hsY = hs.mid + this.explode * hs.explode;
    const cool = COOL;
    const warm = WARM;
    const hot = HOT;
    const c = this.airTmp;

    for (let i = 0; i < AIR_COUNT; i++) {
      const phase = ((this.airPhase[i] ?? 0) + dt * speed * (0.85 + (i % 5) * 0.07)) % 1;
      this.airPhase[i] = phase;
      const seed = (i * 1.6180339) % 1;
      const dir = i % 2 === 0 ? 1 : -1;
      let x: number;
      let y: number;
      let z: number;
      if (phase < 0.36) {
        const u = phase / 0.36;
        const ang = seed * Math.PI * 2 + u * 2.2;
        const r = lerp(fan.r, fan.r * 0.62, u);
        x = fan.x + Math.cos(ang) * r;
        z = fan.z + Math.sin(ang) * r;
        y = lerp(fanY + 4.4, fanY - 0.1, u);
        c.copy(cool);
      } else if (phase < 0.6) {
        const u = (phase - 0.36) / 0.24;
        const ang = seed * Math.PI * 2 + 2.2 + u * 1.4;
        const r = lerp(fan.r * 0.62, fan.r * 0.95, u);
        x = fan.x + Math.cos(ang) * r;
        z = fan.z + Math.sin(ang) * r;
        y = lerp(fanY - 0.1, hsY, u);
        c.copy(cool).lerp(warm, u * heat);
      } else {
        const u = (phase - 0.6) / 0.4;
        // out through the vents on the left and right of the heatsink
        const lane = (Math.floor(seed * 9) / 8 - 0.5) * hs.depth * 0.8;
        x = hs.x + dir * lerp(fan.r * 0.9, hs.halfW + 7.5, u);
        z = hs.z + lane * lerp(0.7, 1.25, u);
        y = hsY + Math.sin(u * 3.14) * 0.35;
        c.copy(warm).lerp(hot, u * heat);
      }
      const j = i * 3;
      this.airPos[j] = x;
      this.airPos[j + 1] = y;
      this.airPos[j + 2] = z;
      this.airCol[j] = c.r;
      this.airCol[j + 1] = c.g;
      this.airCol[j + 2] = c.b;
    }
    const geo = this.air.geometry;
    geo.attributes.position!.needsUpdate = true;
    geo.attributes.color!.needsUpdate = true;
  }

  private readonly airTmp = new THREE.Color();
  private readonly target = new THREE.Color();
  private readonly base = new THREE.Color();
  private readonly projected = new THREE.Vector3();

  private colourParts(now: number, dt: number, scanY: number | null) {
    const t = this.telemetry;
    const pulse = (Math.sin(now * 0.0055) + 1) * 0.5;
    for (const k of SUBSYSTEMS) {
      const P = this.board.parts[k];
      const l = t?.levels[k] ?? 0;
      if (scanY !== null && !P.hit && Math.abs((P.obj.parent?.position.y ?? 0) - scanY) < 0.85) {
        P.hit = true;
        P.flash = 1;
      }
      P.flash = Math.max(0, P.flash - dt * 2.2);
      const lit = this.selected === k || this.hoveredInScene === k || this.hoveredFromUi === k;

      P.obj.traverse((m) => {
        if (!(m instanceof THREE.Mesh)) return;
        const color = (m.material as THREE.MeshStandardMaterial).color;
        this.base.setHex(m.userData.base as number);
        if (m.userData.kind === "core" && t) {
          const u = (t.stats.cores?.[m.userData.idx as number] ?? 0) / 100;
          this.base.setRGB(lerp(0.08, 0.96, u), lerp(0.72, 0.24, u), lerp(0.65, 0.15, u));
        } else if (m.userData.kind === "gpu" && t) {
          const u = (t.stats.gpu ?? 0) / 100;
          this.base.setRGB(lerp(0.46, 0.96, u), lerp(0.72, 0.24, u), lerp(0, 0.14, u));
        }

        if (this.mode === "thermal" && t) {
          this.target.setHSL(0.58 * (1 - t.heat[k]), 0.82, 0.44);
          color.lerp(this.target, 0.28);
        } else if (l === 2) {
          this.target.setHex(0xef4444).lerp(this.base, 0.28 + pulse * 0.34);
          color.lerp(this.target, 0.25);
        } else if (l === 1) {
          this.target.setHex(0xf59e0b).lerp(this.base, 0.44);
          color.lerp(this.target, 0.22);
        } else if (P.flash > 0) {
          this.target.setHex(0xa3e635).lerp(this.base, 1 - P.flash);
          color.copy(this.target);
        } else if (lit) {
          this.target.setHex(LEVEL_HEX[l] ?? 0x0b875b).lerp(this.base, 0.52);
          color.lerp(this.target, 0.24);
        } else {
          color.lerp(this.base, 0.2);
        }
      });
    }
  }

  private anchors(): Anchor[] {
    const canvas = this.opts.canvas;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const out: Anchor[] = [];
    for (const k of SUBSYSTEMS) {
      if (this.covered(k)) continue;
      const part = this.board.parts[k];
      part.obj.getWorldPosition(this.projected);
      this.projected.add(part.callout).project(this.camera);
      if (this.projected.z > 1) continue;
      out.push({
        key: k,
        x: (this.projected.x * 0.5 + 0.5) * w,
        y: (-this.projected.y * 0.5 + 0.5) * h,
      });
    }
    const below = this.camera.position.y < 0;
    // line-of-sight checks are a few rays, but they need not run every frame
    const now = performance.now();
    const check = now - this.lastSight > 120;
    if (check) {
      this.lastSight = now;
      this.sightPool = this.raycastPool();
    }
    for (const st of STATIC_LABELS) {
      if ((st.side === "under") !== below) continue;
      const anchor = this.board.statics.find((s) => s.id === st.id);
      if (!anchor) continue;
      anchor.obj.getWorldPosition(this.projected);
      if (check) this.hidden.set(st.id, this.blocked(this.projected, this.sightPool));
      if (this.hidden.get(st.id)) continue;
      this.projected.project(this.camera);
      if (this.projected.z > 1) continue;
      out.push({
        key: st.id,
        x: (this.projected.x * 0.5 + 0.5) * w,
        y: (-this.projected.y * 0.5 + 0.5) * h,
      });
    }
    return out;
  }

  private readonly frame = (now: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);

    const vg = this.viewGoal;
    const moving =
      now < this.activeUntil ||
      this.camAnim > 0 ||
      this.scanGroup.visible ||
      Math.abs(this.explode - this.explodeTarget) > 0.0005 ||
      Math.abs(this.view.offsetX - vg.offsetX) > 0.1 ||
      Math.abs(this.view.offsetY - vg.offsetY) > 0.1 ||
      Math.abs(this.view.zoom - vg.zoom) > 0.001;
    const animating = this.rotorRate > 0.02 || this.controls.autoRotate || this.alerting;
    const interval = moving ? 0 : animating ? 33 : 1000;
    if (now - this.lastRender < interval - 4) return;
    this.lastRender = now;

    const raw = now - this.last;
    const dt = Math.min(raw / 1000, 0.05);
    this.last = now;
    const calm = this.opts.reducedMotion;

    // if full-rate frames keep taking too long, the GPU is the bottleneck: lower the resolution
    if (moving && raw < 100) {
      this.frameEma += (raw - this.frameEma) * 0.05;
      this.slowFrames = this.frameEma > 40 ? this.slowFrames + 1 : 0;
      if (this.adaptive && this.slowFrames > 120 && this.quality < QUALITY.length - 1) {
        this.quality++;
        this.slowFrames = 0;
        this.frameEma = 16.7;
        this.renderer.setPixelRatio(this.pixelRatio());
        this.resize();
      }
    }

    if (this.camAnim > 0) {
      this.camAnim -= dt;
      const k = 1 - Math.exp(-dt * 5.5);
      this.camera.position.lerp(this.camGoal.pos, k);
      this.controls.target.lerp(this.camGoal.tgt, k);
    }

    // ease the framing when panels open, close or resize
    const vk = calm ? 1 : 1 - Math.exp(-dt * 8);
    const v = this.view;
    const g = this.viewGoal;
    if (
      Math.abs(v.offsetX - g.offsetX) > 0.1 ||
      Math.abs(v.offsetY - g.offsetY) > 0.1 ||
      Math.abs(v.zoom - g.zoom) > 0.001
    ) {
      this.view = {
        offsetX: lerp(v.offsetX, g.offsetX, vk),
        offsetY: lerp(v.offsetY, g.offsetY, vk),
        zoom: lerp(v.zoom, g.zoom, vk),
      };
      this.applyView();
    }

    const explodeBefore = this.explode;
    this.explode = calm
      ? this.explodeTarget
      : lerp(this.explode, this.explodeTarget, 1 - Math.exp(-dt * 7));
    if (this.explode !== explodeBefore) this.shadowDirty = 3;
    for (const l of this.board.layers)
      l.group.position.y = l.baseY + this.explode * l.explodeOffset;
    this.board.guideMat.opacity = clamp(this.explode * 1.4, 0, 0.65);

    const s = this.telemetry?.stats;
    if (s && !calm) {
      const rate = s.rpm != null ? s.rpm / 380 : Math.max(0, (s.pwm ?? 0) * 0.15);
      this.rotorRate += (rate - this.rotorRate) * (1 - Math.exp(-dt * 2.2));
      this.board.rotor.rotation.y += dt * this.rotorRate;
    }

    this.updateAirflow(dt);

    let scanY: number | null = null;
    if (this.scanGroup.visible) {
      const t = (now - this.scanT0) / SCAN_MS;
      if (t >= 1) {
        this.scanGroup.visible = false;
        this.scanDone?.();
        this.scanDone = null;
      } else {
        const g = this.board.geometry;
        scanY = Math.sin(t * Math.PI) * (g.height + 0.4 + this.explode * g.fan.explode);
        this.scanGroup.position.y = scanY;
      }
    }

    this.colourParts(now, dt, scanY);
    this.controls.update();
    this.renderer.shadowMap.needsUpdate = this.shadowDirty > 0;
    if (this.shadowDirty > 0) this.shadowDirty--;
    this.renderer.render(this.scene, this.camera);
    this.opts.onFrame(this.anchors(), this.opts.canvas.clientWidth, this.opts.canvas.clientHeight);
  };
}

/** True when this browser can create a WebGL context. */
export function webglAvailable(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") ?? c.getContext("webgl"));
  } catch {
    return false;
  }
}
