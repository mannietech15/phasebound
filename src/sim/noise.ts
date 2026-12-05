import { createRng } from "./rng";

/** 0 below `edge0`, 1 above `edge1`, a smooth S-curve between (edges may be reversed). */
export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Smooth random values on a grid, blended between grid points; seeded, so repeatable. */
export class ValueNoise {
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
