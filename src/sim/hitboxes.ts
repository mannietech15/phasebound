import type { Vector3 } from "three";
import { HITBOX } from "../config";

export type HitZone = "head" | "torso" | "legs";

/** An upright cylinder around the fighter's vertical axis, between two heights above the feet. */
interface Cylinder {
  readonly zone: HitZone;
  readonly bottom: number;
  readonly top: number;
  readonly radius: number;
}

/**
 * The hitboxes of a standing fighter. They come from the rules, not from the animated model,
 * so the sim (and later the server) sees exactly what decides a hit. Stacked on top of each
 * other they fill the same cylinder the game has always used, so P0 keeps the game's feel.
 * P2 replaces them with human-shaped capsules (docs/04-architecture.md).
 */
const CYLINDERS: readonly Cylinder[] = [
  { zone: "head", bottom: HITBOX.headBottom, top: HITBOX.top, radius: HITBOX.radius },
  { zone: "torso", bottom: HITBOX.torsoBottom, top: HITBOX.headBottom, radius: HITBOX.radius },
  { zone: "legs", bottom: 0, top: HITBOX.torsoBottom, radius: HITBOX.radius },
];

/**
 * Where along the segment from `from` to `to` (0 to 1) it first enters one of the hitboxes of
 * the fighter standing at `feet`, and which one. Null if it misses them all.
 */
export function segmentHit(from: Vector3, to: Vector3, feet: Vector3): { t: number; zone: HitZone } | null {
  // Cheap early exit: most bullets pass nowhere near most fighters.
  if (horizontalDistanceSq(from, to, feet) > HITBOX.radius ** 2) return null;
  let best: { t: number; zone: HitZone } | null = null;
  for (const cylinder of CYLINDERS) {
    const t = entry(from, to, feet, cylinder);
    if (t !== null && (!best || t < best.t)) best = { t, zone: cylinder.zone };
  }
  return best;
}

/**
 * The first point of the segment inside the cylinder, as a fraction 0 to 1, or null.
 * Sampling 16 points finds any crossing longer than 1/16 of the segment (about 7 cm for a
 * bullet's 1.2 m step; the cylinders are 1.2 m wide and at least 0.4 m tall), then a bisection
 * finds the entry to well under a millimetre. Simpler to read than the exact closed form.
 */
function entry(from: Vector3, to: Vector3, feet: Vector3, c: Cylinder): number | null {
  const inside = (t: number): boolean => {
    const x = from.x + (to.x - from.x) * t - feet.x;
    const y = from.y + (to.y - from.y) * t - feet.y;
    const z = from.z + (to.z - from.z) * t - feet.z;
    return x * x + z * z <= c.radius * c.radius && y >= c.bottom && y <= c.top;
  };
  const samples = 16;
  if (inside(0)) return 0;
  for (let i = 1; i <= samples; i++) {
    if (!inside(i / samples)) continue;
    // Narrow down the entry point between the last miss and this hit.
    let lo = (i - 1) / samples;
    let hi = i / samples;
    for (let k = 0; k < 12; k++) {
      const mid = (lo + hi) / 2;
      if (inside(mid)) hi = mid;
      else lo = mid;
    }
    return hi;
  }
  return null;
}

/** Squared distance, seen from above, between the segment and the fighter's vertical axis. */
function horizontalDistanceSq(from: Vector3, to: Vector3, feet: Vector3): number {
  const sx = to.x - from.x;
  const sz = to.z - from.z;
  const lengthSq = sx * sx + sz * sz;
  let t = 0;
  if (lengthSq > 0) t = Math.max(0, Math.min(1, ((feet.x - from.x) * sx + (feet.z - from.z) * sz) / lengthSq));
  const dx = from.x + sx * t - feet.x;
  const dz = from.z + sz * t - feet.z;
  return dx * dx + dz * dz;
}
