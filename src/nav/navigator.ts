import { importNavMesh, init, type NavMesh, NavMeshQuery } from "@recast-navigation/core";
import { NAV } from "../config";
import type { Vec3 } from "../sim/physics";

let ready = false;

/** Loads the navigation library (WebAssembly). Await it once before creating a Navigator. */
export async function initNavigation(): Promise<void> {
  if (ready) return;
  await init();
  ready = true;
}

/**
 * Path finding over an island's navigation mesh: the bots ask it how to get somewhere, through
 * doors and up stairs. It only answers questions; it never moves anyone.
 */
export class Navigator {
  private readonly query: NavMeshQuery;
  private readonly extents: Vec3 = { x: NAV.searchX, y: NAV.searchY, z: NAV.searchX };

  private constructor(private readonly navMesh: NavMesh) {
    this.query = new NavMeshQuery(navMesh, { maxNodes: 8192 });
  }

  /** From the bytes `npm run build-navmesh` saved. */
  static fromBytes(bytes: Uint8Array): Navigator {
    if (!ready) throw new Error("Call initNavigation() before loading a navigation mesh");
    return new Navigator(importNavMesh(bytes).navMesh);
  }

  /** Corners of a walkable path from one point to another (the last is the goal), or null. */
  path(from: Vec3, to: Vec3): Vec3[] | null {
    const result = this.query.computePath(from, to, {
      halfExtents: this.extents, maxPathPolys: NAV.maxPathPolys, maxStraightPathPoints: NAV.maxPathPoints,
    });
    if (!result.success || result.path.length === 0) return null;
    return result.path.map((p) => ({ x: p.x, y: p.y, z: p.z }));
  }

  /** The nearest walkable point, or null if nothing walkable is close. */
  snap(point: Vec3, reachY: number = NAV.searchY): Vec3 | null {
    const result = this.query.findClosestPoint(point, { halfExtents: { x: NAV.searchX, y: reachY, z: NAV.searchX } });
    if (!result.success || result.polyRef === 0) return null;
    return { x: result.point.x, y: result.point.y, z: result.point.z };
  }

  dispose(): void {
    this.query.destroy();
    this.navMesh.destroy();
  }
}
