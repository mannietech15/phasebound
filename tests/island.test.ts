import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { MAPS } from "../src/maps";
import { islandTriangles, soupFingerprint } from "../src/nav/nav-geometry";
import { initNavigation, Navigator } from "../src/nav/navigator";
import { buildingHeight, roofReachable } from "../src/sim/buildings";
import { pushCircleOutOfBox } from "../src/sim/boxes";
import { groundHeight, islandFor, isPlayable } from "../src/sim/island";
import { carFootprint } from "../src/sim/vehicle";

beforeAll(async () => {
  await initNavigation();
});

function savedFingerprints(): Record<string, string> {
  return JSON.parse(new TextDecoder().decode(readFileSync("public/assets/navmesh/index.json"))) as Record<string, string>;
}

describe("islands", () => {
  it("a stacked container sits on top of the one below, not inside it", () => {
    let stacks = 0;
    for (const map of MAPS) {
      const containers = islandFor(map).boxes.filter((b) => b.kind === "container");
      for (const upper of containers) {
        const lower = containers.find((b) => b !== upper && b.x === upper.x && b.z === upper.z && b.y < upper.y);
        if (!lower) continue;
        stacks++;
        expect(upper.y).toBeCloseTo(lower.y + lower.height, 6);
      }
    }
    expect(stacks).toBeGreaterThan(0); // the islands do stack some
  });

  it("each saved navigation mesh matches its island (else run npm run build-navmesh)", () => {
    const saved = savedFingerprints();
    for (const def of MAPS) expect(saved[def.id], def.name).toBe(soupFingerprint(islandTriangles(islandFor(def))));
  });

  it("every town has buildings, and the middle of the island is playable", () => {
    for (const def of MAPS) {
      const island = islandFor(def);
      expect(island.buildings.length, def.name).toBeGreaterThan(20);
      for (const town of def.towns) {
        const inTown = island.buildings.filter((b) => Math.hypot(b.x - town.x, b.z - town.z) < town.radius);
        expect(inTown.length, `${def.name}: ${town.name}`).toBeGreaterThan(2);
      }
      expect(island.zoneRadius, def.name).toBeGreaterThan(300);
    }
  });

  it("the bots' navigation mesh leaves a hole where each car is parked", () => {
    let cars = 0;
    for (const def of MAPS) {
      const island = islandFor(def);
      const nav = Navigator.fromBytes(readFileSync(`public/assets/navmesh/${def.id}.bin`));
      for (const spot of island.vehicles) {
        const ground = groundHeight(island.ground, spot.x, spot.z);
        const footprint = carFootprint(spot.x, ground, spot.z, spot.yaw);
        // The nearest walkable ground to the car's middle is outside its outline. (Searched only
        // near ground level: the roof is a patch of its own that no path can climb onto.)
        const walkable = nav.snap({ x: spot.x, y: ground, z: spot.z }, 0.3);
        if (walkable) expect(pushCircleOutOfBox(walkable.x, walkable.z, 0.05, footprint), `${def.name} car at ${spot.x.toFixed(0)},${spot.z.toFixed(0)}`).toBeNull();
        cars++;
      }
      nav.dispose();
    }
    expect(cars).toBeGreaterThan(0);
  });

  it("a bot can walk in through the door and up the stairs to every reachable roof", () => {
    for (const def of MAPS) {
      const island = islandFor(def);
      const nav = Navigator.fromBytes(readFileSync(`public/assets/navmesh/${def.id}.bin`));
      const failures: string[] = [];
      let checked = 0;
      for (const plan of island.buildings) {
        if (!roofReachable(plan)) continue;
        const cos = Math.cos(plan.angle);
        const sin = Math.sin(plan.angle);
        const at = (u: number, v: number, y: number): { x: number; y: number; z: number } =>
          ({ x: plan.x + u * cos + v * sin, y, z: plan.z - u * sin + v * cos });
        const outside = at(0, -plan.depth / 2 - 3, plan.y);
        if (!isPlayable(island, outside.x, outside.z)) continue;
        const roof = at(0, -plan.depth / 4, plan.y + buildingHeight(plan));
        const start = nav.snap(outside, 2);
        const goal = nav.snap(roof, 1);
        checked++;
        if (!start || !goal) {
          failures.push(`${plan.style} at ${plan.x.toFixed(0)},${plan.z.toFixed(0)}: ${!start ? "no ground outside" : "no roof"}`);
          continue;
        }
        const path = nav.path(start, goal);
        const end = path?.at(-1);
        if (!end || Math.hypot(end.x - goal.x, end.y - goal.y, end.z - goal.z) > 1) {
          failures.push(`${plan.style} ${plan.floors} floors at ${plan.x.toFixed(0)},${plan.z.toFixed(0)}`);
        }
      }
      nav.dispose();
      expect(checked, def.name).toBeGreaterThan(3);
      expect(failures, def.name).toEqual([]);
    }
  });
});
