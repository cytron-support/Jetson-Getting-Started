/**
 * Pure layout maths for the Home stage, kept apart from three.js so it can be tested:
 * where the board should be centred when panels cover part of the stage, and where the
 * part labels go so they stay readable and out from under the panels.
 */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const GAP = 16;

/**
 * The largest clear area of the stage, given panels docked to its edges (stats top-left,
 * parts right, toolbar bottom).
 */
export function freeArea(stage: { w: number; h: number }, obstacles: readonly Rect[]): Rect {
  let left = 0;
  let top = 0;
  let right = stage.w;
  let bottom = stage.h;
  for (const o of obstacles) {
    if (o.w <= 0 || o.h <= 0) continue;
    const distances = {
      left: o.x,
      right: stage.w - (o.x + o.w),
      top: o.y,
      bottom: stage.h - (o.y + o.h),
    };
    // A docked panel pushes across its short side: a bar wider than it is tall (the
    // statistics strip, the toolbar) moves the top or bottom edge, a tall panel (the parts
    // list) moves the left or right one. Within that axis, the nearer edge wins.
    const side: keyof typeof distances =
      o.w >= o.h
        ? distances.top <= distances.bottom
          ? "top"
          : "bottom"
        : distances.left <= distances.right
          ? "left"
          : "right";
    if (side === "left") left = Math.max(left, o.x + o.w);
    if (side === "right") right = Math.min(right, o.x);
    if (side === "top") top = Math.max(top, o.y + o.h);
    if (side === "bottom") bottom = Math.min(bottom, o.y);
  }
  // Never squeeze the board into a sliver: keep at least half the stage each way.
  if (right - left < stage.w * 0.5) {
    left = 0;
    right = stage.w;
  }
  if (bottom - top < stage.h * 0.5) {
    top = 0;
    bottom = stage.h;
  }
  return { x: left, y: top, w: right - left, h: bottom - top };
}

/**
 * Camera view offset that moves the centre of the picture to the centre of `free`, and a
 * zoom that keeps the board inside it. Feed to PerspectiveCamera.setViewOffset / .zoom.
 */
export function framing(stage: { w: number; h: number }, free: Rect) {
  const cx = free.x + free.w / 2;
  const cy = free.y + free.h / 2;
  const fill = Math.min(free.w / stage.w, free.h / stage.h);
  return {
    offsetX: stage.w / 2 - cx,
    offsetY: stage.h / 2 - cy,
    zoom: Math.min(1, Math.max(0.7, fill * 1.08)),
  };
}

export interface LabelIn {
  key: string;
  /** Projected anchor point on screen. */
  ax: number;
  ay: number;
  /** Preferred offset from the anchor. */
  ox: number;
  oy: number;
  w: number;
  h: number;
  /** A plain label: dropped, rather than squeezed in, when it would be crowded or pushed far from its part. */
  optional?: boolean;
}

export interface LabelOut {
  key: string;
  ax: number;
  ay: number;
  /** Centre of the placed label. */
  lx: number;
  ly: number;
}

/** How far (px) a plain label may be pushed from its preferred spot before it is dropped. */
const LABEL_MAX_PUSH = 44;

const inside = (x: number, y: number, r: Rect, pad = 0) =>
  x >= r.x - pad && x <= r.x + r.w + pad && y >= r.y - pad && y <= r.y + r.h + pad;

const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

/**
 * Place labels near their anchors, inside `bounds`, not on top of each other and not under
 * any obstacle. A label whose anchor is under a panel or off the stage is dropped: the part
 * is hidden or out of view.
 */
export function layoutLabels(
  labels: readonly LabelIn[],
  bounds: Rect,
  obstacles: readonly Rect[],
): LabelOut[] {
  const placed = labels
    .filter((l) => inside(l.ax, l.ay, bounds) && !obstacles.some((o) => inside(l.ax, l.ay, o, 4)))
    .map((l) => ({
      ...l,
      px: 0,
      py: 0,
      lx: clampTo(l.ax + l.ox, bounds.x + l.w / 2, bounds.x + bounds.w - l.w / 2),
      ly: clampTo(l.ay + l.oy, bounds.y + l.h / 2, bounds.y + bounds.h - l.h / 2),
    }));

  for (const p of placed) {
    p.px = p.lx;
    p.py = p.ly;
  }

  const box = (p: (typeof placed)[number]): Rect => ({
    x: p.lx - p.w / 2,
    y: p.ly - p.h / 2,
    w: p.w,
    h: p.h,
  });

  for (let pass = 0; pass < 10; pass++) {
    let moved = false;
    // out from under panels: move vertically to the nearer free edge of the panel
    for (const p of placed) {
      for (const o of obstacles) {
        if (!overlaps(box(p), o)) continue;
        const up = o.y - p.h / 2 - 4;
        const down = o.y + o.h + p.h / 2 + 4;
        const left = o.x - p.w / 2 - 4;
        const right = o.x + o.w + p.w / 2 + 4;
        const options = [
          { x: p.lx, y: up },
          { x: p.lx, y: down },
          { x: left, y: p.ly },
          { x: right, y: p.ly },
        ].filter(
          (c) =>
            c.y - p.h / 2 >= bounds.y &&
            c.y + p.h / 2 <= bounds.y + bounds.h &&
            c.x - p.w / 2 >= bounds.x &&
            c.x + p.w / 2 <= bounds.x + bounds.w,
        );
        const best = options.sort(
          (a, b) => Math.hypot(a.x - p.lx, a.y - p.ly) - Math.hypot(b.x - p.lx, b.y - p.ly),
        )[0];
        if (best) {
          p.lx = best.x;
          p.ly = best.y;
          moved = true;
        }
      }
    }
    // apart from each other: push overlapping pairs vertically
    for (let i = 0; i < placed.length; i++) {
      for (let j = i + 1; j < placed.length; j++) {
        const a = placed[i]!;
        const b = placed[j]!;
        const minW = (a.w + b.w) / 2 + 6;
        const minH = (a.h + b.h) / 2 + 4;
        const dx = Math.abs(a.lx - b.lx);
        const dy = Math.abs(a.ly - b.ly);
        if (dx < minW && dy < minH) {
          const push = (minH - dy) / 2 + 0.5;
          if (a.ly <= b.ly) {
            a.ly -= push;
            b.ly += push;
          } else {
            a.ly += push;
            b.ly -= push;
          }
          moved = true;
        }
      }
    }
    for (const p of placed) {
      p.ly = clampTo(p.ly, bounds.y + p.h / 2, bounds.y + bounds.h - p.h / 2);
      p.lx = clampTo(p.lx, bounds.x + p.w / 2, bounds.x + bounds.w - p.w / 2);
    }
    if (!moved) break;
  }

  // Anything still under a panel after the passes is hidden rather than shown unreadable.
  const visible = placed.filter((p) => !obstacles.some((o) => overlaps(box(p), o)));

  // Keep the monitored parts; a plain label stays only if it was not pushed far from where it
  // wanted to be and does not crowd a label already kept.
  const kept: typeof placed = [];
  for (const p of [...visible.filter((v) => !v.optional), ...visible.filter((v) => v.optional)]) {
    if (p.optional) {
      const pushed = Math.hypot(p.lx - p.px, p.ly - p.py);
      const b = box(p);
      const crowded = kept.some((k) =>
        overlaps({ x: b.x - 6, y: b.y - 6, w: b.w + 12, h: b.h + 12 }, box(k)),
      );
      if (pushed > LABEL_MAX_PUSH || crowded) continue;
    }
    kept.push(p);
  }
  return visible
    .filter((p) => kept.includes(p))
    .map(({ key, ax, ay, lx, ly }) => ({ key, ax, ay, lx, ly }));
}

function clampTo(v: number, lo: number, hi: number) {
  return lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v));
}
