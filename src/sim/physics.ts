import RAPIER from "@dimforge/rapier3d-compat";
import * as C from "../config";
import { type BoxSpec, boxCorners } from "./boxes";
import { groundHeight, type Heightfield } from "./island";

/** A point or direction. Plain numbers, so the rules don't depend on a maths library here. */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** A solid box placed in the physics world. */
export interface StaticHandle {
  readonly id: number;
  readonly spec: BoxSpec;
}

/** One fighter's body in the physics world. */
export interface FighterBody {
  readonly id: number;
}

/** One drivable car's body in the physics world. */
export interface VehicleBody {
  readonly id: number;
}

/**
 * Everything the rules need from collision. The game only talks to this interface, so the
 * engine behind it can change without touching the rules (docs/04-architecture.md).
 */
export interface Physics {
  /** The island's ground. Call once, before anything moves. */
  setGround(ground: Heightfield): void;
  addBox(spec: BoxSpec): StaticHandle;
  /** Many boxes that never move or go away (an island's buildings and cover), added at once. */
  addStaticBoxes(specs: readonly BoxSpec[]): void;
  removeBox(handle: StaticHandle): void;
  addFighter(feet: Vec3): FighterBody;
  /**
   * Moves a fighter from `feet` by `delta`, sliding along walls instead of passing through.
   * Writes the new feet position into `feet` and returns true if the fighter is on the ground.
   */
  moveFighter(body: FighterBody, feet: Vec3, delta: Vec3): boolean;
  /** Places a fighter without collision checks (spawning, or being pushed out of a new wall). */
  teleportFighter(body: FighterBody, feet: Vec3): void;
  /**
   * Adds a car whose middle stands on the ground at `at`, pointing along `yaw` (0 faces +z).
   * It is solid like a wall: fighters, bullets and sight lines all stop at it.
   */
  addVehicle(at: Vec3, yaw: number): VehicleBody;
  /**
   * Drives a car: turns it to `yaw` if it fits there (otherwise it keeps its old heading), then
   * moves it by (dx, dz), sliding along anything solid. The ground never stops it: it follows the
   * ground's height. Writes the new spot into `at` and returns the heading it ended with.
   */
  moveVehicle(body: VehicleBody, at: Vec3, yaw: number, dx: number, dz: number): number;
  /** Distance from `origin` along the unit vector `direction` to the first solid, or null. */
  raycast(origin: Vec3, direction: Vec3, maxDistance: number): number | null;
  /** True if nothing solid lies between the two points. */
  lineOfSight(from: Vec3, to: Vec3): boolean;
  /** True if a small ball at `point` overlaps anything solid. */
  isSolid(point: Vec3, radius?: number): boolean;
  /** Frees the engine's memory. The object can't be used afterwards. */
  dispose(): void;
}

let ready = false;

/** Loads the physics engine (WebAssembly). Await it once before creating any `RapierPhysics`. */
export async function initPhysics(): Promise<void> {
  if (ready) return;
  await RAPIER.init();
  ready = true;
}

// Collision groups: the world collides with everything; fighters only with the world, so
// fighters don't block each other's physics (the rules separate them) and never stop rays.
const WORLD = 0x0001;
const FIGHTER = 0x0002;
const WORLD_GROUPS = (WORLD << 16) | 0xffff;
const FIGHTER_GROUPS = (FIGHTER << 16) | WORLD;
/** Used by every query: it only sees the world. */
const WORLD_ONLY = (WORLD << 16) | WORLD;

/** Capsule shape for a fighter: the cylinder part's half height, from total height and radius. */
const CAPSULE_HALF = (C.FIGHTER_HEIGHT - 2 * C.FIGHTER_RADIUS) / 2;
/** From the feet up to the capsule's centre. */
const FEET_TO_CENTRE = CAPSULE_HALF + C.FIGHTER_RADIUS;

/** A box's turn about the vertical (angle), then its tilt about its own x axis so +z rises. */
function boxRotation(spec: BoxSpec): { x: number; y: number; z: number; w: number } {
  const sy = Math.sin(spec.angle / 2);
  const cy = Math.cos(spec.angle / 2);
  const sx = Math.sin(-spec.tilt / 2);
  const cx = Math.cos(-spec.tilt / 2);
  return { x: cy * sx, y: sy * cx, z: -sy * sx, w: cy * cx };
}

/** A turn about the vertical axis by `yaw`, so +z points along (sin yaw, cos yaw). */
function yawRotation(yaw: number): { x: number; y: number; z: number; w: number } {
  return { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
}

/** The Rapier implementation of `Physics`. */
export class RapierPhysics implements Physics {
  private readonly world: RAPIER.World;
  private readonly controller: RAPIER.KinematicCharacterController;
  private readonly boxes = new Map<number, RAPIER.Collider>();
  private readonly fighters = new Map<number, RAPIER.Collider>();
  private readonly vehicles = new Map<number, { collider: RAPIER.Collider; x: number; z: number; yaw: number }>();
  /** Cars move with their own controller: no slope climbing or snapping, only sliding along walls. */
  private readonly vehicleController: RAPIER.KinematicCharacterController;
  private readonly vehicleShape: RAPIER.Cuboid;
  private groundCollider: RAPIER.Collider | null = null;
  private nextId = 1;
  private ground: Heightfield | null = null;
  /** Every box's bounds, by grid cell, so the open-ground fast path can see what's near. */
  private readonly boxGrid = new BoxGrid();
  /** Whether each fighter ended its last move on the ground. */
  private readonly onGround = new Map<number, boolean>();
  private readonly identity = { x: 0, y: 0, z: 0, w: 1 };
  /**
   * Rapier only sees added or removed colliders in queries after a world step. Instead of
   * remembering to step everywhere, queries step first whenever something changed.
   */
  private dirty = true;

  constructor() {
    if (!ready) throw new Error("Call initPhysics() before creating RapierPhysics");
    // Gravity is applied by our own movement code, so the engine's is zero.
    this.world = new RAPIER.World({ x: 0, y: 0, z: 0 });
    this.controller = this.world.createCharacterController(C.CONTROLLER_SKIN);
    this.controller.setSlideEnabled(true);
    if (C.SNAP_TO_GROUND > 0) this.controller.enableSnapToGround(C.SNAP_TO_GROUND);
    this.controller.setMaxSlopeClimbAngle((C.MAX_SLOPE_DEGREES * Math.PI) / 180);
    this.vehicleController = this.world.createCharacterController(C.CONTROLLER_SKIN);
    this.vehicleController.setSlideEnabled(true);
    this.vehicleShape = new RAPIER.Cuboid(C.VEHICLE.width / 2, (C.VEHICLE.bodyTop - C.VEHICLE.clearance) / 2, C.VEHICLE.length / 2);
  }

  setGround(ground: Heightfield): void {
    // A triangle mesh, not Rapier's heightfield shape: the character controller was about
    // twice as slow on the heightfield (measured), and the triangles match the bots'
    // navigation mesh exactly. FIX_INTERNAL_EDGES stops snags where triangles meet.
    const n = ground.samples;
    const step = ground.size / ground.cells;
    const vertices = new Float32Array(n * n * 3);
    for (let ix = 0; ix < n; ix++) {
      for (let iz = 0; iz < n; iz++) {
        const k = (ix * n + iz) * 3;
        vertices[k] = -ground.size / 2 + ix * step;
        vertices[k + 1] = ground.heights[ix * n + iz]!;
        vertices[k + 2] = -ground.size / 2 + iz * step;
      }
    }
    const indices: number[] = [];
    const h = ground.heights;
    for (let ix = 0; ix < ground.cells; ix++) {
      for (let iz = 0; iz < ground.cells; iz++) {
        const a = ix * n + iz;
        const b = (ix + 1) * n + iz;
        if (Math.max(h[a]!, h[a + 1]!, h[b]!, h[b + 1]!) < C.PHYSICS_GROUND_SKIP_BELOW) continue;
        indices.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
    this.groundCollider = this.world.createCollider(
      RAPIER.ColliderDesc.trimesh(vertices, new Uint32Array(indices), RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES)
        .setCollisionGroups(WORLD_GROUPS),
    );
    this.ground = ground;
    this.dirty = true;
  }

  addBox(spec: BoxSpec): StaticHandle {
    const collider = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(spec.halfWidth, spec.height / 2, spec.halfDepth)
        .setTranslation(spec.x, spec.y + spec.height / 2, spec.z)
        .setRotation(boxRotation(spec))
        .setCollisionGroups(WORLD_GROUPS),
    );
    this.dirty = true;
    const id = this.nextId++;
    this.boxes.set(id, collider);
    this.boxGrid.add(id, spec);
    return { id, spec };
  }

  addStaticBoxes(specs: readonly BoxSpec[]): void {
    // Thousands of separate colliders made every character move slow, however far away they
    // were (measured: about 4x slower with an island's 6,000 boxes). Grouped into one compound
    // shape per patch of ground, each with its own internal tree, moves stay cheap.
    const cells = new Map<string, BoxSpec[]>();
    for (const spec of specs) {
      const key = `${Math.floor(spec.x / C.PHYSICS_CELL)},${Math.floor(spec.z / C.PHYSICS_CELL)}`;
      const cell = cells.get(key);
      if (cell) cell.push(spec);
      else cells.set(key, [spec]);
    }
    for (const spec of specs) this.boxGrid.add(0, spec);
    for (const group of cells.values()) {
      const origin = group[0]!;
      const shapes = group.map((spec) => new RAPIER.Cuboid(spec.halfWidth, spec.height / 2, spec.halfDepth));
      const positions = group.map((spec) => ({ x: spec.x - origin.x, y: spec.y + spec.height / 2, z: spec.z - origin.z }));
      const rotations = group.map(boxRotation);
      this.world.createCollider(
        RAPIER.ColliderDesc.compound(shapes, positions, rotations)
          .setTranslation(origin.x, 0, origin.z)
          .setCollisionGroups(WORLD_GROUPS),
      );
    }
    this.dirty = true;
  }

  removeBox(handle: StaticHandle): void {
    const collider = this.boxes.get(handle.id);
    if (!collider) return;
    this.world.removeCollider(collider, false);
    this.boxes.delete(handle.id);
    this.boxGrid.remove(handle.id);
    this.dirty = true;
  }

  addFighter(feet: Vec3): FighterBody {
    const collider = this.world.createCollider(
      RAPIER.ColliderDesc.capsule(CAPSULE_HALF, C.FIGHTER_RADIUS)
        .setTranslation(feet.x, feet.y + FEET_TO_CENTRE, feet.z)
        .setCollisionGroups(FIGHTER_GROUPS),
    );
    const id = this.nextId++;
    this.fighters.set(id, collider);
    this.dirty = true;
    return { id };
  }

  addVehicle(at: Vec3, yaw: number): VehicleBody {
    const y = this.vehicleHeight(at);
    const collider = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(this.vehicleShape.halfExtents.x, this.vehicleShape.halfExtents.y, this.vehicleShape.halfExtents.z)
        .setTranslation(at.x, y, at.z)
        .setRotation(yawRotation(yaw))
        .setCollisionGroups(WORLD_GROUPS),
    );
    const id = this.nextId++;
    this.vehicles.set(id, { collider, x: at.x, z: at.z, yaw });
    this.dirty = true;
    return { id };
  }

  moveVehicle(body: VehicleBody, at: Vec3, yaw: number, dx: number, dz: number): number {
    const car = this.vehicles.get(body.id);
    if (!car) throw new Error(`Unknown vehicle body ${body.id}`);
    this.refresh();
    const notGround = (other: RAPIER.Collider): boolean => other.handle !== this.groundCollider?.handle;
    const centre = { x: car.x, y: this.vehicleHeight(car), z: car.z };
    car.collider.setTranslation(centre);
    // Turn only into free space: turning beside a wall must not push the car into it.
    if (yaw !== car.yaw) {
      let blocked = false;
      this.world.intersectionsWithShape(centre, yawRotation(yaw), this.vehicleShape, () => {
        blocked = true;
        return false;
      }, undefined, WORLD_ONLY, car.collider, undefined, notGround);
      if (!blocked) car.yaw = yaw;
    }
    car.collider.setRotation(yawRotation(car.yaw));
    this.vehicleController.computeColliderMovement(car.collider, { x: dx, y: 0, z: dz }, undefined, WORLD_ONLY, notGround);
    const moved = this.vehicleController.computedMovement();
    car.x += moved.x;
    car.z += moved.z;
    at.x = car.x;
    at.z = car.z;
    at.y = this.ground ? groundHeight(this.ground, car.x, car.z) : at.y;
    car.collider.setTranslation({ x: car.x, y: this.vehicleHeight(car), z: car.z });
    this.dirty = true;
    return car.yaw;
  }

  /** The car body's centre height: its solid part sits above the wheels. */
  private vehicleHeight(at: { x: number; z: number }): number {
    const ground = this.ground ? groundHeight(this.ground, at.x, at.z) : 0;
    return ground + (C.VEHICLE.clearance + C.VEHICLE.bodyTop) / 2;
  }

  /** True if a car is within `reach` of the box from (minX, minZ) to (maxX, maxZ). */
  private vehicleNear(minX: number, maxX: number, minZ: number, maxZ: number): boolean {
    const r = Math.hypot(C.VEHICLE.length, C.VEHICLE.width) / 2;
    for (const car of this.vehicles.values()) {
      if (car.x + r >= minX && car.x - r <= maxX && car.z + r >= minZ && car.z - r <= maxZ) return true;
    }
    return false;
  }

  moveFighter(body: FighterBody, feet: Vec3, delta: Vec3): boolean {
    if (this.walkOpenGround(body, feet, delta)) return true;
    this.refresh();
    const collider = this.fighterCollider(body);
    collider.setTranslation({ x: feet.x, y: feet.y + FEET_TO_CENTRE, z: feet.z });
    // Sideways and up/down are moved separately. Combined in one move, a fighter pushing into
    // a wall slowly sinks through the floor (measured: 0.3 m, then stuck). Separately, it
    // doesn't. The sideways move also reports whether the fighter stands on something, so the
    // up/down move is only needed while falling or rising: one call per step on the ground.
    this.applyMove(collider, feet, delta.x, 0, delta.z);
    let grounded = this.controller.computedGrounded();
    if (delta.y > 0 || !grounded) {
      this.applyMove(collider, feet, 0, delta.y, 0);
      grounded = this.controller.computedGrounded();
    }
    this.onGround.set(body.id, grounded);
    return grounded;
  }

  /**
   * The fast path: a fighter standing on open ground, with nothing solid in reach, simply
   * follows the ground's triangles. Returns false (and moves nothing) whenever the full
   * capsule sweep is needed: in the air, near any box, or on ground too steep to walk.
   */
  private walkOpenGround(body: FighterBody, feet: Vec3, delta: Vec3): boolean {
    const { ground } = this;
    if (!ground || delta.y > 0 || this.onGround.get(body.id) !== true) return false;
    const here = groundHeight(ground, feet.x, feet.z);
    if (Math.abs(feet.y - (here + C.CONTROLLER_SKIN)) > 0.05) return false; // standing on something else
    const x = feet.x + delta.x;
    const z = feet.z + delta.z;
    const reach = C.FIGHTER_RADIUS + C.OPEN_GROUND_MARGIN;
    if (this.boxGrid.near(Math.min(feet.x, x) - reach, Math.max(feet.x, x) + reach,
      Math.min(feet.z, z) - reach, Math.max(feet.z, z) + reach, feet.y - 1, feet.y + C.FIGHTER_HEIGHT + 1)) return false;
    if (this.vehicleNear(Math.min(feet.x, x) - reach, Math.max(feet.x, x) + reach,
      Math.min(feet.z, z) - reach, Math.max(feet.z, z) + reach)) return false;
    const there = groundHeight(ground, x, z);
    const across = Math.hypot(delta.x, delta.z);
    const maxRise = Math.tan((C.MAX_SLOPE_DEGREES * Math.PI) / 180) * across;
    // Too steep up (the sweep slides), or a drop the snap wouldn't follow (the fighter falls).
    if (there - here > maxRise || here - there > C.SNAP_TO_GROUND + maxRise) return false;
    feet.x = x;
    feet.z = z;
    feet.y = there + C.CONTROLLER_SKIN;
    return true;
  }

  teleportFighter(body: FighterBody, feet: Vec3): void {
    this.onGround.set(body.id, false); // let the full sweep find the ground again
    this.fighterCollider(body).setTranslation({ x: feet.x, y: feet.y + FEET_TO_CENTRE, z: feet.z });
  }

  raycast(origin: Vec3, direction: Vec3, maxDistance: number): number | null {
    this.refresh();
    const hit = this.world.castRay(new RAPIER.Ray(origin, direction), maxDistance, true, undefined, WORLD_ONLY);
    return hit ? hit.timeOfImpact : null;
  }

  lineOfSight(from: Vec3, to: Vec3): boolean {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const length = Math.hypot(dx, dy, dz);
    if (length < 1e-6) return true;
    const hit = this.raycast(from, { x: dx / length, y: dy / length, z: dz / length }, length);
    return hit === null;
  }

  isSolid(point: Vec3, radius = 0.1): boolean {
    this.refresh();
    let found = false;
    this.world.intersectionsWithShape(point, this.identity, new RAPIER.Ball(radius), () => {
      found = true;
      return false; // stop at the first overlap
    }, undefined, WORLD_ONLY);
    return found;
  }

  dispose(): void {
    this.world.free();
  }

  private applyMove(collider: RAPIER.Collider, feet: Vec3, x: number, y: number, z: number): void {
    this.controller.computeColliderMovement(collider, { x, y, z }, undefined, WORLD_ONLY);
    const moved = this.controller.computedMovement();
    feet.x += moved.x;
    feet.y += moved.y;
    feet.z += moved.z;
    collider.setTranslation({ x: feet.x, y: feet.y + FEET_TO_CENTRE, z: feet.z });
  }

  private refresh(): void {
    if (!this.dirty) return;
    this.world.step();
    this.dirty = false;
  }

  private fighterCollider(body: FighterBody): RAPIER.Collider {
    const collider = this.fighters.get(body.id);
    if (!collider) throw new Error(`Unknown fighter body ${body.id}`);
    return collider;
  }
}

/**
 * Box bounds bucketed on a flat grid. Answers "is any box near here?" without asking the
 * physics engine, which is what makes the open-ground fast path cheap.
 *
 * Boxes added with owner 0 stay for the whole match. Others (Nyra's walls) are taken out of
 * their cells when removed and their slot is reused, so a long match doesn't leave a growing
 * trail of dead entries for every query to step over.
 */
export class BoxGrid {
  private readonly cells = new Map<number, number[]>();
  /** Bounds per entry (minX, maxX, minY, maxY, minZ, maxZ); null for a freed slot. */
  private readonly bounds: (number[] | null)[] = [];
  private readonly freeSlots: number[] = [];
  /** The entries of each removable owner. */
  private readonly byOwner = new Map<number, number[]>();

  /** How many boxes the grid holds. */
  get size(): number {
    return this.bounds.length - this.freeSlots.length;
  }

  add(owner: number, spec: BoxSpec): void {
    const corners = boxCorners(spec);
    const b = [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity];
    for (let i = 0; i < corners.length; i += 3) {
      b[0] = Math.min(b[0]!, corners[i]!);
      b[1] = Math.max(b[1]!, corners[i]!);
      b[2] = Math.min(b[2]!, corners[i + 1]!);
      b[3] = Math.max(b[3]!, corners[i + 1]!);
      b[4] = Math.min(b[4]!, corners[i + 2]!);
      b[5] = Math.max(b[5]!, corners[i + 2]!);
    }
    const index = this.freeSlots.pop() ?? this.bounds.length;
    this.bounds[index] = b;
    if (owner !== 0) {
      const owned = this.byOwner.get(owner);
      if (owned) owned.push(index);
      else this.byOwner.set(owner, [index]);
    }
    this.forCells(b[0]!, b[1]!, b[4]!, b[5]!, (key) => {
      const cell = this.cells.get(key);
      if (cell) cell.push(index);
      else this.cells.set(key, [index]);
    });
  }

  /** Forgets the boxes added with this owner id (Nyra's wall sinking). Owner 0 is permanent. */
  remove(owner: number): void {
    const owned = this.byOwner.get(owner);
    if (!owned) return;
    this.byOwner.delete(owner);
    for (const index of owned) {
      const b = this.bounds[index];
      if (!b) continue;
      this.forCells(b[0]!, b[1]!, b[4]!, b[5]!, (key) => {
        const cell = this.cells.get(key);
        if (!cell) return;
        const at = cell.indexOf(index);
        if (at >= 0) cell.splice(at, 1);
        if (cell.length === 0) this.cells.delete(key);
      });
      this.bounds[index] = null;
      this.freeSlots.push(index);
    }
  }

  near(minX: number, maxX: number, minZ: number, maxZ: number, minY: number, maxY: number): boolean {
    let found = false;
    this.forCells(minX, maxX, minZ, maxZ, (key) => {
      if (found) return;
      for (const i of this.cells.get(key) ?? []) {
        const b = this.bounds[i];
        if (!b) continue;
        if (b[0]! <= maxX && b[1]! >= minX && b[4]! <= maxZ && b[5]! >= minZ && b[2]! <= maxY && b[3]! >= minY) {
          found = true;
          return;
        }
      }
    });
    return found;
  }

  private forCells(minX: number, maxX: number, minZ: number, maxZ: number, visit: (key: number) => void): void {
    const size = C.BOX_GRID_CELL;
    for (let cx = Math.floor(minX / size); cx <= Math.floor(maxX / size); cx++) {
      for (let cz = Math.floor(minZ / size); cz <= Math.floor(maxZ / size); cz++) visit(cx * 100003 + cz);
    }
  }
}
