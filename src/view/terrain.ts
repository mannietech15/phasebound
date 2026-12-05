import * as THREE from "three";
import { LANDSCAPE as L } from "../config";
import { createRng } from "../sim/rng";

/**
 * The land around the arena: a flat apron, rolling hills, mountains to the north, east and
 * west, and a coast falling into the sea to the south (+z). Scenery only: the arena floor the
 * rules use stays flat, and the fence keeps everyone inside it.
 */
export class Terrain {
  private readonly noise: ValueNoise;

  constructor(seed: number, private readonly arenaHalfSize: number) {
    this.noise = new ValueNoise(seed);
  }

  /** 0 inside the flat apron, rising to 1 where the hills reach full height. */
  private rise(x: number, z: number): number {
    // Distance outside a square with rounded corners, matching the square arena.
    const flat = this.arenaHalfSize + L.flatMargin;
    const dx = Math.max(0, Math.abs(x) - flat);
    const dz = Math.max(0, Math.abs(z) - flat);
    return smoothstep(0, L.riseDistance, Math.hypot(dx, dz));
  }

  /** How far into the sea a point is: 0 on land, 1 out at sea. */
  seaAmount(x: number, z: number): number {
    // The coastline wanders a little so it isn't a ruler-straight line.
    const wander = (this.noise.fbm(x / 300, 7.3, 3) - 0.5) * 120;
    return smoothstep(L.coastStart, L.coastEnd, z + wander);
  }

  /** Ground height at a point (metres). */
  height(x: number, z: number): number {
    const rise = this.rise(x, z);
    if (rise === 0) return -0.05; // just under the painted arena floor
    const hills = this.noise.fbm(x / L.hillScale, z / L.hillScale, 4) * L.hillHeight;
    const r = Math.hypot(x, z);
    // Ridged noise (1 - |n|) gives sharp mountain crests instead of round lumps.
    const ridge = 1 - Math.abs(this.noise.fbm(x / L.mountainScale + 40, z / L.mountainScale - 17, 5) * 2 - 1);
    const mountains = smoothstep(L.mountainStart, L.mountainFull, r) * ridge * ridge * L.mountainHeight;
    const sea = this.seaAmount(x, z);
    return rise * (hills + mountains * (1 - sea)) * (1 - sea) - sea * L.seaDepth;
  }

  /** Steepness at a point: 0 flat, 1 vertical. */
  slope(x: number, z: number): number {
    const e = 2;
    const nx = this.height(x - e, z) - this.height(x + e, z);
    const nz = this.height(x, z - e) - this.height(x, z + e);
    const normalY = (2 * e) / Math.hypot(nx, 2 * e, nz);
    return 1 - normalY;
  }

  /** The terrain mesh, coloured by height and slope: sand, meadow, forest floor, rock, snow. */
  mesh(segments: number, detail: THREE.Texture): THREE.Mesh {
    const geometry = new THREE.PlaneGeometry(L.size, L.size, segments, segments);
    geometry.rotateX(-Math.PI / 2);
    const position = geometry.getAttribute("position");
    const colours = new Float32Array(position.count * 3);
    const colour = new THREE.Color();
    const tint = createRng(0x5eed);
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i);
      const z = position.getZ(i);
      const y = this.height(x, z);
      position.setY(i, y);
      this.groundColour(x, y, z, colour);
      colour.offsetHSL(0, 0, (tint() - 0.5) * 0.03);
      colours.set([colour.r, colour.g, colour.b], i * 3);
    }
    geometry.setAttribute("color", new THREE.BufferAttribute(colours, 3));
    geometry.computeVertexNormals();
    detail.repeat.set(L.size / 12, L.size / 12);
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, map: detail, roughness: 0.95 });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    return mesh;
  }

  private groundColour(x: number, y: number, z: number, out: THREE.Color): void {
    const slope = this.slope(x, z);
    const patch = this.noise.fbm(x / 40 + 3, z / 40 - 5, 3);
    // Meadow, varied between fresher and drier green.
    out.setRGB(0.36 + patch * 0.12, 0.44 + patch * 0.08, 0.2);
    if (y < 1.5 && this.seaAmount(x, z) > 0.05) out.setRGB(0.76, 0.69, 0.52); // beach sand
    if (y < L.waterLevel - 0.5) out.setRGB(0.55, 0.5, 0.38); // seabed
    const rock = smoothstep(L.rockSlope - 0.12, L.rockSlope + 0.08, slope) + smoothstep(60, 110, y) * 0.8;
    out.lerp(ROCK, Math.min(1, rock));
    const snow = smoothstep(L.snowLine - 15, L.snowLine + 15, y) * (1 - smoothstep(0.55, 0.75, slope));
    out.lerp(SNOW, snow);
  }
}

const ROCK = new THREE.Color(0.42, 0.4, 0.37);
const SNOW = new THREE.Color(0.92, 0.94, 0.97);

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Smooth random values on a grid, blended between grid points; seeded, so repeatable. */
class ValueNoise {
  private readonly values = new Float32Array(256);
  private readonly perm = new Uint8Array(512);

  constructor(seed: number) {
    const rng = createRng(seed ^ 0x7e44a1);
    for (let i = 0; i < 256; i++) {
      this.values[i] = rng();
      this.perm[i] = i;
    }
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const swap = this.perm[i]!;
      this.perm[i] = this.perm[j]!;
      this.perm[j] = swap;
    }
    for (let i = 0; i < 256; i++) this.perm[i + 256] = this.perm[i]!;
  }

  private at(ix: number, iz: number): number {
    return this.values[this.perm[(this.perm[ix & 255]! + iz) & 255]!]!;
  }

  /** One octave, 0 to 1. */
  sample(x: number, z: number): number {
    const ix = Math.floor(x);
    const iz = Math.floor(z);
    const fx = x - ix;
    const fz = z - iz;
    const u = fx * fx * (3 - 2 * fx);
    const v = fz * fz * (3 - 2 * fz);
    const a = this.at(ix, iz);
    const b = this.at(ix + 1, iz);
    const c = this.at(ix, iz + 1);
    const d = this.at(ix + 1, iz + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }

  /** Several octaves added together (fractal noise), still 0 to 1. */
  fbm(x: number, z: number, octaves: number): number {
    let total = 0;
    let amplitude = 0.5;
    let norm = 0;
    let frequency = 1;
    for (let o = 0; o < octaves; o++) {
      total += this.sample(x * frequency, z * frequency) * amplitude;
      norm += amplitude;
      amplitude *= 0.5;
      frequency *= 2.03;
    }
    return total / norm;
  }
}
