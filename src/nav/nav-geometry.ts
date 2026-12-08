import { NAVMESH } from "../config";
import { BOX_TRIANGLES, boxCorners, type BoxSpec } from "../sim/boxes";
import { groundHeight, type IslandLayout } from "../sim/island";
import { carFootprint } from "../sim/vehicle";

/**
 * The island as one triangle soup: the ground plus every solid box. This is what the
 * navigation mesh is built from, and its fingerprint tells whether a saved navigation mesh
 * still matches the island (a changed map needs `npm run build-navmesh`).
 */
export interface TriangleSoup {
  readonly positions: Float32Array;
  readonly indices: Uint32Array;
}

export function islandTriangles(island: IslandLayout): TriangleSoup {
  const { ground } = island;
  const n = ground.samples;
  const step = ground.size / ground.cells;
  const positions: number[] = [];
  const indices: number[] = [];
  for (let ix = 0; ix < n; ix++) {
    for (let iz = 0; iz < n; iz++) {
      positions.push(-ground.size / 2 + ix * step, ground.heights[ix * n + iz]!, -ground.size / 2 + iz * step);
    }
  }
  for (let ix = 0; ix < ground.cells; ix++) {
    for (let iz = 0; iz < ground.cells; iz++) {
      const a = ix * n + iz;
      const b = (ix + 1) * n + iz;
      const c = ix * n + iz + 1;
      const d = (ix + 1) * n + iz + 1;
      // Deep sea floor is never walked: leaving it out makes the build much faster.
      const highest = Math.max(ground.heights[a]!, ground.heights[b]!, ground.heights[c]!, ground.heights[d]!);
      if (highest < NAVMESH.skipBelow) continue;
      // Wound so the face points up (the builder only walks upward-facing triangles), split
      // along the same diagonal as the physics' ground.
      indices.push(a, c, b, b, c, d);
    }
  }
  for (const box of navBoxes(island)) {
    const first = positions.length / 3;
    positions.push(...boxCorners(box));
    for (const i of BOX_TRIANGLES) indices.push(first + i);
  }
  return { positions: new Float32Array(positions), indices: new Uint32Array(indices) };
}

/**
 * Every solid box the bots must walk round: the island's own, plus the drivable cars where
 * they are parked. Bots never drive, so in a bot's match the cars stay put; a car the player
 * drives away leaves a gap the bots simply avoid, and its new spot is handled by their
 * stuck detection, as before.
 */
export function navBoxes(island: IslandLayout): BoxSpec[] {
  const cars = island.vehicles.map((spot) =>
    carFootprint(spot.x, groundHeight(island.ground, spot.x, spot.z), spot.z, spot.yaw, spot.variant));
  return [...island.boxes, ...cars];
}

/** A short fingerprint of the triangles and the build settings (FNV-1a over the raw bytes). */
export function soupFingerprint(soup: TriangleSoup): string {
  let hash = 0x811c9dc5;
  const mix = (bytes: Uint8Array): void => {
    for (const byte of bytes) {
      hash ^= byte;
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
  };
  mix(new Uint8Array(soup.positions.buffer, soup.positions.byteOffset, soup.positions.byteLength));
  mix(new Uint8Array(soup.indices.buffer, soup.indices.byteOffset, soup.indices.byteLength));
  mix(new TextEncoder().encode(JSON.stringify(NAVMESH)));
  return hash.toString(16).padStart(8, "0");
}
