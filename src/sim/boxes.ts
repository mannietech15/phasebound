/**
 * Everything solid on an island except the ground is a box: walls, floors, ramps, roofs,
 * crates, cars. Pure data: the physics makes them solid and the view draws them.
 */

/** What a box is. The rules don't care; the view picks a look from it. */
export type BoxKind =
  | "crate" | "stone" | "ward" | "edge"
  | "wall" | "slab" | "ramp" | "roof" | "furniture" | "mass"
  | "car" | "container";

/**
 * A solid box. Its bottom face is at `y` before tilting; it turns by `angle` around the
 * vertical axis and by `tilt` around its own width axis, raising its +z end (ramps, roofs).
 */
export interface BoxSpec {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly halfWidth: number;
  readonly halfDepth: number;
  readonly height: number;
  readonly angle: number;
  readonly tilt: number;
  readonly kind: BoxKind;
  /** Picks between looks in the view (crate colours, building wall tints). */
  readonly variant: number;
  /** For building parts: which wall finish to draw (view only). */
  readonly look?: string;
  /** For building parts: which of the island's buildings it belongs to (view only). */
  readonly building?: number;
}

/** A box standing upright on the ground at height `y`: the common case. */
export function uprightBox(
  kind: BoxKind, x: number, y: number, z: number, halfWidth: number, halfDepth: number, height: number,
  angle = 0, variant = 0, look?: string,
): BoxSpec {
  return look === undefined
    ? { x, y, z, halfWidth, halfDepth, height, angle, tilt: 0, kind, variant }
    : { x, y, z, halfWidth, halfDepth, height, angle, tilt: 0, kind, variant, look };
}

/** The box's centre. */
export function boxCentre(box: BoxSpec): { x: number; y: number; z: number } {
  return { x: box.x, y: box.y + box.height / 2, z: box.z };
}

/**
 * The 8 corners in world space, in the order (-x,-y,-z), (+x,-y,-z), (-x,+y,-z), (+x,+y,-z),
 * then the same four at +z. Used to hand the boxes to the navigation mesh builder.
 */
export function boxCorners(box: BoxSpec): number[] {
  const out: number[] = [];
  const cy = box.y + box.height / 2;
  const cosT = Math.cos(box.tilt);
  const sinT = Math.sin(box.tilt);
  const cosA = Math.cos(box.angle);
  const sinA = Math.sin(box.angle);
  for (const lz of [-box.halfDepth, box.halfDepth]) {
    for (const ly of [-box.height / 2, box.height / 2]) {
      for (const lx of [-box.halfWidth, box.halfWidth]) {
        // Tilt about the box's x axis (+z end up), then turn about the vertical.
        const y = ly * cosT + lz * sinT;
        const z = -ly * sinT + lz * cosT;
        out.push(box.x + lx * cosA + z * sinA, cy + y, box.z - lx * sinA + z * cosA);
      }
    }
  }
  return out;
}

/** The two triangles of each face, as indices into `boxCorners`, wound outwards. */
export const BOX_TRIANGLES: readonly number[] = [
  0, 2, 1, 1, 2, 3, // -z
  4, 5, 6, 5, 7, 6, // +z
  0, 4, 2, 2, 4, 6, // -x
  1, 3, 5, 3, 7, 5, // +x
  2, 6, 3, 3, 6, 7, // +y
  0, 1, 4, 1, 5, 4, // -y
];

/**
 * Moves a circle at (x, z) out of an upright box, in 2D. Used when a box appears on top of a
 * fighter (Nyra's wall): the physics stops fighters walking into walls, but not walls into
 * fighters. Returns the new position, or null if the circle wasn't touching the box.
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
