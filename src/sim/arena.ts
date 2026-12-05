import * as C from "../config";
import { between, type Rng } from "./rng";

/** What a solid box is made of. The rules don't care; the view picks a material from it. */
export type BoxKind = "crate" | "stone" | "ward" | "fence";

/**
 * A solid box standing on the ground, turned by `angle` around the vertical axis.
 * Pure data: the physics makes it solid and the view draws it.
 */
export interface BoxSpec {
  readonly x: number;
  readonly z: number;
  readonly halfWidth: number;
  readonly halfDepth: number;
  readonly height: number;
  readonly angle: number;
  readonly kind: BoxKind;
  /** Picks between material variants in the view (crates come in a few colours). */
  readonly variant: number;
}

/** The map for one match. The same seed always gives the same layout. */
export interface ArenaLayout {
  readonly halfSize: number;
  readonly boxes: readonly BoxSpec[];
}

export const CRATE_VARIANTS = 3;

export function generateArena(rng: Rng): ArenaLayout {
  const boxes: BoxSpec[] = [];
  for (let i = 0; i < C.COVER_COUNT; i++) {
    const x = between(rng, -C.COVER_SPREAD, C.COVER_SPREAD);
    const z = between(rng, -C.COVER_SPREAD, C.COVER_SPREAD);
    if (Math.hypot(x, z) < C.COVER_CLEAR_CENTRE) continue; // keep the centre open for the final fight
    if (rng() < C.CRATE_SHARE) {
      const size = between(rng, 0.9, 1.7);
      boxes.push({
        x, z, halfWidth: size, halfDepth: size, angle: rng() * Math.PI,
        height: between(rng, 1.6, 2.8), kind: "crate",
        variant: Math.floor(rng() * CRATE_VARIANTS),
      });
    } else {
      // Ruined stone walls: long and low, good cover to fight around.
      boxes.push({
        x, z, halfWidth: between(rng, 3, 6), halfDepth: 0.5, angle: rng() * Math.PI,
        height: between(rng, 1.8, 3.2), kind: "stone", variant: 0,
      });
    }
  }
  // The fence around the arena keeps everyone inside.
  const h = C.ARENA_HALF_SIZE;
  const fence = (x: number, z: number, halfWidth: number, halfDepth: number): BoxSpec => ({
    x, z, halfWidth, halfDepth, angle: 0, height: C.FENCE_HEIGHT, kind: "fence", variant: 0,
  });
  boxes.push(fence(0, h, h, 0.3), fence(0, -h, h, 0.3), fence(h, 0, 0.3, h), fence(-h, 0, 0.3, h));
  return { halfSize: h, boxes };
}

/**
 * Moves a circle at (x, z) out of a box, in 2D. Used when a box appears on top of a fighter
 * (Nyra's wall): the physics stops fighters walking into walls, but not walls into fighters.
 * Returns the new position, or null if the circle wasn't touching the box.
 */
export function pushCircleOutOfBox(
  x: number, z: number, radius: number, box: BoxSpec,
): { x: number; z: number } | null {
  const cos = Math.cos(box.angle);
  const sin = Math.sin(box.angle);
  const dx = x - box.x;
  const dz = z - box.z;
  // Into the box's own frame, where it is an axis-aligned rectangle.
  let lx = cos * dx - sin * dz;
  let lz = sin * dx + cos * dz;
  const ox = lx - Math.max(-box.halfWidth, Math.min(box.halfWidth, lx));
  const oz = lz - Math.max(-box.halfDepth, Math.min(box.halfDepth, lz));
  const distSq = ox * ox + oz * oz;
  if (distSq >= radius * radius) return null;
  if (distSq > 1e-8) {
    const dist = Math.sqrt(distSq);
    lx += (ox / dist) * (radius - dist);
    lz += (oz / dist) * (radius - dist);
  } else {
    // The centre is inside the box: leave by the nearest side.
    const pushX = box.halfWidth - Math.abs(lx) + radius;
    const pushZ = box.halfDepth - Math.abs(lz) + radius;
    if (pushX < pushZ) lx += Math.sign(lx || 1) * pushX;
    else lz += Math.sign(lz || 1) * pushZ;
  }
  return { x: box.x + cos * lx + sin * lz, z: box.z - sin * lx + cos * lz };
}
