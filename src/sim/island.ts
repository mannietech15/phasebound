import { COVER, ISLAND as I, VEHICLE } from "../config";
import { BUILDING_STYLES, type BuildingStyleId, type MapDef, type TownDef } from "../maps";
import { type BoxSpec, uprightBox } from "./boxes";
import { buildingHeight, buildingParts, type BuildingPlan, type StairFlight } from "./buildings";
import { lerp, smoothstep, ValueNoise } from "./noise";
import { between, createRng, type Rng } from "./rng";

/**
 * Turns a map definition into an island: ground heights, buildings, cover and the edge.
 * The layout depends only on the map, never on the match, so every match on an island has
 * the same streets and buildings (and the bots' navigation mesh can be built ahead of time).
 */

/** The ground: heights on a square grid, x-major (`heights[ix * samples + iz]`), like Rapier's. */
export interface Heightfield {
  readonly size: number;
  readonly cells: number;
  readonly samples: number;
  readonly heights: Float32Array;
}

export interface TownLayout {
  readonly def: TownDef;
  readonly height: number;
}

/** A straight piece of street or road, for the view to pave (the rules don't care). */
export interface RoadSegment {
  readonly x0: number;
  readonly z0: number;
  readonly x1: number;
  readonly z1: number;
  readonly width: number;
  /** True for streets in a town, false for country roads between towns. */
  readonly street: boolean;
}

/** A car parked where a match starts, which anyone can drive. Not a box: it moves. */
export interface VehicleSpot {
  readonly x: number;
  readonly z: number;
  /** Which way it points (0 faces +z, like a fighter's yaw). */
  readonly yaw: number;
  /** Paint (view only). */
  readonly variant: number;
}

export interface IslandLayout {
  readonly def: MapDef;
  readonly ground: Heightfield;
  /** Every solid box: buildings, cover, the edge wall. */
  readonly boxes: readonly BoxSpec[];
  readonly buildings: readonly BuildingPlan[];
  readonly stairs: readonly StairFlight[];
  readonly towns: readonly TownLayout[];
  readonly roads: readonly RoadSegment[];
  /**
   * Drivable cars where they are parked. They aren't in `boxes` (the physics moves them); the
   * bots' navigation mesh adds them as obstacles (`navBoxes` in nav/nav-geometry.ts).
   */
  readonly vehicles: readonly VehicleSpot[];
  /** The invisible wall's corners, going round the island. */
  readonly edge: readonly { x: number; z: number }[];
  /** The zone starts as this circle round the middle: it covers the whole island. */
  readonly zoneRadius: number;
}

const cache = new WeakMap<MapDef, IslandLayout>();

/** The island for a map, built once and reused (building one takes a moment). */
export function islandFor(def: MapDef): IslandLayout {
  let island = cache.get(def);
  if (!island) {
    island = new IslandBuilder(def).build();
    cache.set(def, island);
  }
  return island;
}

/**
 * Ground height at a point, exactly on the ground's triangles: each grid cell is split along
 * the diagonal from (ix + 1, iz) to (ix, iz + 1), the same way the physics and the bots'
 * navigation mesh triangulate it.
 */
export function groundHeight(ground: Heightfield, x: number, z: number): number {
  const step = ground.size / ground.cells;
  const fx = Math.min(Math.max((x + ground.size / 2) / step, 0), ground.cells - 1e-6);
  const fz = Math.min(Math.max((z + ground.size / 2) / step, 0), ground.cells - 1e-6);
  const ix = Math.floor(fx);
  const iz = Math.floor(fz);
  const tx = fx - ix;
  const tz = fz - iz;
  const n = ground.samples;
  const h = ground.heights;
  const h00 = h[ix * n + iz]!;
  const h10 = h[(ix + 1) * n + iz]!;
  const h01 = h[ix * n + iz + 1]!;
  if (tx + tz <= 1) return h00 + (h10 - h00) * tx + (h01 - h00) * tz;
  const h11 = h[(ix + 1) * n + iz + 1]!;
  return h11 + (h01 - h11) * (1 - tx) + (h10 - h11) * (1 - tz);
}

/** True where a fighter may stand: on land or in shallow water, inside the edge wall. */
export function isPlayable(island: IslandLayout, x: number, z: number): boolean {
  if (groundHeight(island.ground, x, z) < I.waterLevel - I.wadeDepth) return false;
  return Math.hypot(x, z) < edgeRadius(island, Math.atan2(z, x)) - 1;
}

/** How far the edge wall is from the middle in a direction. */
export function edgeRadius(island: IslandLayout, angle: number): number {
  const n = island.edge.length;
  const f = (((angle / (Math.PI * 2)) % 1) + 1) % 1 * n;
  const i = Math.floor(f) % n;
  const a = island.edge[i]!;
  const b = island.edge[(i + 1) % n]!;
  return lerp(Math.hypot(a.x, a.z), Math.hypot(b.x, b.z), f - Math.floor(f));
}

/** A footprint already taken, as a circle (buildings, cover). */
interface Taken {
  x: number;
  z: number;
  r: number;
}

class IslandBuilder {
  private readonly noise: ValueNoise;
  private readonly rng: Rng;
  private readonly boxes: BoxSpec[] = [];
  private readonly buildings: BuildingPlan[] = [];
  private readonly stairs: StairFlight[] = [];
  private readonly roads: RoadSegment[] = [];
  private readonly vehicles: VehicleSpot[] = [];
  private readonly taken: Taken[] = [];
  private towns: TownLayout[] = [];
  private ground!: Heightfield;

  constructor(private readonly def: MapDef) {
    this.noise = new ValueNoise(def.layoutSeed);
    this.rng = createRng(def.layoutSeed);
  }

  build(): IslandLayout {
    // Town heights come from the natural land, before the towns flatten it.
    this.towns = this.def.towns.map((town) => ({
      def: town,
      height: Math.max(I.townMinHeight, this.naturalHeight(town.x, town.z)),
    }));
    this.ground = this.makeGround();
    for (const town of this.towns) this.placeTown(town);
    this.connectTowns();
    this.scatterCover();
    const edge = this.makeEdge();
    let zoneRadius = 0;
    for (const p of edge) zoneRadius = Math.max(zoneRadius, Math.hypot(p.x, p.z));
    return {
      def: this.def, ground: this.ground, boxes: this.boxes, buildings: this.buildings, stairs: this.stairs,
      towns: this.towns, roads: this.roads, vehicles: this.vehicles, edge, zoneRadius,
    };
  }

  // ── The land ──────────────────────────────────────────────────────────────────────────────

  /** Distance from the middle to the coast in a direction. */
  private coastRadius(angle: number): number {
    const { radius, coastWander } = this.def.island;
    // Sampling noise round a circle makes the coastline join up with itself.
    const n = this.noise.fbm(Math.cos(angle) * 1.8 + 11, Math.sin(angle) * 1.8 - 5, 3);
    return radius * (1 + coastWander * (n - 0.5) * 2);
  }

  private naturalHeight(x: number, z: number): number {
    const { island } = this.def;
    const d = Math.hypot(x, z);
    const coast = this.coastRadius(Math.atan2(z, x));
    const inland = smoothstep(coast - 4, coast - I.inlandRise, d);
    let hills = Math.max(0, this.noise.fbm(x / island.hillScale, z / island.hillScale, 4) - 0.32) * island.hillHeight * 1.6;
    if (island.terrace > 0) {
      // Flat steps with steep sides: mesas.
      const steps = hills / island.terrace;
      const k = Math.floor(steps);
      hills = (k + smoothstep(0.7, 1, steps - k)) * island.terrace;
    }
    let peaks = 0;
    for (const peak of island.peaks) {
      const pd = Math.hypot(x - peak.x, z - peak.z);
      const w = smoothstep(peak.radius, 0, pd);
      let h = Math.pow(w, 1.6) * peak.height * (0.85 + 0.3 * this.noise.fbm(x / 35 + 3, z / 35 - 8, 3));
      if (peak.crater) h -= smoothstep(peak.crater, peak.crater * 0.3, pd) * peak.height * 0.45;
      peaks = Math.max(peaks, h);
    }
    const land = island.beachHeight + (hills + peaks) * inland;
    const onLand = smoothstep(coast + I.shelf, coast - 12, d);
    let h = lerp(I.waterLevel - I.seaDepth, land, onLand);
    if (island.lagoon) {
      const { lagoon } = island;
      const lagoonEdge = lagoon.radius * (1 + 0.16 * (this.noise.fbm(Math.cos(Math.atan2(z, x)) * 2 + 40, Math.sin(Math.atan2(z, x)) * 2, 3) - 0.5) * 2);
      const inLagoon = smoothstep(lagoonEdge + 12, lagoonEdge - 26, d);
      // Sandbars poke out of a shallow lagoon; a frozen lake is flat ice.
      const bars = lagoon.ice ? 0 : Math.max(0, this.noise.fbm(x / 28 + 9, z / 28 + 2, 3) - 0.56) * 5;
      h = lerp(h, I.waterLevel - lagoon.depth + bars, inLagoon);
    }
    return h;
  }

  private makeGround(): Heightfield {
    const cells = I.groundCells;
    const samples = cells + 1;
    const size = I.groundSize;
    const step = size / cells;
    const heights = new Float32Array(samples * samples);
    for (let ix = 0; ix < samples; ix++) {
      for (let iz = 0; iz < samples; iz++) {
        const x = -size / 2 + ix * step;
        const z = -size / 2 + iz * step;
        let h = this.naturalHeight(x, z);
        for (const town of this.towns) {
          const w = smoothstep(town.def.radius + I.townBlend, town.def.radius, Math.hypot(x - town.def.x, z - town.def.z));
          h = lerp(h, town.height, w);
        }
        heights[ix * samples + iz] = h;
      }
    }
    return { size, cells, samples, heights };
  }

  private heightAt(x: number, z: number): number {
    return groundHeight(this.ground, x, z);
  }

  /** The invisible wall: in each direction, where the water gets too deep to wade. */
  private makeEdge(): { x: number; z: number }[] {
    const points: { x: number; z: number }[] = [];
    for (let i = 0; i < I.edgeSegments; i++) {
      const angle = (i / I.edgeSegments) * Math.PI * 2;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      let r = this.coastRadius(angle) - 30;
      while (r < I.groundSize / 2 - 4 && this.heightAt(cos * r, sin * r) >= I.waterLevel - I.wadeDepth) r += 1;
      points.push({ x: cos * r, z: sin * r });
    }
    const bottom = I.waterLevel - I.seaDepth - 2;
    const height = I.seaDepth + 2 + I.edgeWallHeight;
    points.forEach((a, i) => {
      const b = points[(i + 1) % points.length]!;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const length = Math.hypot(dx, dz);
      // The box's width axis runs from a to b.
      this.boxes.push(uprightBox("edge", (a.x + b.x) / 2, bottom, (a.z + b.z) / 2, length / 2 + 0.3, 0.5, height, Math.atan2(-dz, dx)));
    });
    return points;
  }

  // ── Towns and buildings ───────────────────────────────────────────────────────────────────

  private placeTown(town: TownLayout): void {
    if (town.def.layout === "grid") this.placeGrid(town);
    else this.placeScattered(town);
  }

  /** City blocks: a street grid with one building per lot, the tallest near the middle. */
  private placeGrid(town: TownLayout): void {
    const { def } = town;
    const block = I.blockSize;
    const lot = block - I.streetWidth;
    const n = Math.ceil(def.radius / block);
    const lots: { x: number; z: number; d: number }[] = [];
    for (let i = -n; i <= n; i++) {
      for (let j = -n; j <= n; j++) {
        const x = def.x + i * block;
        const z = def.z + j * block;
        const d = Math.hypot(x - def.x, z - def.z);
        if (d + lot * 0.6 < def.radius) lots.push({ x, z, d });
      }
    }
    // Streets between the lots, inside the town.
    const reach = (n + 0.5) * block;
    for (let i = -n; i <= n + 1; i++) {
      const offset = (i - 0.5) * block;
      this.addStreet(def, def.x + offset, def.z - reach, def.x + offset, def.z + reach);
      this.addStreet(def, def.x - reach, def.z + offset, def.x + reach, def.z + offset);
    }
    lots.sort((a, b) => a.d - b.d);
    let placed = 0;
    for (const spot of lots) {
      if (placed >= def.buildings) break;
      const style = this.pickStyle(def, spot.d / def.radius);
      const s = BUILDING_STYLES[style];
      const width = Math.min(lot - 1, between(this.rng, s.width[0], s.width[1]));
      const depth = Math.min(lot - 1, between(this.rng, s.depth[0], s.depth[1]));
      const quarter = Math.floor(this.rng() * 4);
      if (this.addBuilding(town, style, spot.x, spot.z, width, depth, (quarter * Math.PI) / 2)) placed++;
    }
  }

  /** A street clipped to the town's circle. */
  private addStreet(def: TownDef, x0: number, z0: number, x1: number, z1: number): void {
    // Clip the line to the circle: solve |p0 + t (p1 - p0) - c| = r.
    const dx = x1 - x0;
    const dz = z1 - z0;
    const fx = x0 - def.x;
    const fz = z0 - def.z;
    const a = dx * dx + dz * dz;
    const b = 2 * (fx * dx + fz * dz);
    const c = fx * fx + fz * fz - (def.radius - 2) ** 2;
    const disc = b * b - 4 * a * c;
    if (disc <= 0) return;
    const t0 = Math.max(0, (-b - Math.sqrt(disc)) / (2 * a));
    const t1 = Math.min(1, (-b + Math.sqrt(disc)) / (2 * a));
    if (t1 - t0 < 0.05) return;
    this.roads.push({ x0: x0 + dx * t0, z0: z0 + dz * t0, x1: x0 + dx * t1, z1: z0 + dz * t1, width: I.streetWidth - 2, street: true });
  }

  /** Villages: buildings dotted about the town at odd angles, never overlapping. */
  private placeScattered(town: TownLayout): void {
    const { def } = town;
    let placed = 0;
    for (let attempt = 0; attempt < def.buildings * 40 && placed < def.buildings; attempt++) {
      const angle = this.rng() * Math.PI * 2;
      const dist = Math.sqrt(this.rng()) * (def.radius - 10);
      const x = def.x + Math.cos(angle) * dist;
      const z = def.z + Math.sin(angle) * dist;
      const style = this.pickStyle(def, dist / def.radius);
      const s = BUILDING_STYLES[style];
      const width = between(this.rng, s.width[0], s.width[1]);
      const depth = between(this.rng, s.depth[0], s.depth[1]);
      if (this.addBuilding(town, style, x, z, width, depth, this.rng() * Math.PI * 2)) placed++;
    }
  }

  private pickStyle(def: TownDef, fromCentre: number): BuildingStyleId {
    const choices = def.styles.filter(([id]) => !def.tallCentre || id !== "tower" || fromCentre < 0.45);
    const total = choices.reduce((sum, [, weight]) => sum + weight, 0);
    let roll = this.rng() * total;
    for (const [id, weight] of choices) {
      roll -= weight;
      if (roll <= 0) return id;
    }
    return choices[0]![0];
  }

  private addBuilding(town: TownLayout, style: BuildingStyleId, x: number, z: number, width: number, depth: number, angle: number): boolean {
    const r = Math.hypot(width, depth) / 2;
    if (Math.hypot(x - town.def.x, z - town.def.z) + r > town.def.radius) return false;
    if (!this.isFree(x, z, r + I.buildingGap)) return false;
    const s = BUILDING_STYLES[style];
    const floors = s.floors[0] + Math.floor(this.rng() * (s.floors[1] - s.floors[0] + 1));
    const plan: BuildingPlan = {
      x, z, y: town.height, width, depth, angle, floors, style, tint: Math.floor(this.rng() * s.tints.length),
    };
    const parts = buildingParts(plan, this.rng);
    const index = this.buildings.length;
    for (const box of parts.boxes) this.boxes.push({ ...box, building: index });
    this.stairs.push(...parts.stairs);
    this.buildings.push(plan);
    this.taken.push({ x, z, r: r + 1 });
    return buildingHeight(plan) > 0;
  }

  private isFree(x: number, z: number, r: number): boolean {
    return this.taken.every((t) => Math.hypot(t.x - x, t.z - z) >= t.r + r);
  }

  // ── Roads and cover ───────────────────────────────────────────────────────────────────────

  /** Country roads joining the towns: each town to its nearest already-joined town. */
  private connectTowns(): void {
    if (this.towns.length < 2) return;
    const joined = [this.towns[0]!];
    const left = this.towns.slice(1);
    while (left.length > 0) {
      let best = { from: joined[0]!, to: left[0]!, d: Infinity };
      for (const a of joined) {
        for (const b of left) {
          const d = Math.hypot(a.def.x - b.def.x, a.def.z - b.def.z);
          if (d < best.d) best = { from: a, to: b, d };
        }
      }
      left.splice(left.indexOf(best.to), 1);
      joined.push(best.to);
      // A bend in the middle so the road isn't ruler-straight.
      const mx = (best.from.def.x + best.to.def.x) / 2 + between(this.rng, -30, 30);
      const mz = (best.from.def.z + best.to.def.z) / 2 + between(this.rng, -30, 30);
      this.roads.push({ x0: best.from.def.x, z0: best.from.def.z, x1: mx, z1: mz, width: 7, street: false });
      this.roads.push({ x0: mx, z0: mz, x1: best.to.def.x, z1: best.to.def.z, width: 7, street: false });
    }
  }

  /** Crates, low walls, cars and shipping containers, on open land and along the streets. */
  private scatterCover(): void {
    const { cover } = this.def;
    const streets = this.roads.filter((r) => r.street);
    const roads = this.roads.filter((r) => !r.street);
    // Every few parked cars is a drivable one, spread through the list. Choosing by count,
    // not by a random roll, leaves the random sequence (and so the rest of the island) as it was.
    const every = Math.max(1, Math.floor(cover.cars / VEHICLE.perIsland));
    for (let i = 0; i < cover.cars; i++) {
      const along = streets.length > 0 && (roads.length === 0 || this.rng() < 0.75) ? streets : roads;
      const road = along[Math.floor(this.rng() * along.length)];
      if (!road) break;
      const t = between(this.rng, 0.05, 0.95);
      const angle = Math.atan2(-(road.z1 - road.z0), road.x1 - road.x0) + (this.rng() < 0.15 ? between(this.rng, -0.6, 0.6) : 0);
      // Parked to one side of the road, facing along it.
      const side = (this.rng() < 0.5 ? -1 : 1) * between(this.rng, 1.2, road.width / 2);
      const length = Math.hypot(road.x1 - road.x0, road.z1 - road.z0);
      const nx = -(road.z1 - road.z0) / length;
      const nz = (road.x1 - road.x0) / length;
      const x = lerp(road.x0, road.x1, t) + nx * side;
      const z = lerp(road.z0, road.z1, t) + nz * side;
      const c = COVER.car;
      const variant = Math.floor(this.rng() * 6);
      if (i % every === 0 && this.vehicles.length < VEHICLE.perIsland && this.addVehicle(x, z, angle, variant)) continue;
      this.addCover("car", x, z, c.length / 2, c.width / 2, c.height, angle, variant);
    }
    for (let i = 0; i < cover.containers; i++) {
      const spot = this.openSpot(6);
      if (!spot) break;
      const c = COVER.container;
      const angle = this.rng() * Math.PI;
      const placed = this.addCover("container", spot.x, spot.z, c.length / 2, c.width / 2, c.height, angle, Math.floor(this.rng() * 5));
      if (placed && this.rng() < 0.3) {
        // Stacked two high now and then, on the lower one's real top: it is sunk into the ground,
        // so it stands taller than `c.height`, and stacking at `c.height` would overlap the two.
        this.boxes.push(uprightBox("container", spot.x, placed.y + placed.height, spot.z, c.length / 2, c.width / 2, c.height, angle, Math.floor(this.rng() * 5)));
      }
    }
    for (let i = 0; i < cover.crates; i++) {
      const spot = this.openSpot(3);
      if (!spot) break;
      const size = between(this.rng, COVER.crateSize[0], COVER.crateSize[1]);
      this.addCover("crate", spot.x, spot.z, size, size, between(this.rng, COVER.crateHeight[0], COVER.crateHeight[1]),
        this.rng() * Math.PI, Math.floor(this.rng() * COVER.crateVariants));
    }
    for (let i = 0; i < cover.walls; i++) {
      const spot = this.openSpot(5);
      if (!spot) break;
      this.addCover("stone", spot.x, spot.z, between(this.rng, COVER.wallLength[0], COVER.wallLength[1]), 0.5,
        between(this.rng, COVER.wallHeight[0], COVER.wallHeight[1]), this.rng() * Math.PI, 0);
    }
  }

  /**
   * A drivable car, if the spot is free, dry and gentle enough to drive away from.
   * `angle` is the parked-car box's turn, whose long side runs along its local x axis.
   */
  private addVehicle(x: number, z: number, angle: number, variant: number): boolean {
    const r = Math.hypot(VEHICLE.length, VEHICLE.width) / 2;
    if (!this.isFree(x, z, r)) return false;
    if (this.heightAt(x, z) < I.waterLevel + 0.3) return false;
    if (this.steepness(x, z, VEHICLE.length / 2) > VEHICLE.maxClimb * VEHICLE.length * 0.5) return false;
    this.vehicles.push({ x, z, yaw: angle + Math.PI / 2, variant: variant % VEHICLE.variants });
    this.taken.push({ x, z, r });
    return true;
  }

  /** A random spot on dry, gentle land that no building or cover uses yet. */
  private openSpot(r: number): { x: number; z: number } | null {
    const reach = this.def.island.radius * 0.92;
    for (let attempt = 0; attempt < 60; attempt++) {
      const angle = this.rng() * Math.PI * 2;
      const dist = Math.sqrt(this.rng()) * reach;
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;
      if (this.heightAt(x, z) < I.waterLevel + 0.6) continue;
      if (this.steepness(x, z, r) > 1.2) continue;
      if (this.isFree(x, z, r)) return { x, z };
    }
    return null;
  }

  /** Height difference across a footprint: cover on a steep slope would float or sink. */
  private steepness(x: number, z: number, r: number): number {
    const hs = [this.heightAt(x - r, z), this.heightAt(x + r, z), this.heightAt(x, z - r), this.heightAt(x, z + r)];
    return Math.max(...hs) - Math.min(...hs);
  }

  private addCover(kind: "car" | "container" | "crate" | "stone", x: number, z: number, halfWidth: number, halfDepth: number,
    height: number, angle: number, variant: number): BoxSpec | null {
    const r = Math.hypot(halfWidth, halfDepth);
    if (!this.isFree(x, z, r)) return null;
    if (this.heightAt(x, z) < I.waterLevel + 0.3) return null;
    // Sunk a little into the ground, so slopes never leave a gap underneath.
    const y = Math.min(...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) =>
      this.heightAt(x + sx! * halfWidth, z + sz! * halfDepth))) - 0.15;
    const box = uprightBox(kind, x, y, z, halfWidth, halfDepth, height + 0.15, angle, variant);
    this.boxes.push(box);
    this.taken.push({ x, z, r });
    return box;
  }
}
