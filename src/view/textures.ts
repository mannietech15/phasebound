import * as THREE from "three";
import type { BoxSpec } from "../sim/arena";
import { between, pick, type Rng } from "../sim/rng";

/**
 * Textures painted in code on a canvas. No image files are downloaded (and none need a
 * licence): every grain of wood and patch of dirt comes from a seeded random sequence.
 */

function canvas(size: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const element = document.createElement("canvas");
  element.width = size;
  element.height = size;
  const ctx = element.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D isn't available");
  return { canvas: element, ctx };
}

function finish(element: HTMLCanvasElement, repeat: boolean): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(element);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  if (repeat) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

/** Soft round blobs of colour: the basic brush for natural surfaces. */
function blotches(ctx: CanvasRenderingContext2D, rng: Rng, size: number, count: number,
  colours: readonly string[], radius: [number, number], alpha: [number, number]): void {
  for (let i = 0; i < count; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = between(rng, radius[0], radius[1]);
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, r);
    const colour = pick(rng, colours);
    gradient.addColorStop(0, colour);
    gradient.addColorStop(1, "transparent");
    ctx.globalAlpha = between(rng, alpha[0], alpha[1]);
    ctx.fillStyle = gradient;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  ctx.globalAlpha = 1;
}

/** Fine speckle, so close-up surfaces don't look like flat paint. */
function speckle(ctx: CanvasRenderingContext2D, rng: Rng, size: number, count: number, colours: readonly string[]): void {
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = pick(rng, colours);
    ctx.globalAlpha = between(rng, 0.15, 0.5);
    const s = between(rng, 1, 3);
    ctx.fillRect(rng() * size, rng() * size, s, s);
  }
  ctx.globalAlpha = 1;
}

/**
 * The arena floor as one painted image: meadow grass, worn dirt paths between the corners
 * and the middle, and trampled earth around every piece of cover, where fights happen.
 */
export function arenaGroundTexture(rng: Rng, size: number, halfSize: number, boxes: readonly BoxSpec[]): THREE.CanvasTexture {
  const { canvas: element, ctx } = canvas(size);
  const toPx = (metres: number): number => ((metres + halfSize) / (halfSize * 2)) * size;
  const perMetre = size / (halfSize * 2);
  ctx.fillStyle = "#6f7f45";
  ctx.fillRect(0, 0, size, size);
  blotches(ctx, rng, size, 900, ["#5d6e38", "#7e8c4d", "#687a3f", "#8a8a52", "#55673a"], [perMetre * 1, perMetre * 6], [0.25, 0.6]);
  blotches(ctx, rng, size, 160, ["#8d7a52", "#7a6a48"], [perMetre * 1, perMetre * 3], [0.15, 0.35]);

  // Paths: soft-edged strokes of dirt, drawn wide and blurred, then narrower and sharper.
  const dirt = ["#8c7350", "#7d6646", "#97805a"];
  const path = (points: [number, number][], width: number): void => {
    for (const [blur, scale, alpha] of [[perMetre * 1.5, 1.6, 0.5], [perMetre * 0.4, 1, 0.85]] as const) {
      ctx.filter = `blur(${blur}px)`;
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = pick(rng, dirt);
      ctx.lineWidth = width * perMetre * scale;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      points.forEach(([x, z], i) => (i === 0 ? ctx.moveTo(toPx(x), toPx(z)) : ctx.lineTo(toPx(x), toPx(z))));
      ctx.stroke();
    }
    ctx.filter = "none";
    ctx.globalAlpha = 1;
  };
  const wobble = (): number => between(rng, -8, 8);
  for (const [cx, cz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
    const far = halfSize * 0.95;
    path([[cx * far, cz * far], [cx * far * 0.55 + wobble(), cz * far * 0.5 + wobble()], [cx * 6, cz * 4], [0, 0]], 2.4);
  }
  path([[-halfSize, wobble()], [-halfSize * 0.4, wobble()], [halfSize * 0.3, wobble()], [halfSize, wobble()]], 1.8);

  // Trampled earth around cover.
  for (const box of boxes) {
    if (box.kind === "fence") continue;
    const r = (Math.max(box.halfWidth, box.halfDepth) + 1.5) * perMetre;
    const x = toPx(box.x);
    const y = toPx(box.z);
    const gradient = ctx.createRadialGradient(x, y, r * 0.3, x, y, r);
    gradient.addColorStop(0, "rgba(124, 104, 72, 0.75)");
    gradient.addColorStop(1, "rgba(124, 104, 72, 0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  speckle(ctx, rng, size, size * 40, ["#3e4a26", "#9a9a66", "#6b5a3e", "#4f5e30"]);
  return finish(element, false);
}

/** A small repeating grass-and-earth texture for the land outside the arena. */
export function terrainDetailTexture(rng: Rng): THREE.CanvasTexture {
  const size = 256;
  const { canvas: element, ctx } = canvas(size);
  ctx.fillStyle = "#808080";
  ctx.fillRect(0, 0, size, size);
  blotches(ctx, rng, size, 140, ["#6a6a6a", "#999999", "#8a8a8a", "#727272"], [6, 24], [0.3, 0.6]);
  speckle(ctx, rng, size, 5000, ["#555555", "#aaaaaa"]);
  // Grey, so the terrain's own vertex colours show through: it only adds light and dark.
  const texture = finish(element, true);
  texture.colorSpace = THREE.NoColorSpace;
  return texture;
}

/** Wooden crate: planks with dark gaps, a frame round the edge, and nail heads. */
export function crateTexture(rng: Rng, tint: string): THREE.CanvasTexture {
  const size = 256;
  const { canvas: element, ctx } = canvas(size);
  ctx.fillStyle = tint;
  ctx.fillRect(0, 0, size, size);
  const planks = 5;
  for (let i = 0; i < planks; i++) {
    const y = (i * size) / planks;
    ctx.fillStyle = `rgba(${between(rng, 0, 40) | 0}, ${between(rng, 0, 25) | 0}, 0, ${between(rng, 0.05, 0.2)})`;
    ctx.fillRect(0, y, size, size / planks);
    // Grain: long thin streaks along the plank.
    for (let g = 0; g < 18; g++) {
      ctx.strokeStyle = `rgba(40, 25, 10, ${between(rng, 0.08, 0.25)})`;
      ctx.lineWidth = between(rng, 0.5, 1.6);
      const gy = y + rng() * (size / planks);
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.bezierCurveTo(size * 0.3, gy + between(rng, -3, 3), size * 0.7, gy + between(rng, -3, 3), size, gy);
      ctx.stroke();
    }
    ctx.fillStyle = "rgba(25, 15, 8, 0.75)";
    ctx.fillRect(0, y, size, 2.5);
  }
  // Frame and a diagonal brace.
  ctx.strokeStyle = "rgba(45, 28, 14, 0.9)";
  ctx.lineWidth = 18;
  ctx.strokeRect(9, 9, size - 18, size - 18);
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.moveTo(18, size - 18);
  ctx.lineTo(size - 18, 18);
  ctx.stroke();
  ctx.fillStyle = "#c8c2b0";
  for (const [x, y] of [[9, 9], [size - 9, 9], [9, size - 9], [size - 9, size - 9]]) {
    ctx.beginPath();
    ctx.arc(x!, y!, 3, 0, Math.PI * 2);
    ctx.fill();
  }
  speckle(ctx, rng, size, 1500, ["#2a1a0c", "#a08060"]);
  return finish(element, false);
}

/** Dry-stone wall: irregular blocks in rows, with dark mortar lines. Repeats every 2 m. */
export function stoneTexture(rng: Rng): THREE.CanvasTexture {
  const size = 512;
  const { canvas: element, ctx } = canvas(size);
  ctx.fillStyle = "#4a4740";
  ctx.fillRect(0, 0, size, size);
  const rows = 6;
  const rowHeight = size / rows;
  for (let r = 0; r < rows; r++) {
    let x = -between(rng, 0, 60);
    while (x < size) {
      const w = between(rng, 60, 130);
      const shade = between(rng, 118, 165) | 0;
      ctx.fillStyle = `rgb(${shade}, ${shade - 4}, ${shade - 12})`;
      const inset = 3;
      // Wrapped copies keep the texture seamless left to right.
      for (const offset of [0, -size, size]) {
        ctx.beginPath();
        ctx.roundRect(x + inset + offset, r * rowHeight + inset, w - inset * 2, rowHeight - inset * 2, 10);
        ctx.fill();
      }
      x += w;
    }
  }
  blotches(ctx, rng, size, 120, ["#5d6a3a", "#6f6a5a", "#3c3a35"], [8, 30], [0.15, 0.35]);
  speckle(ctx, rng, size, 9000, ["#2e2c28", "#c9c4b8"]);
  return finish(element, true);
}

/** Painted house wall: plaster with weathering streaks. */
export function plasterTexture(rng: Rng): THREE.CanvasTexture {
  const size = 256;
  const { canvas: element, ctx } = canvas(size);
  ctx.fillStyle = "#e2d6bf";
  ctx.fillRect(0, 0, size, size);
  blotches(ctx, rng, size, 60, ["#cbbd9f", "#efe6d2", "#bfae8e"], [10, 40], [0.2, 0.5]);
  for (let i = 0; i < 25; i++) {
    ctx.strokeStyle = `rgba(110, 95, 70, ${between(rng, 0.05, 0.15)})`;
    ctx.lineWidth = between(rng, 2, 8);
    const x = rng() * size;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + between(rng, -4, 4), between(rng, 30, 120));
    ctx.stroke();
  }
  speckle(ctx, rng, size, 2500, ["#9a8a6a", "#ffffff"]);
  return finish(element, true);
}

/**
 * Makes a box's texture repeat by its real size instead of stretching: `metres` is how much
 * of the surface one copy of the texture covers.
 */
export function scaleBoxUvs(geometry: THREE.BoxGeometry, width: number, height: number, depth: number, metres: number): void {
  const uv = geometry.getAttribute("uv");
  // BoxGeometry builds its faces in this order, four corners each: +x, -x, +y, -y, +z, -z.
  const faceSize: [number, number][] = [[depth, height], [depth, height], [width, depth], [width, depth], [width, height], [width, height]];
  for (let face = 0; face < 6; face++) {
    const [u, v] = faceSize[face]!;
    for (let corner = 0; corner < 4; corner++) {
      const i = face * 4 + corner;
      uv.setXY(i, (uv.getX(i) * u) / metres, (uv.getY(i) * v) / metres);
    }
  }
  uv.needsUpdate = true;
}
