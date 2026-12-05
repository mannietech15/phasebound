import { BUILDING as B } from "../config";
import { BUILDING_STYLES, type BuildingStyle, type BuildingStyleId } from "../maps";
import type { BoxKind, BoxSpec } from "./boxes";
import { between, type Rng } from "./rng";

/**
 * Buildings you can walk into, made of boxes: walls with door and window holes, a floor slab
 * per storey with a stairwell, switchback ramps up to a flat roof, and a table on each floor.
 *
 * Each building has its own frame: u runs along its width, v along its depth, the front door
 * is on the -v side and the stairs run along the back (+v) wall in two lanes:
 *
 *     +v  ┌───────────────────────────┐ back wall
 *         │ landing ═ lane B ═ landing│  ← flights 1, 3, 5… climb towards -u
 *         │ landing ═ lane A ═ landing│  ← flights 0, 2, 4… climb towards +u
 *         │      table                │
 *     -v  └────────────[door]─────────┘ front wall
 *
 * Arriving at the top of one flight puts you at the foot of the next, in the other lane.
 */

/** Where and how big one building is. */
export interface BuildingPlan {
  readonly x: number;
  readonly z: number;
  /** Ground level under it. */
  readonly y: number;
  readonly width: number;
  readonly depth: number;
  readonly angle: number;
  readonly floors: number;
  readonly style: BuildingStyleId;
  /** Which of the style's wall tints. */
  readonly tint: number;
}

/** One flight of stairs, for the view to draw steps over the ramp the physics uses. */
export interface StairFlight {
  /** The middle of the bottom step's front edge. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Horizontal direction the flight climbs (unit length). */
  readonly dirX: number;
  readonly dirZ: number;
  readonly run: number;
  readonly rise: number;
  readonly width: number;
  readonly look: string;
}

export interface BuildingParts {
  readonly boxes: BoxSpec[];
  readonly stairs: StairFlight[];
}

/** An opening in a wall, along the wall from `s0` to `s1`, and from `bottom` to `top` high. */
interface Opening {
  readonly s0: number;
  readonly s1: number;
  readonly bottom: number;
  readonly top: number;
}

/** Narrowest building that fits the two lanes of stairs plus their landings. */
export const MIN_STAIR_WIDTH = 2 * B.wallThickness + 2 * B.stairLanding + B.stairRun;
export const MIN_STAIR_DEPTH = 2 * B.stairWidth + 2 * B.wallThickness + B.doorHeight + 1.5;

export function buildingStyle(id: BuildingStyleId): BuildingStyle {
  return BUILDING_STYLES[id];
}

/** The total height of a building, roof included (for spacing and the view). */
export function buildingHeight(plan: BuildingPlan): number {
  return plan.floors * buildingStyle(plan.style).floorHeight;
}

/** True if the stairs go all the way up to a flat roof you can stand on. */
export function roofReachable(plan: BuildingPlan): boolean {
  const style = buildingStyle(plan.style);
  return style.roof === "flat" && style.climbable >= plan.floors && plan.width >= MIN_STAIR_WIDTH
    && plan.depth >= MIN_STAIR_DEPTH && style.floorHeight <= B.stairRun * 0.75;
}

export function buildingParts(plan: BuildingPlan, rng: Rng): BuildingParts {
  return new BuildingMaker(plan, rng).make();
}

class BuildingMaker {
  private readonly boxes: BoxSpec[] = [];
  private readonly stairs: StairFlight[] = [];
  private readonly style: BuildingStyle;
  private readonly look: string;
  private readonly cos: number;
  private readonly sin: number;
  private readonly W: number;
  private readonly D: number;
  private readonly H: number;
  private readonly t = B.wallThickness;
  private readonly hasStairs: boolean;
  /** Storeys with an inside you can walk around in. */
  private readonly open: number;
  /** Flights of stairs: flight f climbs from storey f to storey f + 1. */
  private readonly flights: number;
  private readonly sx0: number;
  private readonly sx1: number;

  constructor(private readonly plan: BuildingPlan, private readonly rng: Rng) {
    this.style = buildingStyle(plan.style);
    this.look = this.style.wall;
    this.cos = Math.cos(plan.angle);
    this.sin = Math.sin(plan.angle);
    this.W = plan.width;
    this.D = plan.depth;
    this.H = this.style.floorHeight;
    this.hasStairs = this.W >= MIN_STAIR_WIDTH && this.D >= MIN_STAIR_DEPTH && this.H <= B.stairRun * 0.75;
    this.open = this.hasStairs ? Math.min(plan.floors, this.style.climbable) : 1;
    const roofReachable = this.style.roof === "flat" && this.open === plan.floors;
    this.flights = this.hasStairs ? (roofReachable ? plan.floors : this.open - 1) : 0;
    this.sx0 = -this.W / 2 + this.t + B.stairLanding;
    this.sx1 = this.sx0 + B.stairRun;
  }

  make(): BuildingParts {
    for (let f = 0; f < this.open; f++) this.storeyWalls(f);
    for (let level = 1; level <= this.open; level++) {
      const isTop = level === this.plan.floors;
      if (isTop && this.style.roof === "none") continue; // ruins stand open to the sky
      this.slab(level);
    }
    for (let f = 0; f < this.flights; f++) this.flight(f);
    for (let f = 0; f < this.open; f++) this.furniture(f);
    const roofY = this.plan.y + this.plan.floors * this.H;
    if (this.plan.floors > this.open) {
      // A tower: solid above the storeys you can climb.
      const bottom = this.plan.y + this.open * this.H;
      this.box("mass", 0, 0, this.W / 2, this.D / 2, bottom, roofY - bottom);
    }
    if (this.style.roof === "flat") this.parapet(roofY);
    else if (this.style.roof === "pitched") this.gable(roofY);
    return { boxes: this.boxes, stairs: this.stairs };
  }

  /** The four walls of one storey, with their openings. */
  private storeyWalls(f: number): void {
    const y = this.plan.y + f * this.H;
    const { W, D, t } = this;
    const sideLength = D - 2 * t;
    const front = this.openings(W, f, "front");
    const back = this.openings(W, f, "back");
    const left = this.openings(sideLength, f, "left");
    const right = this.openings(sideLength, f, "right");
    for (const [s0, s1, bottom, top] of pieces(W, this.H, front)) this.wallU(s0, s1, -D / 2 + t / 2, y + bottom, top - bottom);
    for (const [s0, s1, bottom, top] of pieces(W, this.H, back)) this.wallU(s0, s1, D / 2 - t / 2, y + bottom, top - bottom);
    for (const [s0, s1, bottom, top] of pieces(sideLength, this.H, left)) this.wallV(s0, s1, -W / 2 + t / 2, y + bottom, top - bottom);
    for (const [s0, s1, bottom, top] of pieces(sideLength, this.H, right)) this.wallV(s0, s1, W / 2 - t / 2, y + bottom, top - bottom);
  }

  /** Doors on the ground floor, windows on every floor of a "windows" facade. */
  private openings(length: number, f: number, side: "front" | "back" | "left" | "right"): Opening[] {
    const out: Opening[] = [];
    const half = length / 2;
    const big = this.H >= 5; // warehouses: wide loading doors
    const doorW = big ? B.doorWidth * 2 : B.doorWidth;
    const doorH = big ? Math.min(this.H - 1, B.doorHeight * 1.7) : B.doorHeight;
    if (f === 0) {
      let door: number | null = null;
      if (side === "front") door = 0;
      if (side === "back") {
        // Past the stair landing, if there's room for a door there.
        const from = this.hasStairs ? this.sx1 + B.stairLanding : -half + 1;
        const centre = (from + half - this.t) / 2;
        if (half - this.t - from >= doorW + 0.6) door = centre;
      }
      if (side === "right" && this.D >= 10) {
        // The front part of the side wall, clear of the stair lanes behind.
        const laneStart = this.D / 2 - this.t - 2 * B.stairWidth;
        const centre = (-half + laneStart) / 2;
        if (laneStart + half >= doorW + 1) door = centre;
      }
      if (door !== null) out.push({ s0: door - doorW / 2, s1: door + doorW / 2, bottom: 0, top: doorH });
    }
    if (this.style.facade === "windows" && !big) {
      const count = Math.floor((length - 1.6) / B.windowSpacing);
      for (let i = 0; i < count; i++) {
        const centre = -((count - 1) * B.windowSpacing) / 2 + i * B.windowSpacing;
        const window: Opening = { s0: centre - B.windowWidth / 2, s1: centre + B.windowWidth / 2, bottom: B.windowSill, top: B.windowTop };
        if (out.some((o) => o.bottom === 0 && window.s1 > o.s0 - 0.5 && window.s0 < o.s1 + 0.5)) continue;
        out.push(window);
      }
    } else if (big && f === 0 && side !== "front") {
      // High strip windows in warehouses.
      const count = Math.floor(length / 6);
      for (let i = 0; i < count; i++) {
        const centre = -((count - 1) * 6) / 2 + i * 6;
        if (out.some((o) => centre + 1.5 > o.s0 - 0.5 && centre - 1.5 < o.s1 + 0.5)) continue;
        out.push({ s0: centre - 1.5, s1: centre + 1.5, bottom: this.H - 1.8, top: this.H - 0.7 });
      }
    }
    return out;
  }

  /** The floor of a storey (or the roof), with a hole over the flight that arrives there. */
  private slab(level: number): void {
    const top = this.plan.y + level * this.H;
    const bottom = top - B.slabThickness;
    const { W, D, t } = this;
    const u0 = -W / 2 + t;
    const u1 = W / 2 - t;
    const v0 = -D / 2 + t;
    const v1 = D / 2 - t;
    const arriving = level - 1 < this.flights ? level - 1 : -1;
    if (arriving < 0) {
      this.slabPiece(u0, u1, v0, v1, bottom, level === this.plan.floors);
      return;
    }
    const [lane0, lane1] = this.lane(arriving);
    this.slabPiece(u0, this.sx0, v0, v1, bottom, level === this.plan.floors);
    this.slabPiece(this.sx1, u1, v0, v1, bottom, level === this.plan.floors);
    if (lane0 > v0 + 0.05) this.slabPiece(this.sx0, this.sx1, v0, lane0, bottom, level === this.plan.floors);
    if (v1 > lane1 + 0.05) this.slabPiece(this.sx0, this.sx1, lane1, v1, bottom, level === this.plan.floors);
  }

  private slabPiece(u0: number, u1: number, v0: number, v1: number, bottom: number, roof: boolean): void {
    if (u1 - u0 < 0.05 || v1 - v0 < 0.05) return;
    this.box(roof ? "roof" : "slab", (u0 + u1) / 2, (v0 + v1) / 2, (u1 - u0) / 2, (v1 - v0) / 2, bottom, B.slabThickness);
  }

  /** The lane (v range) flight `f` climbs in: A (inner) for even flights, B (against the wall) for odd. */
  private lane(f: number): [number, number] {
    const wall = this.D / 2 - this.t;
    return f % 2 === 0 ? [wall - 2 * B.stairWidth, wall - B.stairWidth] : [wall - B.stairWidth, wall];
  }

  /** A ramp from storey f to f + 1: what the physics and the bots walk on. The view draws steps. */
  private flight(f: number): void {
    const [lane0, lane1] = this.lane(f);
    const v = (lane0 + lane1) / 2;
    const up = f % 2 === 0 ? 1 : -1; // along +u or -u
    const startU = up > 0 ? this.sx0 : this.sx1;
    const y0 = this.plan.y + f * this.H;
    const rise = this.H;
    const run = B.stairRun;
    const slope = Math.atan2(rise, run);
    const thickness = B.stairThickness;
    // Centre of the ramp's top surface, then down half its thickness along its normal.
    const midU = startU + (up * run) / 2;
    const midY = y0 + rise / 2;
    const centreU = midU + up * Math.sin(slope) * thickness / 2;
    const centreY = midY - Math.cos(slope) * thickness / 2;
    const world = this.toWorld(centreU, v);
    // The box's own +z must point the way the flight climbs: the building's ±u direction.
    const angle = this.plan.angle + (up * Math.PI) / 2;
    const length = Math.hypot(run, rise) + 0.4; // a little longer, so there's no gap at either end
    this.boxes.push({
      x: world.x, y: centreY - thickness / 2, z: world.z,
      halfWidth: B.stairWidth / 2, halfDepth: length / 2, height: thickness,
      angle, tilt: slope, kind: "ramp", variant: this.plan.tint, look: this.look,
    });
    const foot = this.toWorld(startU, v);
    this.stairs.push({
      x: foot.x, y: y0, z: foot.z,
      dirX: up * this.cos, dirZ: -up * this.sin,
      run, rise, width: B.stairWidth, look: this.look,
    });
  }

  /** A table or counter in the front half of each storey: something to duck behind indoors. */
  private furniture(f: number): void {
    const F = B.furniture;
    const minU = -this.W / 2 + this.t + F.length / 2 + 0.8;
    const maxU = this.W / 2 - this.t - F.length / 2 - 0.8;
    const minV = -this.D / 2 + this.t + B.doorWidth + F.depth / 2;
    const maxV = this.D / 2 - this.t - 2 * B.stairWidth - F.depth / 2 - 1.4;
    if (maxU <= minU || maxV <= minV) return;
    const u = between(this.rng, minU, maxU);
    const v = between(this.rng, minV, maxV);
    this.box("furniture", u, v, F.length / 2, F.depth / 2, this.plan.y + f * this.H, F.height);
  }

  /** The low wall round a flat roof. */
  private parapet(roofY: number): void {
    const { W, D, t } = this;
    const h = B.parapet;
    this.box("wall", 0, -D / 2 + t / 2, W / 2, t / 2, roofY, h);
    this.box("wall", 0, D / 2 - t / 2, W / 2, t / 2, roofY, h);
    this.box("wall", -W / 2 + t / 2, 0, t / 2, D / 2 - t, roofY, h);
    this.box("wall", W / 2 - t / 2, 0, t / 2, D / 2 - t, roofY, h);
  }

  /** Two sloping roof planes meeting at a ridge along the building's width. */
  private gable(roofY: number): void {
    const overhang = 0.4;
    const thickness = 0.25;
    const run = this.D / 2 + overhang;
    const rise = run * Math.tan(B.roofPitch);
    const slope = B.roofPitch;
    for (const side of [-1, 1]) {
      // Each plane climbs from its eave (v = side · run) towards the ridge (v = 0).
      const midV = (side * run) / 2;
      const centreV = midV - side * Math.sin(slope) * thickness / 2;
      const centreY = roofY + rise / 2 - Math.cos(slope) * thickness / 2;
      const world = this.toWorld(0, centreV);
      this.boxes.push({
        x: world.x, y: centreY - thickness / 2, z: world.z,
        halfWidth: this.W / 2 + overhang, halfDepth: Math.hypot(run, rise) / 2, height: thickness,
        angle: this.plan.angle + (side > 0 ? Math.PI : 0), tilt: slope,
        kind: "roof", variant: this.plan.tint, look: "roof",
      });
    }
  }

  /** A wall piece running along u, from s0 to s1, centred at v. */
  private wallU(s0: number, s1: number, v: number, y: number, height: number): void {
    if (this.ruined()) return;
    this.box("wall", (s0 + s1) / 2, v, (s1 - s0) / 2, this.t / 2, y, this.ruinHeight(height));
  }

  /** A wall piece running along v (the sides). s runs from -length/2 to +length/2 of the inside. */
  private wallV(s0: number, s1: number, u: number, y: number, height: number): void {
    if (this.ruined()) return;
    this.box("wall", u, (s0 + s1) / 2, this.t / 2, (s1 - s0) / 2, y, this.ruinHeight(height));
  }

  private ruined(): boolean {
    return this.style.ruin > 0 && this.rng() < this.style.ruin;
  }

  private ruinHeight(height: number): number {
    return this.style.ruin > 0 ? height * between(this.rng, 0.45, 1) : height;
  }

  /** An upright box in the building's frame. */
  private box(kind: BoxKind, u: number, v: number, halfU: number, halfV: number, y: number, height: number): void {
    const world = this.toWorld(u, v);
    this.boxes.push({
      x: world.x, y, z: world.z, halfWidth: halfU, halfDepth: halfV, height,
      angle: this.plan.angle, tilt: 0, kind, variant: this.plan.tint, look: kind === "slab" ? "floor" : this.look,
    });
  }

  private toWorld(u: number, v: number): { x: number; z: number } {
    return { x: this.plan.x + u * this.cos + v * this.sin, z: this.plan.z - u * this.sin + v * this.cos };
  }
}

/**
 * Splits a wall of `length` × `height` around its openings into solid rectangles
 * [s0, s1, bottom, top]. When every opening shares one height range (a row of windows), the
 * wall is a band below, a band above and piers between: fewer pieces than cutting it up
 * column by column.
 */
export function pieces(length: number, height: number, openings: readonly Opening[]): [number, number, number, number][] {
  const half = length / 2;
  const sorted = [...openings].sort((a, b) => a.s0 - b.s0);
  if (sorted.length === 0) return [[-half, half, 0, height]];
  const out: [number, number, number, number][] = [];
  const first = sorted[0]!;
  const shared = sorted.every((o) => o.bottom === first.bottom && o.top === first.top);
  if (shared) {
    if (first.bottom > 0) out.push([-half, half, 0, first.bottom]);
    if (first.top < height) out.push([-half, half, first.top, height]);
    let s = -half;
    for (const o of sorted) {
      if (o.s0 > s + 0.01) out.push([s, o.s0, first.bottom, first.top]);
      s = o.s1;
    }
    if (half > s + 0.01) out.push([s, half, first.bottom, first.top]);
    return out;
  }
  let s = -half;
  for (const o of sorted) {
    if (o.s0 > s + 0.01) out.push([s, o.s0, 0, height]);
    if (o.bottom > 0) out.push([o.s0, o.s1, 0, o.bottom]);
    if (o.top < height) out.push([o.s0, o.s1, o.top, height]);
    s = o.s1;
  }
  if (half > s + 0.01) out.push([s, half, 0, height]);
  return out;
}
