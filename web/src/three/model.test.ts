import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";

// jsdom has no 2D canvas; the textures do not matter for geometry
vi.mock("./textures", () => {
  const t = () => new THREE.Texture();
  return {
    carrierPcbTexture: t,
    heatsinkPlateTexture: t,
    modulePcbTexture: t,
    ramChipTexture: t,
    ssdTexture: t,
    wifiTexture: t,
  };
});
import { buildBoard } from "./model";

describe("buildBoard", () => {
  const board = buildBoard();
  const meshes: THREE.Mesh[] = [];
  board.root.traverse((o) => {
    if (o instanceof THREE.Mesh) meshes.push(o);
  });

  it("stays within a draw-call budget (the Jetson's GPU is shared)", () => {
    // was 322 meshes before static pieces were merged per material
    expect(meshes.length).toBeLessThan(110);
  });

  it("keeps the CPU and GPU tiles separate so they can be coloured by load", () => {
    const kinds = meshes.filter((m) => m.userData.kind !== undefined);
    expect(kinds.filter((m) => m.userData.kind === "core")).toHaveLength(6);
    expect(kinds.filter((m) => m.userData.kind === "gpu")).toHaveLength(1);
  });

  it("gives every part pickable meshes tagged with its key", () => {
    for (const key of Object.keys(board.parts)) {
      expect(board.pickables.some((m) => m.userData.part === key)).toBe(true);
    }
  });

  it("has occluders for the heatsink and the module, which are not parts", () => {
    const layers = new Set(board.occluders.map((m) => m.userData.layer));
    expect(layers.has("heatsink")).toBe(true);
    expect(layers.has("module")).toBe(true);
  });

  it("models the SSD as a full M.2 2280 card (80 mm, NVIDIA P3768 slot J11)", () => {
    const box = new THREE.Box3().setFromObject(board.parts.ssd.obj);
    const mm = (box.max.x - box.min.x) / 0.26;
    // 80 mm card plus the connector housing that holds its end
    expect(mm).toBeGreaterThan(80);
    expect(mm).toBeLessThan(86);
  });

  it("keeps the assembled kit at NVIDIA's 34.77 mm height", () => {
    const box = new THREE.Box3().setFromObject(board.root);
    expect(box.max.y / 0.26).toBeCloseTo(34.8, 0);
  });
});
