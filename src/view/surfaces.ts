import * as THREE from "three";
import type { TownDef } from "../maps";
import { between, pick, type Rng } from "../sim/rng";

/**
 * Surface textures for islands, painted in code (no image files, nothing to licence):
 * building walls, floors and roofs, town paving, roads and water. Wall textures are light
 * and fairly neutral, because each building's tint is multiplied over them.
 */

export interface Surface {
  readonly map: THREE.Texture;
  /** Metres of wall one copy of the texture covers, across and up. */
  readonly across: number;
  readonly up: number;
  readonly roughness: number;
  readonly metalness: number;
  /** Lit windows (glass towers): white where a window glows. */
  readonly glow?: THREE.Texture;
}

function canvas(width: number, height = width): { element: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const element = document.createElement("canvas");
  element.width = width;
  element.height = height;
  const ctx = element.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D isn't available");
  return { element, ctx };
}

function texture(element: HTMLCanvasElement, colour = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(element);
  t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

function speckle(ctx: CanvasRenderingContext2D, rng: Rng, w: number, h: number, count: number, colours: readonly string[], alpha = 0.3): void {
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = pick(rng, colours);
    ctx.globalAlpha = between(rng, alpha * 0.4, alpha);
    const s = between(rng, 1, 3);
    ctx.fillRect(rng() * w, rng() * h, s, s);
  }
  ctx.globalAlpha = 1;
}

function stains(ctx: CanvasRenderingContext2D, rng: Rng, w: number, h: number, count: number, colour: string, alpha: number): void {
  for (let i = 0; i < count; i++) {
    const x = rng() * w;
    const y = rng() * h;
    const r = between(rng, 10, 50);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, colour);
    g.addColorStop(1, "transparent");
    ctx.globalAlpha = between(rng, alpha * 0.3, alpha);
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  ctx.globalAlpha = 1;
}

/**
 * A glass curtain wall, six panes across and four storeys up per tile: a big tile, so the
 * pattern of lit rooms doesn't visibly repeat across a tower.
 */
function glass(rng: Rng): Surface {
  const panes = 6;
  const storeys = 4;
  const w = 512;
  const h = 512;
  const pw = w / panes;
  const sh = h / storeys;
  const { element, ctx } = canvas(w, h);
  const glow = canvas(w, h);
  glow.ctx.fillStyle = "#000";
  glow.ctx.fillRect(0, 0, w, h);
  for (let s = 0; s < storeys; s++) {
    const y0 = s * sh;
    const band = sh * 0.22; // the slab edge between storeys
    // Sky reflected in the panes: lighter at the top of each storey.
    const g = ctx.createLinearGradient(0, y0 + band, 0, y0 + sh);
    g.addColorStop(0, "#c8d4de");
    g.addColorStop(1, "#6f8291");
    ctx.fillStyle = g;
    ctx.fillRect(0, y0 + band, w, sh - band);
    // Lit rooms come in runs along a floor, like offices left on.
    let lit = rng() < 0.4;
    for (let p = 0; p < panes; p++) {
      if (rng() < 0.3) lit = !lit;
      const x0 = p * pw;
      if (lit) {
        glow.ctx.fillStyle = `rgb(${between(rng, 200, 255) | 0}, ${between(rng, 150, 210) | 0}, ${between(rng, 90, 140) | 0})`;
        glow.ctx.fillRect(x0 + 4, y0 + band + 3, pw - 8, sh - band - 6);
      }
      ctx.fillStyle = `rgba(255, 255, 255, ${between(rng, 0.04, 0.16)})`;
      ctx.beginPath();
      ctx.moveTo(x0 + between(rng, 5, pw * 0.4), y0 + band);
      ctx.lineTo(x0 + between(rng, pw * 0.4, pw * 0.9), y0 + band);
      ctx.lineTo(x0 + 12, y0 + sh);
      ctx.lineTo(x0, y0 + sh);
      ctx.fill();
    }
    ctx.fillStyle = "#3a4048";
    ctx.fillRect(0, y0, w, band);
    ctx.fillStyle = "#59616b";
    ctx.fillRect(0, y0 + band - 4, w, 4);
    ctx.fillRect(0, y0 + band + (sh - band) * 0.5, w, 2);
  }
  ctx.fillStyle = "#59616b";
  for (let p = 0; p <= panes; p++) ctx.fillRect(p * pw - 3, 0, 6, h);
  speckle(ctx, rng, w, h, 2000, ["#ffffff", "#2a3038"], 0.12);
  return { map: texture(element), across: 18, up: 14.4, roughness: 0.12, metalness: 0.65, glow: texture(glow.element) };
}

function brick(rng: Rng): Surface {
  const s = 256;
  const { element, ctx } = canvas(s);
  ctx.fillStyle = "#c9c1b6"; // mortar
  ctx.fillRect(0, 0, s, s);
  const rows = 16;
  const rh = s / rows;
  for (let r = 0; r < rows; r++) {
    const offset = r % 2 ? rh * 1.1 : 0;
    for (let x = -offset; x < s; x += rh * 2.2) {
      const shade = between(rng, 185, 235) | 0;
      ctx.fillStyle = `rgb(${shade}, ${(shade * 0.93) | 0}, ${(shade * 0.88) | 0})`;
      for (const o of [0, s]) ctx.fillRect(x + 1.5 + o, r * rh + 1.5, rh * 2.2 - 3, rh - 3);
    }
  }
  stains(ctx, rng, s, s, 25, "#6b625a", 0.25);
  speckle(ctx, rng, s, s, 3000, ["#5a5048", "#ffffff"]);
  return { map: texture(element), across: 2.4, up: 2.4, roughness: 0.9, metalness: 0 };
}

function concrete(rng: Rng, panels: boolean): Surface {
  const s = 256;
  const { element, ctx } = canvas(s);
  ctx.fillStyle = "#e4e1da";
  ctx.fillRect(0, 0, s, s);
  stains(ctx, rng, s, s, 40, "#b4afa6", 0.35);
  if (panels) {
    ctx.strokeStyle = "rgba(90, 86, 80, 0.5)";
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, s - 2, s - 2);
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = "rgba(70, 66, 60, 0.35)";
      ctx.beginPath();
      ctx.arc(between(rng, 10, s - 10), between(rng, 10, s - 10), 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Rain streaks.
  for (let i = 0; i < 20; i++) {
    ctx.strokeStyle = `rgba(90, 85, 78, ${between(rng, 0.04, 0.12)})`;
    ctx.lineWidth = between(rng, 2, 9);
    const x = rng() * s;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + between(rng, -3, 3), between(rng, 40, 160));
    ctx.stroke();
  }
  speckle(ctx, rng, s, s, 4000, ["#77726a", "#ffffff"]);
  return { map: texture(element), across: 3.2, up: 3.2, roughness: 0.92, metalness: 0 };
}

function sandstone(rng: Rng): Surface {
  const s = 256;
  const { element, ctx } = canvas(s);
  ctx.fillStyle = "#f0e0c8";
  ctx.fillRect(0, 0, s, s);
  stains(ctx, rng, s, s, 50, "#d8bf9c", 0.5);
  for (let i = 0; i < 40; i++) {
    ctx.strokeStyle = `rgba(150, 115, 80, ${between(rng, 0.05, 0.15)})`;
    ctx.lineWidth = 1;
    const y = rng() * s;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(s * 0.3, y + between(rng, -6, 6), s * 0.7, y + between(rng, -6, 6), s, y);
    ctx.stroke();
  }
  speckle(ctx, rng, s, s, 5000, ["#a88a64", "#ffffff"]);
  return { map: texture(element), across: 3, up: 3, roughness: 0.95, metalness: 0 };
}

function render(rng: Rng): Surface {
  const s = 256;
  const { element, ctx } = canvas(s);
  ctx.fillStyle = "#f4f1ea";
  ctx.fillRect(0, 0, s, s);
  stains(ctx, rng, s, s, 30, "#ddd6c8", 0.4);
  speckle(ctx, rng, s, s, 2000, ["#bdb5a6", "#ffffff"], 0.2);
  return { map: texture(element), across: 3, up: 3, roughness: 0.8, metalness: 0 };
}

function timber(rng: Rng): Surface {
  const s = 256;
  const { element, ctx } = canvas(s);
  ctx.fillStyle = "#e0cdb2";
  ctx.fillRect(0, 0, s, s);
  const boards = 8;
  for (let b = 0; b < boards; b++) {
    const x = (b * s) / boards;
    ctx.fillStyle = `rgba(${between(rng, 60, 110) | 0}, ${between(rng, 40, 70) | 0}, 20, ${between(rng, 0.05, 0.2)})`;
    ctx.fillRect(x, 0, s / boards, s);
    for (let g = 0; g < 8; g++) {
      ctx.strokeStyle = `rgba(80, 55, 30, ${between(rng, 0.08, 0.2)})`;
      ctx.lineWidth = between(rng, 0.5, 1.5);
      const gx = x + rng() * (s / boards);
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.bezierCurveTo(gx + between(rng, -3, 3), s * 0.3, gx + between(rng, -3, 3), s * 0.7, gx, s);
      ctx.stroke();
    }
    ctx.fillStyle = "rgba(40, 25, 12, 0.7)";
    ctx.fillRect(x, 0, 2, s);
  }
  speckle(ctx, rng, s, s, 1500, ["#3a2614", "#ffffff"]);
  return { map: texture(element), across: 2, up: 2, roughness: 0.85, metalness: 0 };
}

function corrugated(rng: Rng): Surface {
  const w = 256;
  const h = 64;
  const { element, ctx } = canvas(w, h);
  for (let x = 0; x < w; x++) {
    const v = 200 + Math.sin((x / w) * Math.PI * 2 * 16) * 40;
    ctx.fillStyle = `rgb(${v | 0}, ${v | 0}, ${v | 0})`;
    ctx.fillRect(x, 0, 1, h);
  }
  stains(ctx, rng, w, h, 14, "#8a5a3a", 0.25); // rust
  speckle(ctx, rng, w, h, 800, ["#55504a", "#ffffff"], 0.2);
  return { map: texture(element), across: 3, up: 3, roughness: 0.55, metalness: 0.45 };
}

function rubble(rng: Rng): Surface {
  const s = 256;
  const { element, ctx } = canvas(s);
  ctx.fillStyle = "#8f8a82";
  ctx.fillRect(0, 0, s, s);
  for (let r = 0; r < 7; r++) {
    let x = -between(rng, 0, 40);
    while (x < s) {
      const bw = between(rng, 30, 70);
      const shade = between(rng, 170, 225) | 0;
      ctx.fillStyle = `rgb(${shade}, ${shade - 4}, ${shade - 12})`;
      for (const o of [0, -s, s]) {
        ctx.beginPath();
        ctx.roundRect(x + 2 + o, (r * s) / 7 + 2, bw - 4, s / 7 - 4, 6);
        ctx.fill();
      }
      x += bw;
    }
  }
  stains(ctx, rng, s, s, 40, "#5d6a3a", 0.3);
  speckle(ctx, rng, s, s, 5000, ["#3e3c38", "#ffffff"]);
  return { map: texture(element), across: 2.6, up: 2.6, roughness: 0.95, metalness: 0 };
}

function floorTiles(rng: Rng): Surface {
  const s = 256;
  const { element, ctx } = canvas(s);
  const n = 4;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const shade = between(rng, 150, 175) | 0;
      ctx.fillStyle = `rgb(${shade}, ${shade - 3}, ${shade - 8})`;
      ctx.fillRect((i * s) / n, (j * s) / n, s / n, s / n);
    }
  }
  ctx.strokeStyle = "rgba(60, 55, 50, 0.6)";
  ctx.lineWidth = 2;
  for (let i = 0; i <= n; i++) {
    ctx.beginPath();
    ctx.moveTo((i * s) / n, 0);
    ctx.lineTo((i * s) / n, s);
    ctx.moveTo(0, (i * s) / n);
    ctx.lineTo(s, (i * s) / n);
    ctx.stroke();
  }
  stains(ctx, rng, s, s, 20, "#5a5048", 0.25);
  speckle(ctx, rng, s, s, 2000, ["#3a3530", "#ffffff"], 0.2);
  return { map: texture(element), across: 2.4, up: 2.4, roughness: 0.7, metalness: 0 };
}

function roofTiles(rng: Rng): Surface {
  const s = 256;
  const { element, ctx } = canvas(s);
  ctx.fillStyle = "#b0aaa2";
  ctx.fillRect(0, 0, s, s);
  const rows = 10;
  for (let r = 0; r < rows; r++) {
    for (let x = (r % 2) * 13 - 13; x < s; x += 26) {
      const shade = between(rng, 200, 250) | 0;
      ctx.fillStyle = `rgb(${shade}, ${shade}, ${shade})`;
      ctx.beginPath();
      ctx.roundRect(x + 1, (r * s) / rows, 24, s / rows - 2, [0, 0, 8, 8]);
      ctx.fill();
    }
  }
  speckle(ctx, rng, s, s, 2000, ["#555", "#fff"], 0.2);
  return { map: texture(element), across: 2.4, up: 2.4, roughness: 0.8, metalness: 0 };
}

function gravelRoof(rng: Rng): Surface {
  const s = 256;
  const { element, ctx } = canvas(s);
  ctx.fillStyle = "#9a968e";
  ctx.fillRect(0, 0, s, s);
  stains(ctx, rng, s, s, 30, "#6a665e", 0.35);
  speckle(ctx, rng, s, s, 9000, ["#5a564e", "#d0ccc2", "#7a766e"], 0.5);
  return { map: texture(element), across: 4, up: 4, roughness: 1, metalness: 0 };
}

/** Every wall finish, by the `look` name the island gives each box. */
export function buildingSurfaces(rng: Rng): Map<string, Surface> {
  return new Map<string, Surface>([
    ["glass", glass(rng)],
    ["brick", brick(rng)],
    ["concrete", concrete(rng, true)],
    ["plaster", concrete(rng, false)],
    ["white", render(rng)],
    ["sandstone", sandstone(rng)],
    ["wood", timber(rng)],
    ["metal", corrugated(rng)],
    ["stone", rubble(rng)],
    ["floor", floorTiles(rng)],
    ["roof", roofTiles(rng)],
    ["flatroof", gravelRoof(rng)],
    ["container", corrugated(rng)],
  ]);
}

/** The ground of a town: asphalt, cobbles, packed sand, snow, black basalt or boardwalk. */
export function pavingTexture(rng: Rng, paving: TownDef["paving"]): THREE.CanvasTexture {
  const s = 256;
  const { element, ctx } = canvas(s);
  const base: Record<TownDef["paving"], string> = {
    asphalt: "#4a4b4e", cobble: "#8a8378", sand: "#d8c193", snow: "#e8eef3", basalt: "#2e2a28", deck: "#9a7a58",
  };
  ctx.fillStyle = base[paving];
  ctx.fillRect(0, 0, s, s);
  if (paving === "cobble") {
    for (let r = 0; r < 12; r++) {
      for (let x = (r % 2) * 10 - 10; x < s; x += 21) {
        const shade = between(rng, 105, 160) | 0;
        ctx.fillStyle = `rgb(${shade}, ${shade - 5}, ${shade - 14})`;
        ctx.beginPath();
        ctx.roundRect(x + 1, (r * s) / 12 + 1, 19, s / 12 - 2, 5);
        ctx.fill();
      }
    }
  } else if (paving === "deck") {
    for (let b = 0; b < 10; b++) {
      ctx.fillStyle = `rgba(${between(rng, 60, 120) | 0}, ${between(rng, 40, 80) | 0}, 30, ${between(rng, 0.1, 0.3)})`;
      ctx.fillRect(0, (b * s) / 10, s, s / 10);
      ctx.fillStyle = "rgba(30, 20, 10, 0.6)";
      ctx.fillRect(0, (b * s) / 10, s, 2);
    }
  } else {
    stains(ctx, rng, s, s, 40, paving === "snow" ? "#c8d4de" : paving === "sand" ? "#c4a774" : "#2a2a2c", 0.35);
    if (paving === "asphalt") {
      // Cracks and patches.
      for (let i = 0; i < 8; i++) {
        ctx.strokeStyle = "rgba(20, 20, 22, 0.5)";
        ctx.lineWidth = 1;
        let x = rng() * s;
        let y = rng() * s;
        ctx.beginPath();
        ctx.moveTo(x, y);
        for (let k = 0; k < 6; k++) {
          x += between(rng, -14, 14);
          y += between(rng, -14, 14);
          ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    }
  }
  speckle(ctx, rng, s, s, 6000, paving === "snow" ? ["#ffffff", "#b8c4ce"] : ["#1f1f1f", "#bbbbbb", "#777777"], 0.4);
  return texture(element);
}

/** A road: worn surface with a dashed centre line along v (v runs along the road). */
export function roadTexture(rng: Rng, dirt: boolean): THREE.CanvasTexture {
  const w = 128;
  const h = 256;
  const { element, ctx } = canvas(w, h);
  ctx.fillStyle = dirt ? "#8f7a5a" : "#3f4043";
  ctx.fillRect(0, 0, w, h);
  stains(ctx, rng, w, h, 20, dirt ? "#6e5a3e" : "#2a2a2c", 0.4);
  if (dirt) {
    // Wheel ruts.
    ctx.fillStyle = "rgba(70, 55, 35, 0.35)";
    ctx.fillRect(w * 0.22, 0, w * 0.12, h);
    ctx.fillRect(w * 0.66, 0, w * 0.12, h);
  } else {
    ctx.fillStyle = "rgba(230, 220, 190, 0.85)";
    ctx.fillRect(w / 2 - 2, 0, 4, h * 0.5);
    ctx.fillStyle = "rgba(230, 230, 230, 0.6)";
    ctx.fillRect(4, 0, 3, h);
    ctx.fillRect(w - 7, 0, 3, h);
  }
  speckle(ctx, rng, w, h, 3000, ["#222", "#aaa"], 0.35);
  return texture(element);
}

/** Ripples for water (a normal map), or glowing cracks for a lava sea. */
export function waterNormalTexture(rng: Rng): THREE.CanvasTexture {
  const s = 256;
  const heights = new Float32Array(s * s);
  // Sum of a few wavy bands at random angles, seamless because every wave fits the tile.
  const waves = Array.from({ length: 7 }, () => ({
    kx: Math.round(between(rng, -5, 5)), kz: Math.round(between(rng, 1, 6)), phase: rng() * Math.PI * 2, amp: between(rng, 0.3, 1),
  }));
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      let h = 0;
      for (const w of waves) h += Math.sin(((w.kx * x + w.kz * y) / s) * Math.PI * 2 + w.phase) * w.amp;
      heights[y * s + x] = h;
    }
  }
  const { element, ctx } = canvas(s);
  const image = ctx.createImageData(s, s);
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const dx = heights[y * s + ((x + 1) % s)]! - heights[y * s + ((x - 1 + s) % s)]!;
      const dy = heights[((y + 1) % s) * s + x]! - heights[((y - 1 + s) % s) * s + x]!;
      const len = Math.hypot(dx, dy, 4);
      const i = (y * s + x) * 4;
      image.data[i] = ((-dx / len) * 0.5 + 0.5) * 255;
      image.data[i + 1] = ((-dy / len) * 0.5 + 0.5) * 255;
      image.data[i + 2] = ((4 / len) * 0.5 + 0.5) * 255;
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return texture(element, false);
}

export function lavaTexture(rng: Rng): THREE.CanvasTexture {
  const s = 256;
  const { element, ctx } = canvas(s);
  ctx.fillStyle = "#3a0c04";
  ctx.fillRect(0, 0, s, s);
  stains(ctx, rng, s, s, 60, "#ff7a1a", 0.6);
  stains(ctx, rng, s, s, 30, "#ffd060", 0.5);
  for (let i = 0; i < 30; i++) {
    ctx.strokeStyle = `rgba(255, ${between(rng, 120, 220) | 0}, 40, ${between(rng, 0.3, 0.8)})`;
    ctx.lineWidth = between(rng, 1, 4);
    let x = rng() * s;
    let y = rng() * s;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let k = 0; k < 5; k++) {
      x += between(rng, -30, 30);
      y += between(rng, -30, 30);
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  return texture(element);
}

/** A soft round dot for snow, ash and dust. */
export function dotTexture(): THREE.CanvasTexture {
  const s = 64;
  const { element, ctx } = canvas(s);
  const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.4, "rgba(255,255,255,0.6)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  const t = new THREE.CanvasTexture(element);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * White at the bottom fading to black at the top, as an alpha map: light beams and the zone
 * wall are strong at the ground and fade out into the sky. `solid` is the share that stays full.
 */
export function verticalFadeTexture(solid = 0): THREE.CanvasTexture {
  const { element, ctx } = canvas(4, 256);
  // Canvas y runs down while texture v runs up, so the canvas bottom is the foot.
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, "#000");
  g.addColorStop(Math.max(0, 1 - solid), "#fff");
  g.addColorStop(1, "#fff");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 4, 256);
  return new THREE.CanvasTexture(element);
}
