/**
 * The Jetson Orin Nano developer kit, built from primitives.
 *
 * Positions and sizes follow a CAD model of the kit (Wendy Labs' free Orin Nano model, used
 * only as a measuring reference: none of its files ship). They were measured from
 * orthographic renders and mesh bounds, and are written here in that model's millimetre
 * coordinates so every number can be checked against it. NVIDIA's mechanical drawings of the
 * carrier (P3768, 100 × 79 mm) and of the kit on its base (103 × 90.5 × 34.77 mm) confirm
 * the outline and heights, and add what the CAD lacks: the USB-C port, the button header,
 * the status LED position and the true fan size.
 *
 *   x  left (camera connectors) → right (40-pin header), carrier spans -47.95…52.05
 *   z  back (module) → front (I/O edge: DC jack, DisplayPort, 4× USB-A, RJ45), -36.52…42.48
 *   y  up; the plastic base sits on 0.4, the carrier top is 7.0, the heatsink top 35.2 (34.8 mm
 *      above the base bottom; NVIDIA gives 34.77)
 *
 * The kit stands on a black plastic base. The carrier sits on it; the M.2 NVMe SSD and the
 * Wi-Fi card are on the carrier's underside; the Orin Nano module plugs into the SO-DIMM
 * connector near the back and carries the heatsink, with the fan set into its top. Air
 * leaves through the vents on the left and right of the heatsink.
 *
 * The model is deliberately simple (about 7k triangles) so it stays light on the Jetson. Static
 * pieces that share a material are merged into one mesh per part (see mergeStatic), which
 * takes it from roughly 320 draw calls to a few dozen.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Subsystem } from "../lib/health";
import {
  carrierPcbTexture,
  heatsinkPlateTexture,
  modulePcbTexture,
  ramChipTexture,
  ssdTexture,
  wifiTexture,
} from "./textures";

export interface Part {
  obj: THREE.Object3D;
  /** Where its label points, relative to the part. */
  callout: THREE.Vector3;
  /** Green flash when the diagnosis sweep passes it (1 → 0). */
  flash: number;
  hit: boolean;
}

export interface Layer {
  group: THREE.Group;
  baseY: number;
  explodeOffset: number;
}

/** Sizes the scene needs for airflow, the scan sweep and framing, in scene units. */
export interface BoardGeometry {
  /** Fan centre on the floor plane, and the radius of its blades. */
  fan: { x: number; z: number; r: number; top: number; explode: number };
  /** Heatsink: half-width across the vents (x), depth (z), centre, and mid-fin height. */
  heatsink: { halfW: number; depth: number; x: number; z: number; mid: number; explode: number };
  /** Top of the assembled kit. */
  height: number;
}

export interface Board {
  root: THREE.Group;
  parts: Record<Subsystem, Part>;
  pickables: THREE.Mesh[];
  /** Meshes that are not parts but block the pointer (the heatsink, the module, the carrier's connectors). */
  occluders: THREE.Mesh[];
  /** Anchors for the labels of components that are not monitored (see STATIC_LABELS). */
  statics: { id: string; obj: THREE.Object3D }[];
  layers: Layer[];
  rotor: THREE.Group;
  statusLed: THREE.MeshBasicMaterial;
  pcbEdge: THREE.LineBasicMaterial;
  heatsink: {
    body: THREE.MeshPhysicalMaterial;
    copper: THREE.MeshPhysicalMaterial;
    plate: THREE.MeshBasicMaterial;
  };
  guides: THREE.Group;
  guideMat: THREE.LineDashedMaterial;
  geometry: BoardGeometry;
  /** Every layer group by name. */
  groups: Record<"base" | "carrier" | "ssd" | "module" | "heatsink" | "fan", THREE.Group>;
}

/* ------------------------------------------------------------- CAD frame -- */

/** Scene units per millimetre: the carrier is 26 units wide, as before. */
const S = 0.26;
/** Carrier centre in CAD coordinates; the scene is centred on it. */
const CX = 2.05;
const CZ = 2.98;
/** CAD height of the floor (bottom of the base). */
const FLOOR = 0.4;

const X = (x: number) => (x - CX) * S;
const Z = (z: number) => (z - CZ) * S;
const Y = (y: number) => (y - FLOOR) * S;

/** Carrier outline and the mounting holes (86 × 58 mm pattern). */
const PCB = { x0: -47.95, x1: 52.05, z0: -36.52, z1: 42.48 };
const HOLES: [number, number][] = [
  [-44.1, -32.3],
  [41.8, -32.3],
  [-44.1, 25.9],
  [41.8, 25.9],
];
/** Spring screws between the module and the heatsink. */
const HS_SCREWS: [number, number][] = [
  [-21.53, -1.43],
  [21.67, -1.43],
  [-21.53, -30.23],
  [21.67, -30.23],
];
const HS = { x0: -28.85, x1: 28.95, z0: -36.03, z1: 2.97, y0: 17.2, y1: 35.2 };
/** Fan: 36 mm blade sweep in a 36.4 mm opening (NVIDIA drawing), centred on the heatsink. */
const FAN = { x: 0.2, z: -16.6, r: 17.6, y0: 26.45, y1: 34.75 };

/** Layer reference heights (CAD y) and how far each lifts in the exploded view. */
const LAYERS = {
  base: { ref: FLOOR, explode: 0 },
  ssd: { ref: 2.0, explode: 0.9 },
  carrier: { ref: 7.0, explode: 2.6 },
  module: { ref: 12.07, explode: 4.8 },
  heatsink: { ref: HS.y0, explode: 7.2 },
  fan: { ref: FAN.y0, explode: 9.8 },
};

export function buildBoard(): Board {
  const root = new THREE.Group();
  const parts = {} as Record<Subsystem, Part>;
  const pickables: THREE.Mesh[] = [];
  const layers: Layer[] = [];

  const regLayer = (name: keyof typeof LAYERS) => {
    const { ref, explode } = LAYERS[name];
    const group = new THREE.Group();
    group.position.y = Y(ref);
    root.add(group);
    layers.push({ group, baseY: Y(ref), explodeOffset: explode });
    return group;
  };

  const regPart = (key: Subsystem, obj: THREE.Object3D, callout: THREE.Vector3) => {
    if (!(obj instanceof THREE.Mesh)) mergeStatic(obj);
    obj.userData.noMerge = true;
    parts[key] = { obj, callout, flash: 0, hit: false };
    obj.traverse((m) => {
      if (m instanceof THREE.Mesh) {
        // the scene tints each part's own materials (alerts, hover, Thermal): never share them
        m.material = (m.material as THREE.Material).clone();
        m.castShadow = true;
        m.receiveShadow = true;
        m.userData.part = key;
        m.userData.base = (m.material as THREE.MeshStandardMaterial).color.getHex();
        pickables.push(m);
      }
    });
  };

  // one outline material per colour and opacity, so the outlines can be merged too
  const edgeMats = new Map<string, THREE.LineBasicMaterial>();
  const edges = (m: THREE.Mesh, hex: number, opacity = 0.45) => {
    const key = `${hex}:${opacity}`;
    let mat = edgeMats.get(key);
    if (!mat) {
      mat = new THREE.LineBasicMaterial({ color: hex, transparent: true, opacity });
      edgeMats.set(key, mat);
    }
    m.add(new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry), mat));
    return m;
  };

  /**
   * A box between CAD coordinates. `ref` is the CAD height of the group it goes into, so
   * y0/y1 are plain CAD heights too.
   */
  const slab = (
    x0: number,
    x1: number,
    z0: number,
    z1: number,
    y0: number,
    y1: number,
    mat: THREE.Material,
    ref: number,
    edgeHex?: number,
  ) => {
    const m = new THREE.Mesh(
      new THREE.BoxGeometry((x1 - x0) * S, (y1 - y0) * S, (z1 - z0) * S),
      mat,
    );
    m.position.set(X((x0 + x1) / 2), ((y0 + y1) / 2 - ref) * S, Z((z0 + z1) / 2));
    m.castShadow = true;
    m.receiveShadow = true;
    if (edgeHex !== undefined) edges(m, edgeHex);
    return m;
  };

  /** Same as slab, but relative to a part group placed at (gx, gz) on the given ref. */
  const local =
    (gx: number, gz: number, ref: number) =>
    (
      x0: number,
      x1: number,
      z0: number,
      z1: number,
      y0: number,
      y1: number,
      mat: THREE.Material,
      edgeHex?: number,
    ) => {
      const m = slab(x0, x1, z0, z1, y0, y1, mat, ref, edgeHex);
      m.position.x -= X(gx);
      m.position.z -= Z(gz);
      return m;
    };

  type Put = ReturnType<typeof local>;

  const partGroup = (layer: THREE.Group, gx: number, gz: number) => {
    const g = new THREE.Group();
    g.position.set(X(gx), 0, Z(gz));
    layer.add(g);
    return g;
  };

  const cylinder = (rMm: number, hMm: number, seg: number, mat: THREE.Material) =>
    new THREE.Mesh(new THREE.CylinderGeometry(rMm * S, rMm * S, hMm * S, seg), mat);

  /* -------------------------------------------------------------- materials -- */

  // Colour management is off in the scene (to keep the legacy look), so a hex colour is used
  // as a linear value and the sRGB output lifts dark ones to grey. Convert them here so a
  // black part looks black. Textures are converted by three.js already.
  const c = (hex: number) => new THREE.Color(hex).convertSRGBToLinear();

  const steel = new THREE.MeshPhysicalMaterial({
    color: c(0xb4bcc3),
    metalness: 0.7,
    roughness: 0.32,
    envMapIntensity: 0.35,
  });
  const steelDark = new THREE.MeshPhysicalMaterial({
    color: c(0x8f989f),
    metalness: 0.6,
    roughness: 0.35,
    envMapIntensity: 0.25,
  });
  const gold = new THREE.MeshStandardMaterial({
    color: c(0xd8b25a),
    metalness: 0.85,
    roughness: 0.28,
  });
  // Black parts use a real black albedo and little reflection, or the studio light greys them.
  const dull = { roughness: 0.66, metalness: 0.04, envMapIntensity: 0.2 };
  const black = new THREE.MeshStandardMaterial({ color: c(0x040506), ...dull });
  const plastic = new THREE.MeshStandardMaterial({ color: c(0x0b0d0f), ...dull });
  const baseMat = new THREE.MeshStandardMaterial({ color: c(0x0c0d0e), ...dull, roughness: 0.78 });
  const ivory = new THREE.MeshStandardMaterial({
    color: c(0xece4cc),
    roughness: 0.5,
    metalness: 0.02,
  });
  const chip = new THREE.MeshStandardMaterial({
    color: c(0x101215),
    roughness: 0.45,
    metalness: 0.15,
    envMapIntensity: 0.3,
  });
  const basic = (color: number) => new THREE.MeshBasicMaterial({ color });
  const EDGE_STEEL = 0xaeb8c2;
  const EDGE_DARK = 0x3a4047;

  /**
   * A connector shell with real openings: the front `depth` mm of the box is built from
   * pieces around the holes, so each opening is a recessed cavity with a dark back wall.
   * Holes are rectangles on the front face (CAD x and y).
   */
  const portShell = (
    g: THREE.Group,
    put: Put,
    box: { x0: number; x1: number; z0: number; z1: number; y0: number; y1: number },
    holes: Hole[],
    depth: number,
  ) => {
    const zf = box.z1 - depth;
    g.add(put(box.x0, box.x1, box.z0, zf, box.y0, box.y1, steel, EDGE_STEEL));
    for (const r of frameAround(box, holes)) g.add(put(r.x0, r.x1, zf, box.z1, r.y0, r.y1, steel));
    for (const h of holes) g.add(put(h.x0, h.x1, zf, zf + 0.3, h.y0, h.y1, black));
  };

  /* ------------------------------------------------- base: the plastic stand -- */

  const base = regLayer("base");
  const B = { x0: -49.45, x1: 53.55, z0: -46.52, z1: 43.98, y0: FLOOR, y1: 6.9 };
  const ref0 = LAYERS.base.ref;
  // The floor has a window under the M.2 cards, so the Underside view can see the SSD and the
  // Wi-Fi card (the real base is open there too: the cards are fitted from below).
  const WIN = { x0: -46, x1: 47, z0: -28, z1: 23 };
  base.add(slab(B.x0, B.x1, B.z0, WIN.z0, B.y0, 1.6, baseMat, ref0, EDGE_DARK));
  base.add(slab(B.x0, B.x1, WIN.z1, B.z1, B.y0, 1.6, baseMat, ref0, EDGE_DARK));
  base.add(slab(B.x0, WIN.x0, WIN.z0, WIN.z1, B.y0, 1.6, baseMat, ref0, EDGE_DARK));
  base.add(slab(WIN.x1, B.x1, WIN.z0, WIN.z1, B.y0, 1.6, baseMat, ref0, EDGE_DARK));
  // walls: a tray, so the cards under the carrier have room
  base.add(slab(B.x0, B.x1, B.z0, B.z0 + 2.2, 1.6, B.y1, baseMat, ref0));
  base.add(slab(B.x0, B.x1, B.z1 - 2.2, B.z1, 1.6, B.y1, baseMat, ref0));
  base.add(slab(B.x0, B.x0 + 2.2, B.z0, B.z1, 1.6, B.y1, baseMat, ref0));
  base.add(slab(B.x1 - 2.2, B.x1, B.z0, B.z1, 1.6, B.y1, baseMat, ref0));
  // the deck behind the carrier
  base.add(slab(B.x0, B.x1, B.z0, PCB.z0 - 0.6, 1.6, 5.2, baseMat, ref0));
  for (const [x, z] of HOLES) {
    const post = cylinder(2.6, 5.4 - 1.6, 20, baseMat);
    post.position.set(X(x), ((1.6 + 5.4) / 2 - ref0) * S, Z(z));
    post.castShadow = true;
    base.add(post);
  }

  /* --------------------------------------- underside: NVMe SSD and Wi-Fi card -- */

  const ssdLayer = regLayer("ssd");
  const refS = LAYERS.ssd.ref;
  const cableBlack = new THREE.MeshStandardMaterial({ color: c(0x0e1012), roughness: 0.6 });
  const cableGrey = new THREE.MeshStandardMaterial({ color: c(0x6b7280), roughness: 0.6 });

  // All three M.2 slots are on the underside (NVIDIA P3768 A04 assembly drawing, bottom view):
  //   J11  Key M x4, 2280: z -1…21, connector at the left edge, standoff at (38.6, 11.0)
  //   J24  Key M x2, 2230: z -24…-2, connector at the left edge, standoff at (-11.4, -12.5)
  //   J10  Key E, 2230 (Wi-Fi): z -24…-2, connector at x -4.4…2.5, standoff at (29.4, -13.1)
  // The SSD (80 × 22 mm) sits in J11, the Wi-Fi card in J10; J24 is empty on the kit. The
  // screw heads and the flash packages face down, towards the window in the base.
  const SSD = { x0: -40.4, x1: 39.6, z0: -1, z1: 21, screw: [38.6, 11] as const };
  const SSD_CX = (SSD.x0 + SSD.x1) / 2;
  const SSD_CZ = (SSD.z0 + SSD.z1) / 2;
  const ssd = partGroup(ssdLayer, SSD_CX, SSD_CZ);
  const sl = local(SSD_CX, SSD_CZ, refS);
  ssd.add(sl(-43, -37.6, -1.4, 21.4, 2.6, 5.3, plastic, EDGE_DARK));
  ssd.add(
    sl(
      SSD.x0,
      SSD.x1,
      SSD.z0,
      SSD.z1,
      3.4,
      4.2,
      new THREE.MeshStandardMaterial({ map: ssdTexture(), roughness: 0.4, metalness: 0.1 }),
      0x93c5fd,
    ),
  );
  // controller and two flash packages on the top face, two more flash packages underneath
  ssd.add(sl(-31, -22, 4, 16, 4.2, 5.0, chip, EDGE_DARK));
  for (const [x0, x1] of [
    [-18, -2],
    [2, 18],
  ] as const) {
    ssd.add(sl(x0, x1, 2.5, 17.5, 4.2, 5.1, chip, EDGE_DARK));
    ssd.add(sl(x0, x1, 2.5, 17.5, 2.5, 3.4, chip, EDGE_DARK));
  }
  const screwAt = (x: number, z: number) => {
    const head = cylinder(1.6, 1.0, 20, steel); // on the face towards the window
    head.position.set(X(x), (2.9 - refS) * S, Z(z));
    const post = cylinder(2.0, 1.2, 16, steelDark); // standoff up to the carrier
    post.position.set(X(x), (4.8 - refS) * S, Z(z));
    return [head, post];
  };
  // the SSD's screw belongs to the part (it is inside the group, so move it into its frame)
  for (const m of screwAt(SSD.screw[0], SSD.screw[1])) {
    m.position.x -= X(SSD_CX);
    m.position.z -= Z(SSD_CZ);
    ssd.add(m);
  }
  regPart("ssd", ssd, new THREE.Vector3(0, 0.8, 0));

  // J24, the empty Key M 2230 slot: its connector and the standoff for a short card
  ssdLayer.add(slab(-43, -37.6, -24.4, -1.6, 2.6, 5.3, plastic, refS, EDGE_DARK));
  {
    const post = cylinder(2.0, 1.6, 16, steelDark);
    post.position.set(X(-11.4), (4.6 - refS) * S, Z(-12.5));
    ssdLayer.add(post);
  }

  // Wi-Fi / Bluetooth card in J10 (Key E, 2230: 30 × 22 mm). Not a monitored part. Shield
  // can underneath, two U.FL leads at the far end and their stick-on antennas.
  const WF = { x0: 0, x1: 30, z0: -24, z1: -2 };
  ssdLayer.add(slab(-4.4, 2.0, -24.4, -1.6, 2.6, 5.3, plastic, refS, EDGE_DARK));
  ssdLayer.add(
    slab(
      WF.x0,
      WF.x1,
      WF.z0,
      WF.z1,
      3.4,
      4.2,
      new THREE.MeshStandardMaterial({ map: wifiTexture(), roughness: 0.5, metalness: 0.05 }),
      refS,
      0x86efac,
    ),
  );
  ssdLayer.add(slab(5, 23, -21, -5, 2.4, 3.4, steelDark, refS, EDGE_STEEL));
  ssdLayer.add(slab(6, 18, -20, -6, 4.2, 4.9, chip, refS, EDGE_DARK));
  for (const [z, cable] of [
    [-20.5, cableBlack],
    [-5.5, cableGrey],
  ] as const) {
    const ufl = cylinder(1.1, 0.8, 18, gold);
    ufl.position.set(X(26.4), (2.95 - refS) * S, Z(z));
    const core = cylinder(0.5, 0.9, 12, black);
    core.position.copy(ufl.position);
    ssdLayer.add(ufl, core);
    ssdLayer.add(slab(26.4, 31, z - 0.4, z + 0.4, 2.5, 3.3, cable, refS));
    ssdLayer.add(slab(30.2, 31, z - 0.4, z + 0.4, 3.3, 4.6, cable, refS));
    ssdLayer.add(slab(30.6, 46, z - 2.8, z + 2.8, 4.6, 5.3, plastic, refS, EDGE_DARK));
  }
  ssdLayer.add(...screwAt(29.4, -13.1));

  /* -------------------------------------------- carrier board and its I/O -- */

  const carrier = regLayer("carrier");
  const refC = LAYERS.carrier.ref;
  const carrierPcb = slab(
    PCB.x0,
    PCB.x1,
    PCB.z0,
    PCB.z1,
    5.4,
    7.0,
    new THREE.MeshStandardMaterial({
      map: carrierPcbTexture(),
      roughness: 0.72,
      metalness: 0.05,
      envMapIntensity: 0.3,
    }),
    refC,
    0x76b900,
  );
  texturedTopOnly(carrierPcb); // no silkscreen on the underside
  carrier.add(carrierPcb);
  const pcbEdge = (carrierPcb.children[0] as THREE.LineSegments)
    .material as THREE.LineBasicMaterial;

  // screws into the base
  for (const [x, z] of HOLES) {
    const head = cylinder(2.4, 0.9, 20, steel);
    head.position.set(X(x), 0.45 * S, Z(z));
    carrier.add(head);
    // cross slot on top of the head (heads span 7.0 to 7.9)
    carrier.add(slab(x - 1.4, x + 1.4, z - 0.25, z + 0.25, 7.9, 8.0, black, refC));
    carrier.add(slab(x - 0.25, x + 0.25, z - 1.4, z + 1.4, 7.9, 8.0, black, refC));
  }

  // SO-DIMM 260-pin connector the module plugs into, with its latch arms
  // its top is level with the underside of the module (12.07), so the card edge sits in it
  carrier.add(slab(-36.5, 36.5, 7.8, 14, 7.0, 12.0, plastic, refC, EDGE_DARK));
  carrier.add(slab(-35.5, 35.5, 9.6, 10.4, 12.0, 12.05, gold, refC));
  for (const [x0, x1] of [
    [-38.7, -36.9],
    [37.0, 38.8],
  ] as const) {
    carrier.add(slab(x0, x1, -11.9, 14, 7.0, 11.6, steelDark, refC, EDGE_STEEL));
  }
  // support bar under the back of the module, with its two standoffs
  carrier.add(slab(-34.3, 34.4, -35.25, -30.85, 7.0, 9.5, plastic, refC));
  for (const x of [-31.75, 31.85]) {
    const post = cylinder(1.25, 5.1, 14, steel);
    post.position.set(X(x), (9.5 + 2.55 - refC) * S, Z(-33.0));
    carrier.add(post);
  }

  // CAM0 / CAM1: 22-pin MIPI CSI ribbon connectors on the left edge
  // (their CAM0 / CAM1 labels are in the silkscreen texture)
  for (const [z0, z1] of [
    [1.2, 17.8],
    [-23.7, -7.1],
  ] as const) {
    carrier.add(slab(-47.4, -43.4, z0, z1, 7.0, 9.4, ivory, refC, 0xb8c0c8));
    carrier.add(slab(-43.4, -42.4, z0 + 0.4, z1 - 0.4, 7.0, 9.8, black, refC));
  }

  // A few of the larger ICs beside the header
  for (const z of [-15.8, -3.6, 4.1]) carrier.add(slab(40, 44, z - 2, z + 2, 7.0, 7.9, chip, refC));

  // Power / status LED, by the header (NVIDIA carrier drawing)
  const statusLed = new THREE.MeshBasicMaterial({ color: 0x76b900 });
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.9 * S, 16, 12), statusLed);
  led.position.set(X(42.9), 0.5 * S, Z(18.9));
  carrier.add(led);

  // USB-C (device mode / recovery), front-right corner beside the RJ45
  {
    const usbc = partGroup(carrier, 44.4, 39);
    const cl = local(44.4, 39, refC);
    portShell(
      usbc,
      cl,
      { x0: 39.9, x1: 48.9, z0: 33.8, z1: 44.3, y0: 7.0, y1: 10.3 },
      [{ x0: 40.7, x1: 48.1, y0: 7.6, y1: 9.8 }],
      6.5,
    );
    usbc.add(cl(41.9, 46.9, 38.6, 43.7, 8.45, 8.95, plastic));
  }

  // 12-pin button header (power, reset, recovery) on the back edge, pins pointing out
  carrier.add(slab(-27.5, 3.0, -30.3, -27.8, 7.0, 9.5, plastic, refC, EDGE_DARK));
  for (let i = 0; i < 12; i++) {
    const x = -26.2 + i * 2.54;
    carrier.add(slab(x - 0.32, x + 0.32, -35.6, -28.4, 7.95, 8.6, gold, refC));
  }

  // 4-pin fan connector next to the header
  carrier.add(slab(36.4, 43.2, -29.1, -25.7, 7.0, 11.3, ivory, refC, 0xb8c0c8));

  // 40-pin expansion header (J12) along the right edge: 2 × 20 at 2.54 mm
  const gpio = partGroup(carrier, 48.06, -3.51);
  const gl = local(48.06, -3.51, refC);
  gpio.add(gl(45.66, 50.46, -28.61, 21.59, 7.0, 9.05, plastic, 0x6b7783));
  const pinGeo = new THREE.BoxGeometry(0.64 * S, 8.4 * S, 0.64 * S);
  for (let i = 0; i < 20; i++) {
    for (const dx of [-1.27, 1.27]) {
      const p = new THREE.Mesh(pinGeo, gold);
      p.position.set(dx * S, (11.3 - refC) * S, (i - 9.5) * 2.54 * S);
      gpio.add(p);
    }
  }
  regPart("gpio", gpio, new THREE.Vector3(0, 2.4, 0));

  /* Rear I/O along the front edge (z ≈ 42.5), left to right */

  // DC barrel jack and its input stage
  const psu = partGroup(carrier, -41.9, 37);
  const pl = local(-41.9, 37, refC);
  // Barrel socket: 9.4 × 10.8 mm body, 6.3 mm opening for a 5.5 mm plug, 2.5 mm centre pin.
  // The back is solid; the front 9 mm is a block with a round hole through it.
  const JACK = {
    x0: -46.3,
    x1: -37.5,
    y0: 7.0,
    y1: 17.8,
    z0: 30,
    z1: 44,
    cy: 13.4,
    r: 3.15,
    deep: 9,
  };
  psu.add(pl(JACK.x0, JACK.x1, JACK.z0, JACK.z1 - JACK.deep, JACK.y0, JACK.y1, plastic, EDGE_DARK));
  const face = new THREE.Shape();
  const hx = ((JACK.x1 - JACK.x0) / 2) * S;
  const yb = (JACK.y0 - JACK.cy) * S;
  const yt = (JACK.y1 - JACK.cy) * S;
  face.moveTo(-hx, yb);
  face.lineTo(hx, yb);
  face.lineTo(hx, yt);
  face.lineTo(-hx, yt);
  face.lineTo(-hx, yb);
  const bore = new THREE.Path();
  bore.absarc(0, 0, JACK.r * S, 0, Math.PI * 2, true);
  face.holes.push(bore);
  const front = new THREE.Mesh(
    new THREE.ExtrudeGeometry(face, {
      depth: JACK.deep * S,
      bevelEnabled: false,
      curveSegments: 32,
    }),
    plastic,
  );
  front.position.set(0, (JACK.cy - refC) * S, Z(JACK.z1 - JACK.deep) - Z(37));
  // outline only the real corners (a low threshold would draw every facet of the bore)
  front.add(
    new THREE.LineSegments(
      new THREE.EdgesGeometry(front.geometry, 30),
      new THREE.LineBasicMaterial({ color: EDGE_DARK, transparent: true, opacity: 0.45 }),
    ),
  );
  psu.add(front);
  const jackY = (JACK.cy - refC) * S;
  // metal sleeve lining the back of the bore, and the centre pin
  const sleeve = new THREE.Mesh(
    new THREE.CylinderGeometry((JACK.r - 0.1) * S, (JACK.r - 0.1) * S, 4 * S, 32, 1, true),
    new THREE.MeshStandardMaterial({
      color: c(0x5c636a),
      metalness: 0.7,
      roughness: 0.35,
      side: THREE.DoubleSide,
    }),
  );
  sleeve.rotation.x = Math.PI / 2;
  sleeve.position.set(0, jackY, Z(JACK.z1 - JACK.deep + 2) - Z(37));
  const pin = cylinder(1.25, 7, 16, steel);
  pin.rotation.x = Math.PI / 2;
  pin.position.set(0, jackY, Z(JACK.z1 - JACK.deep + 3.5) - Z(37));
  psu.add(sleeve, pin);
  // inductors and capacitors of the input stage, behind the jack
  for (const [x, z] of [
    [-33, 22],
    [-27, 22],
  ] as const) {
    psu.add(pl(x - 2.5, x + 2.5, z - 2.5, z + 2.5, 7.0, 10.2, chip, EDGE_DARK));
  }
  const cap = cylinder(2.0, 5.0, 18, steelDark);
  cap.position.set(X(-38) - X(-41.9), (9.5 - refC) * S, Z(22) - Z(37));
  psu.add(cap);
  regPart("psu", psu, new THREE.Vector3(0, 3.2, 0));
  // keep the thin sleeve out of the shadow map
  sleeve.castShadow = false;
  sleeve.receiveShadow = false;

  // DisplayPort: 14.7 × 4.6 mm opening with one chamfered corner and the tongue inside
  const dp = partGroup(carrier, -25, 37);
  const dl = local(-25, 37, refC);
  portShell(
    dp,
    dl,
    { x0: -33.7, x1: -16.4, z0: 30.5, z1: 43.6, y0: 7.0, y1: 13.4 },
    [{ x0: -32.4, x1: -17.7, y0: 8.0, y1: 12.6 }],
    7,
  );
  dp.add(dl(-19.2, -17.7, 36.6, 43.6, 8.0, 9.2, steel)); // the chamfered corner, stepped
  dp.add(dl(-18.2, -17.7, 36.6, 43.6, 9.2, 9.8, steel));
  dp.add(dl(-30.4, -19.7, 37.2, 43.2, 9.6, 10.7, plastic)); // tongue
  for (let k = 0; k < 10; k++) {
    const x = -29.9 + k * 1.05;
    dp.add(dl(x, x + 0.5, 39, 43.1, 9.5, 9.6, gold));
  }
  regPart("dp", dp, new THREE.Vector3(0, 2.0, 0));

  // 4× USB 3.2 Type-A in two stacked cages: 12.5 × 5.1 mm openings, plastic tongue in the top half
  const usb = partGroup(carrier, 3.35, 34.8);
  const ul = local(3.35, 34.8, refC);
  for (const [x0, x1] of [
    [-12.3, 1.8],
    [4.7, 19.0],
  ] as const) {
    const ox0 = x0 + 0.8;
    const ox1 = x1 - 0.8;
    const openings = [
      { x0: ox0, x1: ox1, y0: 9.1, y1: 14.2 },
      { x0: ox0, x1: ox1, y0: 16.7, y1: 21.8 },
    ];
    portShell(usb, ul, { x0, x1, z0: 25.5, z1: 44.1, y0: 7.0, y1: 23.3 }, openings, 10);
    for (const o of openings) {
      usb.add(ul(ox0 + 0.8, ox1 - 0.8, 34.6, 43.4, o.y1 - 2.6, o.y1 - 0.9, plastic));
      for (let k = 0; k < 4; k++) {
        const x = ox0 + 2.4 + k * 2.2;
        usb.add(ul(x, x + 0.9, 38, 43.3, o.y1 - 2.7, o.y1 - 2.6, gold));
      }
      // spring tabs on the top of the opening
      for (const x of [ox0 + 2.2, ox1 - 3.4])
        usb.add(ul(x, x + 1.2, 42.4, 44.1, o.y1 - 0.35, o.y1, steelDark));
    }
  }
  regPart("usb", usb, new THREE.Vector3(0, 4.4, 0));

  // Gigabit Ethernet (RJ45): 11.6 × 8.1 mm opening with the latch notch, contacts, and LEDs
  const eth = partGroup(carrier, 29, 33.3);
  const el = local(29, 33.3, refC);
  portShell(
    eth,
    el,
    { x0: 21.0, x1: 37.0, z0: 22.6, z1: 43.9, y0: 7.0, y1: 20.6 },
    [
      { x0: 23.2, x1: 34.8, y0: 10.6, y1: 18.7 },
      { x0: 26.3, x1: 31.7, y0: 8.6, y1: 10.6 },
    ],
    13,
  );
  for (let k = 0; k < 8; k++) {
    const x = 24.9 + k * 1.02;
    eth.add(el(x, x + 0.35, 33.5, 39.5, 17.4, 18.7, gold));
  }
  eth.add(el(22.0, 24.8, 43.9, 44.05, 7.6, 9.6, basic(0x22e55e)));
  eth.add(el(33.2, 36.0, 43.9, 44.05, 7.6, 9.6, basic(0xffc020)));
  regPart("eth", eth, new THREE.Vector3(0, 3.8, 0));

  regPart("pcb", carrierPcb, new THREE.Vector3(X(-30) - carrierPcb.position.x, 0.3, Z(-5)));

  /* --------------------------------------------------- Orin Nano module -- */

  const moduleLayer = regLayer("module");
  const refM = LAYERS.module.ref;
  const modulePcb = slab(
    -34.75,
    34.85,
    -36.02,
    8.98,
    12.07,
    13.07,
    new THREE.MeshStandardMaterial({
      map: modulePcbTexture(),
      roughness: 0.48,
      metalness: 0,
      envMapIntensity: 0.3,
    }),
    refM,
    0x93c5fd,
  );
  texturedTopOnly(modulePcb);
  moduleLayer.add(modulePcb);
  // gold fingers on the edge that sits in the SO-DIMM connector
  for (let i = 0; i < 44; i++) {
    const x = -32.5 + i * 1.5;
    if (Math.abs(x - 1.5) < 0.9) continue; // key notch
    moduleLayer.add(slab(x - 0.45, x + 0.45, 6.6, 8.9, 13.07, 13.12, gold, refM));
  }
  // posts for the heatsink's spring screws
  for (const [x, z] of HS_SCREWS) {
    const post = cylinder(2.35, 4.1, 16, steel);
    post.position.set(X(x), (13.07 + 2.05 - refM) * S, Z(z));
    moduleLayer.add(post);
  }

  // Orin SoC under the heatsink: package, lid, six CPU core tiles and the GPU tile
  const soc = partGroup(moduleLayer, 0.1, -17.3);
  soc.position.y = (13.07 - refM) * S;
  soc.add(
    edges(
      new THREE.Mesh(
        new THREE.BoxGeometry(4.7, 0.18, 4.7),
        new THREE.MeshStandardMaterial({ color: c(0x172a5c), roughness: 0.42 }),
      ),
      0x94a3b8,
    ).translateY(0.09),
  );
  for (const [w, d, x, z] of [
    [4.5, 0.38, 0, -2.06],
    [4.5, 0.38, 0, 2.06],
    [0.38, 3.76, -2.06, 0],
    [0.38, 3.76, 2.06, 0],
  ] as const) {
    const rim = edges(new THREE.Mesh(new THREE.BoxGeometry(w, 0.28, d), steel), 0x475569);
    rim.position.set(x, 0.24, z);
    soc.add(rim);
  }
  soc.add(
    edges(
      new THREE.Mesh(
        new THREE.BoxGeometry(3.45, 0.22, 3.45),
        new THREE.MeshPhysicalMaterial({
          color: c(0x2a3f7a),
          metalness: 0.9,
          roughness: 0.12,
          clearcoat: 1,
        }),
      ),
      0xcbd5e1,
    ).translateY(0.22),
  );
  for (let i = 0; i < 6; i++) {
    const tile = edges(
      new THREE.Mesh(
        new THREE.BoxGeometry(0.66, 0.16, 0.88),
        new THREE.MeshStandardMaterial({
          color: c(0x00ffd0),
          roughness: 0.22,
          metalness: 0.3,
          emissive: 0x00c8a0,
          emissiveIntensity: 0.55,
        }),
      ),
      0xffffff,
    );
    tile.position.set(-1.12 + (i % 3) * 0.74, 0.4, -0.58 + Math.floor(i / 3) * 1.16);
    tile.userData.kind = "core";
    tile.userData.idx = i;
    soc.add(tile);
  }
  const gpuTile = edges(
    new THREE.Mesh(
      new THREE.BoxGeometry(0.94, 0.18, 2.22),
      new THREE.MeshStandardMaterial({
        color: c(0xb8ff00),
        roughness: 0.2,
        metalness: 0.35,
        emissive: 0x80d000,
        emissiveIntensity: 0.6,
      }),
    ),
    0xffffff,
  );
  gpuTile.position.set(1.02, 0.43, 0);
  gpuTile.userData.kind = "gpu";
  soc.add(gpuTile);
  regPart("soc", soc, new THREE.Vector3(0, 0.72, 0));

  // LPDDR5: four packages either side of the SoC
  const ram = partGroup(moduleLayer, 0.1, -17.3);
  ram.position.y = (13.07 - refM) * S;
  const ramMat = new THREE.MeshStandardMaterial({
    map: ramChipTexture(),
    roughness: 0.32,
    metalness: 0.22,
  });
  // the rear pair sits at z -23.5 so it clears the heatsink's spring-screw posts
  for (const [x, z] of [
    [-17.5, -23.5],
    [-17.5, -9.5],
    [17.7, -23.5],
    [17.7, -9.5],
  ] as const) {
    const m = edges(
      new THREE.Mesh(new THREE.BoxGeometry(11 * S, 1.1 * S, 8 * S), ramMat),
      0x22d3ee,
    );
    m.position.set(X(x) - X(0.1), 0.55 * S, Z(z) - Z(-17.3));
    ram.add(m);
  }
  regPart("ram", ram, new THREE.Vector3(X(17.7) - X(0.1), 0.5, Z(-9.5) - Z(-17.3)));

  /* -------------------------------------------------------------- heatsink -- */

  const heatsinkLayer = regLayer("heatsink");
  const refH = LAYERS.heatsink.ref;
  const hsBody = new THREE.MeshPhysicalMaterial({
    color: c(0x0f1113),
    metalness: 0.35,
    roughness: 0.55,
    clearcoat: 0,
    envMapIntensity: 0.05,
    transparent: true,
    opacity: 1,
  });
  const hsCopper = new THREE.MeshPhysicalMaterial({
    color: c(0xcf733c),
    metalness: 0.9,
    roughness: 0.22,
    transparent: true,
    opacity: 1,
  });
  const hsLine = 0x3a4047;
  // copper contact block down onto the SoC lid (about 15.1), then the base plate
  heatsinkLayer.add(slab(-11, 11, -28.3, -6.3, HS.y0 - 2.0, HS.y0, hsCopper, refH));
  heatsinkLayer.add(slab(HS.x0, HS.x1, HS.z0, HS.z1, HS.y0, HS.y0 + 2.6, hsBody, refH, hsLine));
  // solid end plates front and back
  heatsinkLayer.add(
    slab(HS.x0, HS.x1, HS.z1 - 1.6, HS.z1, HS.y0 + 2.6, HS.y1, hsBody, refH, hsLine),
  );
  heatsinkLayer.add(
    slab(HS.x0, HS.x1, HS.z0, HS.z0 + 1.6, HS.y0 + 2.6, HS.y1, hsBody, refH, hsLine),
  );
  // fins run front to back; the fan pocket is cut out of the middle
  const FINS = 9;
  const pocketX = FAN.r + 1.8;
  for (let i = 0; i < FINS; i++) {
    const z = HS.z0 + 1.6 + 2.2 + i * ((HS.z1 - HS.z0 - 3.2 - 4.4) / (FINS - 1));
    heatsinkLayer.add(slab(HS.x0, HS.x1, z - 0.65, z + 0.65, HS.y0 + 2.6, FAN.y0, hsBody, refH));
    for (const [x0, x1] of [
      [HS.x0, FAN.x - pocketX],
      [FAN.x + pocketX, HS.x1],
    ] as const) {
      heatsinkLayer.add(slab(x0, x1, z - 0.65, z + 0.65, FAN.y0, HS.y1 - 1.4, hsBody, refH));
    }
  }
  // top cover with the round opening for the fan
  const cover = new THREE.Shape();
  const hw = ((HS.x1 - HS.x0) / 2) * S;
  const hd = ((HS.z1 - HS.z0) / 2) * S;
  cover.moveTo(-hw, -hd);
  cover.lineTo(hw, -hd);
  cover.lineTo(hw, hd);
  cover.lineTo(-hw, hd);
  cover.lineTo(-hw, -hd);
  const hole = new THREE.Path();
  hole.absarc(
    X(FAN.x) - X((HS.x0 + HS.x1) / 2),
    -(Z(FAN.z) - Z((HS.z0 + HS.z1) / 2)),
    (FAN.r + 0.2) * S,
    0,
    Math.PI * 2,
    true,
  );
  cover.holes.push(hole);
  const coverMesh = new THREE.Mesh(
    new THREE.ExtrudeGeometry(cover, { depth: 1.4 * S, bevelEnabled: false, curveSegments: 40 }),
    hsBody,
  );
  coverMesh.rotation.x = -Math.PI / 2;
  coverMesh.position.set(X((HS.x0 + HS.x1) / 2), (HS.y1 - 1.4 - refH) * S, Z((HS.z0 + HS.z1) / 2));
  coverMesh.castShadow = true;
  edges(coverMesh, hsLine, 0.6);
  heatsinkLayer.add(coverMesh);
  // NVIDIA mark on the top, reading along the right edge as on the kit
  const plate = new THREE.MeshBasicMaterial({
    map: heatsinkPlateTexture(),
    transparent: true,
    opacity: 1,
    depthWrite: false,
  });
  const plateMesh = new THREE.Mesh(new THREE.PlaneGeometry(22 * S, 5 * S), plate);
  plateMesh.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
  plateMesh.position.set(X(24.6), (HS.y1 - refH) * S + 0.01, Z(-17.3));
  heatsinkLayer.add(plateMesh);

  /* ------------------------------------------------------------------- fan -- */

  const fanLayer = regLayer("fan");
  const refF = LAYERS.fan.ref;
  const fan = partGroup(fanLayer, FAN.x, FAN.z);
  const fanH = (FAN.y1 - FAN.y0) * S;
  const frame = new THREE.MeshStandardMaterial({
    color: c(0x101316),
    roughness: 0.5,
    metalness: 0.2,
    envMapIntensity: 0.12,
    side: THREE.DoubleSide,
  });
  // round duct and the four struts holding the motor
  const duct = new THREE.Mesh(
    new THREE.CylinderGeometry((FAN.r + 0.2) * S, (FAN.r + 0.2) * S, fanH, 48, 1, true),
    frame,
  );
  duct.position.y = fanH / 2;
  fan.add(duct);
  for (const a of [Math.PI / 4, (3 * Math.PI) / 4]) {
    const strut = new THREE.Mesh(new THREE.BoxGeometry(2 * FAN.r * S, 0.5 * S, 1.2 * S), black);
    strut.rotation.y = a;
    strut.position.y = 0.4 * S;
    fan.add(strut);
  }
  const rotor = new THREE.Group();
  rotor.position.y = fanH * 0.55;
  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(10.8 * S, 10.8 * S, 3.4 * S, 40),
    new THREE.MeshStandardMaterial({ color: c(0x0f1113), roughness: 0.32, metalness: 0.2 }),
  );
  hub.position.y = 0.9 * S;
  rotor.add(hub);
  const hubRing = new THREE.Mesh(
    new THREE.TorusGeometry(10.8 * S, 0.12, 8, 48),
    new THREE.MeshStandardMaterial({
      color: 0x76ff00,
      roughness: 0.4,
      emissive: 0x3d8c00,
      emissiveIntensity: 0.6,
    }),
  );
  hubRing.rotation.x = Math.PI / 2;
  hubRing.position.y = 2.6 * S;
  rotor.add(hubRing);
  const blade = new THREE.MeshStandardMaterial({
    color: c(0x23282d),
    metalness: 0.05,
    roughness: 0.55,
    envMapIntensity: 0.25,
    side: THREE.DoubleSide,
  });
  const bladeGeo = fanBladeGeometry(10.5, FAN.r - 0.2);
  const BLADES = 9;
  for (let i = 0; i < BLADES; i++) {
    const b = new THREE.Mesh(bladeGeo, blade);
    b.rotation.y = (i / BLADES) * Math.PI * 2;
    rotor.add(b); // too small to cast a useful shadow, and the shadow map is not redrawn as it spins
  }
  mergeStatic(rotor);
  rotor.userData.noMerge = true;
  fan.add(rotor);
  // the four-wire lead: off the side of the heatsink, then down to the fan connector
  const fl = local(FAN.x, FAN.z, refF);
  [0x111827, 0xfacc15, 0x22c55e, 0x3b82f6].forEach((c0, i) => {
    const wire = new THREE.MeshStandardMaterial({ color: c(c0), roughness: 0.45 });
    const x = 38.4 + i * 0.6;
    const z = -27.4 + (i - 1.5) * 0.1;
    fan.add(fl(29.2, x + 0.3, z - 0.15, z + 0.15, 30.0 - i * 0.3, 30.3 - i * 0.3, wire));
    fan.add(fl(x, x + 0.3, z - 0.15, z + 0.15, 11.3, 30.3 - i * 0.3, wire));
  });
  regPart("fan", fan, new THREE.Vector3(0, fanH + 0.3, 0));

  /* ------------------------------------------------ guides while exploded -- */

  const guideMat = new THREE.LineDashedMaterial({
    color: 0x76b900,
    dashSize: 0.45,
    gapSize: 0.35,
    transparent: true,
    opacity: 0,
  });
  const guides = new THREE.Group();
  for (const [x, z] of HS_SCREWS) {
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(X(x), Y(7.0), Z(z)),
        new THREE.Vector3(X(x), Y(HS.y1) + LAYERS.fan.explode + 1, Z(z)),
      ]),
      guideMat,
    );
    line.computeLineDistances();
    guides.add(line);
  }

  // everything that is not a part: merge it per layer, and let it block the pointer
  const occluders: THREE.Mesh[] = [];
  for (const [name, group] of Object.entries({
    base,
    ssd: ssdLayer,
    carrier,
    module: moduleLayer,
    heatsink: heatsinkLayer,
  })) {
    mergeStatic(group);
    const collect = (o: THREE.Object3D) => {
      for (const ch of o.children) {
        if (ch.userData.noMerge) continue;
        if (ch instanceof THREE.Mesh) {
          ch.userData.layer = name;
          // the carrier's own connectors count as the carrier board
          if (name === "carrier") ch.userData.part = "pcb";
          occluders.push(ch);
        } else collect(ch);
      }
    };
    collect(group);
  }

  // label anchors for the components that are not monitored parts
  const statics: { id: string; obj: THREE.Object3D }[] = [];
  const marker = (id: string, layer: THREE.Group, ref: number, x: number, y: number, z: number) => {
    const o = new THREE.Object3D();
    o.position.set(X(x), (y - ref) * S, Z(z));
    layer.add(o);
    statics.push({ id, obj: o });
  };
  marker("heatsink", heatsinkLayer, refH, 0, HS.y1, -17);
  marker("module", moduleLayer, refM, -22, 13.1, 8);
  marker("csi", carrier, refC, -45, 9.4, -3);
  marker("buttons", carrier, refC, -12, 9.5, -29);
  marker("usbc", carrier, refC, 44.4, 10.3, 39);
  marker("wifi", ssdLayer, refS, 15, 2.4, -13);
  marker("slot", ssdLayer, refS, -40, 2.6, -13);

  return {
    root,
    parts,
    pickables,
    occluders,
    statics,
    layers,
    rotor,
    statusLed,
    pcbEdge,
    heatsink: { body: hsBody, copper: hsCopper, plate },
    guides,
    guideMat,
    geometry: {
      fan: { x: X(FAN.x), z: Z(FAN.z), r: FAN.r * S, top: Y(FAN.y1), explode: LAYERS.fan.explode },
      heatsink: {
        halfW: hw,
        depth: hd * 2,
        x: X((HS.x0 + HS.x1) / 2),
        z: Z((HS.z0 + HS.z1) / 2),
        mid: Y((HS.y0 + FAN.y0) / 2 + 1.3),
        explode: LAYERS.heatsink.explode,
      },
      height: Y(HS.y1),
    },
    groups: {
      base,
      carrier,
      ssd: ssdLayer,
      module: moduleLayer,
      heatsink: heatsinkLayer,
      fan: fanLayer,
    },
  };
}

/**
 * One curved, pitched fan blade from the hub (r0) to the tip (r1), in millimetres, as a thin
 * surface: it widens toward the tip, sweeps back against the rotation and its leading edge
 * sits higher than its trailing edge, like the blades on the kit's fan.
 */
function fanBladeGeometry(r0: number, r1: number) {
  const NU = 8; // root → tip
  const NV = 5; // trailing → leading edge
  const pos: number[] = [];
  const idx: number[] = [];
  for (let iu = 0; iu <= NU; iu++) {
    const u = iu / NU;
    const r = (r0 + (r1 - r0) * u) * S;
    const half = 0.2 + 0.07 * u; // angular half-width (rad): about 23° at the root, 31° at the tip
    const sweep = -0.42 * u * u; // the tip trails the root
    const lift = (1.5 - 0.6 * u) * S; // pitch: leading edge up
    for (let iv = 0; iv <= NV; iv++) {
      const v = (iv / NV) * 2 - 1;
      const a = sweep + half * v;
      const camber = (1 - v * v) * 0.35 * S;
      pos.push(Math.sin(a) * r, v * lift + camber, Math.cos(a) * r);
    }
  }
  for (let iu = 0; iu < NU; iu++) {
    for (let iv = 0; iv < NV; iv++) {
      const k = iu * (NV + 1) + iv;
      idx.push(k, k + NV + 1, k + 1, k + 1, k + NV + 1, k + NV + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

interface Hole {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/**
 * Cover a connector's front face with rectangles, leaving the holes open: the face is cut
 * into horizontal bands at every hole edge, and each band is filled where no hole spans it.
 */
function frameAround(face: { x0: number; x1: number; y0: number; y1: number }, holes: Hole[]) {
  const ys = [...new Set([face.y0, face.y1, ...holes.flatMap((h) => [h.y0, h.y1])])]
    .filter((y) => y >= face.y0 && y <= face.y1)
    .sort((a, b) => a - b);
  const out: Hole[] = [];
  for (let i = 0; i < ys.length - 1; i++) {
    const y0 = ys[i]!;
    const y1 = ys[i + 1]!;
    const cut = holes.filter((h) => h.y0 <= y0 && h.y1 >= y1).sort((a, b) => a.x0 - b.x0);
    let x = face.x0;
    for (const h of cut) {
      if (h.x0 > x) out.push({ x0: x, x1: h.x0, y0, y1 });
      x = Math.max(x, h.x1);
    }
    if (x < face.x1) out.push({ x0: x, x1: face.x1, y0, y1 });
  }
  return out;
}

/**
 * Merge the static meshes under `root` that share a material into one mesh each (and their
 * outlines into one line mesh each), with the geometry baked into `root`'s frame. Parts of
 * the model that move on their own, or are tinted on their own, opt out with
 * userData.noMerge (the whole subtree) or userData.kind (the mesh). A material used by a
 * single mesh is left alone. Draw calls, in both the colour and the shadow pass, are what
 * costs a Jetson's GPU, not triangles.
 */
function mergeStatic(root: THREE.Object3D) {
  root.updateWorldMatrix(true, true);
  const inv = root.matrixWorld.clone().invert();
  const groups = new Map<string, THREE.Mesh[]>();
  const walk = (o: THREE.Object3D) => {
    for (const ch of o.children) {
      if (ch.userData.noMerge) continue;
      if (ch instanceof THREE.Mesh) {
        if (ch.userData.kind !== undefined || Array.isArray(ch.material)) continue;
        const key = `${ch.material.id}:${ch.castShadow ? 1 : 0}${ch.receiveShadow ? 1 : 0}`;
        const list = groups.get(key);
        if (list) list.push(ch);
        else groups.set(key, [ch]);
      } else walk(ch);
    }
  };
  walk(root);

  const bake = (src: THREE.BufferGeometry, world: THREE.Matrix4, withNormals: boolean) => {
    const g = src.index ? src.toNonIndexed() : src.clone();
    g.clearGroups();
    for (const name of Object.keys(g.attributes)) {
      if (name !== "position" && (!withNormals || (name !== "normal" && name !== "uv")))
        g.deleteAttribute(name);
    }
    if (withNormals && !g.attributes.uv) {
      g.setAttribute(
        "uv",
        new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position!.count * 2), 2),
      );
    }
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, world));
    return g;
  };

  const lineGroups = new Map<THREE.Material, { lines: THREE.LineSegments[] }>();
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const first = list[0]!;
    const merged = new THREE.Mesh(
      mergeGeometries(list.map((m) => bake(m.geometry, m.matrixWorld, true))),
      first.material,
    );
    merged.castShadow = first.castShadow;
    merged.receiveShadow = first.receiveShadow;
    for (const m of list) {
      for (const ln of m.children) {
        if (!(ln instanceof THREE.LineSegments)) continue;
        const slot = lineGroups.get(ln.material as THREE.Material) ?? { lines: [] };
        slot.lines.push(ln);
        lineGroups.set(ln.material as THREE.Material, slot);
      }
      m.parent?.remove(m);
    }
    root.add(merged);
  }
  for (const [mat, { lines }] of lineGroups) {
    const merged = new THREE.LineSegments(
      mergeGeometries(lines.map((l) => bake(l.geometry, l.matrixWorld, false))),
      mat,
    );
    root.add(merged);
  }
}

/**
 * A board drawn only on its top face: every other face of the box samples one plain pixel in the
 * corner of the texture (bare mask), so silkscreen does not print through to the underside.
 */
function texturedTopOnly(m: THREE.Mesh) {
  const uv = m.geometry.getAttribute("uv");
  // BoxGeometry vertex order: +x, -x, +y (top), -y, +z, -z; four vertices each
  for (let i = 0; i < uv.count; i++) {
    if (i >= 8 && i < 12) continue;
    uv.setXY(i, 0.002, 0.002);
  }
  uv.needsUpdate = true;
}
