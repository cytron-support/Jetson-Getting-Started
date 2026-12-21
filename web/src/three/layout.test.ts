import { describe, expect, it } from "vitest";
import { framing, freeArea, layoutLabels, type Rect } from "./layout";

const stage = { w: 1200, h: 800 };
const strip: Rect = { x: 16, y: 16, w: 600, h: 64 };
const panel: Rect = { x: 844, y: 16, w: 340, h: 700 };
const bar: Rect = { x: 300, y: 730, w: 560, h: 54 };

const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

describe("freeArea", () => {
  it("is the whole stage with no panels", () => {
    expect(freeArea(stage, [])).toEqual({ x: 0, y: 0, w: 1200, h: 800 });
  });

  it("pushes in the edge each docked panel is nearest", () => {
    expect(freeArea(stage, [strip, panel, bar])).toEqual({ x: 0, y: 80, w: 844, h: 650 });
  });

  it("ignores hidden panels", () => {
    expect(freeArea(stage, [{ x: 10, y: 10, w: 0, h: 0 }])).toEqual({
      x: 0,
      y: 0,
      w: 1200,
      h: 800,
    });
  });

  it("treats a strip in the top-left corner as a top bar, not a left one", () => {
    // 16 px from both edges: it must not eat the left side and cancel the right panel
    const free = freeArea(stage, [{ x: 16, y: 16, w: 600, h: 92 }, panel]);
    expect(free).toEqual({ x: 0, y: 108, w: 844, h: 692 });
  });

  it("never squeezes the board below half the stage", () => {
    const huge: Rect = { x: 300, y: 0, w: 900, h: 800 };
    const free = freeArea(stage, [huge]);
    expect(free.w).toBe(1200);
  });
});

describe("framing", () => {
  it("centres the picture on the free area", () => {
    const f = framing(stage, { x: 0, y: 80, w: 844, h: 650 });
    expect(f.offsetX).toBe(600 - 422);
    expect(f.offsetY).toBe(400 - 405);
    expect(f.zoom).toBeGreaterThanOrEqual(0.7);
    expect(f.zoom).toBeLessThanOrEqual(1);
  });

  it("leaves a clear stage alone", () => {
    expect(framing(stage, { x: 0, y: 0, ...stage })).toEqual({ offsetX: 0, offsetY: 0, zoom: 1 });
  });
});

describe("layoutLabels", () => {
  const bounds: Rect = { x: 8, y: 8, w: 1184, h: 784 };
  const label = (key: string, ax: number, ay: number, ox = 60, oy = -30) => ({
    key,
    ax,
    ay,
    ox,
    oy,
    w: 90,
    h: 24,
  });

  it("places a label at its preferred offset when there is room", () => {
    const [out] = layoutLabels([label("soc", 400, 400)], bounds, []);
    expect(out).toMatchObject({ key: "soc", lx: 460, ly: 370 });
  });

  it("drops labels whose part is under a panel", () => {
    const out = layoutLabels([label("ssd", 900, 300), label("soc", 400, 400)], bounds, [panel]);
    expect(out.map((o) => o.key)).toEqual(["soc"]);
  });

  it("moves labels out from under panels and keeps them inside the stage", () => {
    const out = layoutLabels([label("dp", 780, 300, 120, 0)], bounds, [panel]);
    expect(out).toHaveLength(1);
    const o = out[0]!;
    const box = { x: o.lx - 45, y: o.ly - 12, w: 90, h: 24 };
    expect(overlaps(box, panel)).toBe(false);
    expect(box.x).toBeGreaterThanOrEqual(bounds.x);
  });

  it("separates labels that would sit on top of each other", () => {
    const out = layoutLabels(
      [label("a", 400, 400), label("b", 405, 402), label("c", 410, 398)],
      bounds,
      [],
    );
    const boxes = out.map((o) => ({ x: o.lx - 45, y: o.ly - 12, w: 90, h: 24 }));
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) expect(overlaps(boxes[i]!, boxes[j]!)).toBe(false);
  });

  it("hides labels whose part is off the stage", () => {
    const out = layoutLabels([label("fan", 1400, 300), label("soc", 400, 400)], bounds, []);
    expect(out.map((o) => o.key)).toEqual(["soc"]);
  });

  it("clamps labels to the bounds", () => {
    const [o] = layoutLabels([label("usb", 30, 30, -80, -40)], bounds, []);
    expect(o!.lx).toBeGreaterThanOrEqual(8 + 45);
    expect(o!.ly).toBeGreaterThanOrEqual(8 + 12);
  });
});
