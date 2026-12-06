import * as THREE from "three";
import type { MapDef } from "../maps";
import { groundHeight, islandFor } from "../sim/island";
import { thumbnailColour } from "./terrain";

const colour = new THREE.Color();

/**
 * Draws an island seen from straight above into a canvas: sea, beaches, land shaded by height,
 * and every building as a dark block. It's drawn from the island's real layout, so the picture
 * in the lobby is the island you land on.
 */
export function drawIslandMap(canvas: HTMLCanvasElement, def: MapDef, labels = false): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const island = islandFor(def);
  const size = canvas.width;
  const reach = def.island.radius * 1.25;
  const metresPerPixel = (reach * 2) / size;
  const image = ctx.createImageData(size, size);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const x = -reach + (px + 0.5) * metresPerPixel;
      const z = -reach + (py + 0.5) * metresPerPixel;
      const h = groundHeight(island.ground, x, z);
      thumbnailColour(def, h, colour);
      // Light from the north-west, so hills read as hills.
      const shade = (h - groundHeight(island.ground, x - metresPerPixel, z - metresPerPixel)) * 0.12;
      colour.offsetHSL(0, 0, Math.max(-0.12, Math.min(0.12, shade)));
      const i = (py * size + px) * 4;
      image.data[i] = colour.r * 255;
      image.data[i + 1] = colour.g * 255;
      image.data[i + 2] = colour.b * 255;
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  const toPx = (metres: number): number => (metres + reach) / metresPerPixel;
  ctx.fillStyle = "rgba(20, 14, 16, 0.85)";
  for (const plan of island.buildings) {
    ctx.save();
    ctx.translate(toPx(plan.x), toPx(plan.z));
    ctx.rotate(-plan.angle);
    const w = Math.max(1, plan.width / metresPerPixel);
    const d = Math.max(1, plan.depth / metresPerPixel);
    ctx.fillRect(-w / 2, -d / 2, w, d);
    ctx.restore();
  }
  if (labels) drawTownLabels(ctx, def, toPx, size);
}

/** Each town's name beside a red marker, with a dark outline so it reads on any ground. */
function drawTownLabels(ctx: CanvasRenderingContext2D, def: MapDef, toPx: (m: number) => number, size: number): void {
  const fontSize = Math.round(size / 30);
  ctx.font = `700 ${fontSize}px "JetBrains Mono", Consolas, monospace`;
  ctx.textBaseline = "middle";
  for (const town of def.towns) {
    const x = toPx(town.x);
    const y = toPx(town.z);
    // A diamond marker, like a waypoint.
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = "#ff3b50";
    ctx.strokeStyle = "rgba(10, 4, 6, 0.9)";
    ctx.lineWidth = 2;
    const m = fontSize * 0.42;
    ctx.fillRect(-m, -m, m * 2, m * 2);
    ctx.strokeRect(-m, -m, m * 2, m * 2);
    ctx.restore();
    const name = town.name.toUpperCase();
    const width = ctx.measureText(name).width;
    // Keep the label inside the picture: flip it to the marker's left near the right edge.
    const left = x + fontSize * 0.9 + width > size - 4 ? x - fontSize * 0.9 - width : x + fontSize * 0.9;
    ctx.lineWidth = 4;
    ctx.strokeStyle = "rgba(10, 4, 6, 0.85)";
    ctx.strokeText(name, left, y);
    ctx.fillStyle = "#f1e9ea";
    ctx.fillText(name, left, y);
  }
}
