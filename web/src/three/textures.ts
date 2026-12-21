/** Procedural canvas textures for the board, ported from the original single-page dashboard. */
import * as THREE from "three";

/**
 * A canvas of w × h drawing units at `scale` pixels per unit: draw as if it were w × h, get a
 * sharper texture. Every texture is drawn at 2× or more so close-up views stay crisp.
 */
function canvas(w: number, h: number, scale = 1): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = Math.round(w * scale);
  c.height = Math.round(h * scale);
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("2D canvas unavailable");
  ctx.scale(scale, scale);
  return [c, ctx];
}

function texture(c: HTMLCanvasElement, anisotropy = 4) {
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

/**
 * Carrier board top: black solder mask with a little silkscreen. Drawn at 16 px per mm in the
 * CAD frame (see model.ts): canvas x is CAD x + 47.95, canvas y is CAD z + 36.52 (top = back).
 * Text is kept to what you can actually see around the module and ports: one name for each
 * connector, in one style, and the board number once.
 */
export function carrierPcbTexture() {
  const [c, ctx] = canvas(1000, 790, 1.6);
  const px = (x: number) => (x + 47.95) * 10;
  const py = (z: number) => (z + 36.52) * 10;
  ctx.fillStyle = "#0a0c0d";
  ctx.fillRect(0, 0, 1000, 790);
  // a few traces under the mask, running from the camera connectors towards the module
  ctx.strokeStyle = "#14181b";
  ctx.lineWidth = 3;
  for (let i = 0; i < 6; i++) {
    const z = -20 + i * 6;
    ctx.beginPath();
    ctx.moveTo(px(-40), py(z));
    ctx.lineTo(px(-36), py(z));
    ctx.lineTo(px(-33), py(z + 3));
    ctx.stroke();
  }
  // passives: two tidy rows in front of the SO-DIMM connector
  ctx.fillStyle = "#30353a";
  for (let row = 0; row < 2; row++) {
    for (let k = 0; k < 9; k++) ctx.fillRect(px(-32 + k * 2.6), py(17 + row * 2.2), 14, 8);
  }
  // mounting holes: plated rings
  for (const [x, z] of [
    [-44.1, -32.3],
    [41.8, -32.3],
    [-44.1, 25.9],
    [41.8, 25.9],
  ] as const) {
    ctx.fillStyle = "#b9a46a";
    ctx.beginPath();
    ctx.arc(px(x), py(z), 34, 0, Math.PI * 2);
    ctx.fill();
  }
  // silkscreen: one style, upper case, next to the connector it names
  ctx.fillStyle = "#cfd5db";
  ctx.font = "600 20px 'IBM Plex Mono', monospace";
  ctx.fillText("GPIO", px(41.5), py(24.5));
  ctx.fillText("FAN", px(36.6), py(-30.6));
  ctx.fillText("DC IN", px(-46), py(28.6));
  ctx.fillText("CAM0", px(-41.5), py(20.5));
  ctx.fillText("CAM1", px(-41.5), py(-5.2));
  ctx.fillStyle = "#8b939b";
  ctx.font = "18px 'IBM Plex Mono', monospace";
  ctx.fillText("P3768", px(-31), py(24.6));
  // pin-1 marker of the header
  ctx.fillStyle = "#cfd5db";
  ctx.fillRect(px(51), py(-28.6), 6, 6);
  return texture(c, 8);
}

export function modulePcbTexture() {
  const [c, ctx] = canvas(512, 330, 2);
  ctx.fillStyle = "#0c0e10";
  ctx.fillRect(0, 0, 512, 330);
  ctx.strokeStyle = "#171c20";
  ctx.lineWidth = 2;
  for (let i = 30; i < 300; i += 36) {
    ctx.beginPath();
    ctx.moveTo(10, i);
    ctx.lineTo(240, i);
    ctx.lineTo(262, i + 12);
    ctx.lineTo(502, i + 12);
    ctx.stroke();
  }
  ctx.fillStyle = "#8b939b";
  ctx.font = "600 15px 'IBM Plex Mono', monospace";
  ctx.fillText("ORIN NANO", 18, 306);
  return texture(c, 8);
}

/**
 * The SSD (J11, 2280): 80 × 22 mm at 16 px/mm. Canvas x is CAD x + 40.4 and canvas y is
 * CAD z + 1 (top = back), the same on both faces, so the label reads from below.
 */
export function ssdTexture() {
  const [c, ctx] = canvas(1280, 352);
  const px = (x: number) => (x + 40.4) * 16;
  const py = (z: number) => (z + 1) * 16;
  ctx.fillStyle = "#1747c8";
  ctx.fillRect(0, 0, 1280, 352);
  // faint traces
  ctx.strokeStyle = "#2a5fe0";
  ctx.lineWidth = 3;
  for (let i = 0; i < 14; i++) {
    ctx.beginPath();
    ctx.moveTo(px(-38), py(1.5 + i * 1.4));
    ctx.lineTo(px(-33), py(1.5 + i * 1.4));
    ctx.lineTo(px(-31), py(2.5 + i * 1.3));
    ctx.stroke();
  }
  // mounting notch at the end, where the standoff screw goes
  ctx.fillStyle = "#0b2a7a";
  ctx.beginPath();
  ctx.arc(px(39.6), py(10), 1.6 * 16, 0, Math.PI * 2);
  ctx.fill();
  // label
  ctx.fillStyle = "#f4f6fa";
  ctx.fillRect(px(20.5), py(2.5), 16.5 * 16, 15 * 16);
  ctx.fillStyle = "#0b1220";
  ctx.textBaseline = "top";
  ctx.font = "600 36px 'Inter', Arial, sans-serif";
  ctx.fillText("NVMe SSD", px(21.8), py(4.2));
  ctx.fillStyle = "#475569";
  ctx.font = "600 24px 'IBM Plex Mono', monospace";
  ctx.fillText("M.2 2280", px(21.8), py(8.6));
  return texture(c, 8);
}

/** The Wi-Fi / Bluetooth card (J10, Key E, 2230): 30 × 22 mm at 20 px/mm, canvas = CAD x, z + 24. */
export function wifiTexture() {
  const [c, ctx] = canvas(600, 440);
  ctx.fillStyle = "#0f3d22";
  ctx.fillRect(0, 0, 600, 440);
  ctx.strokeStyle = "#1b5a34";
  ctx.lineWidth = 3;
  for (let i = 0; i < 16; i++) {
    ctx.beginPath();
    ctx.moveTo(10, 20 + i * 26);
    ctx.lineTo(110, 20 + i * 26);
    ctx.lineTo(140, 40 + i * 26);
    ctx.stroke();
  }
  // gold fingers at the connector end (inside the connector on the kit)
  ctx.fillStyle = "#c9a24a";
  for (let i = 0; i < 20; i++) ctx.fillRect(4, 22 + i * 20, 22, 9);
  // mounting notch
  ctx.fillStyle = "#06180d";
  ctx.beginPath();
  ctx.arc(588, 222, 24, 0, Math.PI * 2);
  ctx.fill();
  // silkscreen
  ctx.fillStyle = "#e6efe9";
  ctx.font = "600 22px 'IBM Plex Mono', monospace";
  ctx.fillText("Wi-Fi / BT", 150, 410);
  return texture(c, 8);
}

export function ramChipTexture() {
  const [c, ctx] = canvas(256, 192, 3);
  ctx.fillStyle = "#10244d";
  ctx.fillRect(0, 0, 256, 192);
  ctx.strokeStyle = "#00b8d4";
  ctx.lineWidth = 8;
  ctx.strokeRect(5, 5, 246, 182);
  ctx.fillStyle = "#e8eef6";
  ctx.font = "600 34px 'IBM Plex Mono', monospace";
  ctx.textBaseline = "middle";
  ctx.fillText("LPDDR5", 30, 96);
  return texture(c, 8);
}

/** NVIDIA wordmark moulded into the heatsink top, as on the kit: dark on dark. */
export function heatsinkPlateTexture() {
  const [c, ctx] = canvas(512, 116, 2);
  ctx.clearRect(0, 0, 512, 116);
  ctx.fillStyle = "#2f3439";
  ctx.font = "600 84px 'Inter', Arial, sans-serif";
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.fillText("NVIDIA", 256, 62);
  return texture(c, 8);
}
