import RAPIER from "@dimforge/rapier3d-compat";
import * as C from "../config";
import type { BoxSpec } from "./arena";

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

/**
 * Everything the rules need from collision. The game only talks to this interface, so the
 * engine behind it can change without touching the rules (docs/04-architecture.md).
 */
export interface Physics {
  addBox(spec: BoxSpec): StaticHandle;
  removeBox(handle: StaticHandle): void;
  addFighter(feet: Vec3): FighterBody;
  /**
   * Moves a fighter from `feet` by `delta`, sliding along walls instead of passing through.
   * Writes the new feet position into `feet` and returns true if the fighter is on the ground.
   */
  moveFighter(body: FighterBody, feet: Vec3, delta: Vec3): boolean;
  /** Places a fighter without collision checks (spawning, or being pushed out of a new wall). */
  teleportFighter(body: FighterBody, feet: Vec3): void;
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

/** The Rapier implementation of `Physics`. */
export class RapierPhysics implements Physics {
  private readonly world: RAPIER.World;
  private readonly controller: RAPIER.KinematicCharacterController;
  private readonly boxes = new Map<number, RAPIER.Collider>();
  private readonly fighters = new Map<number, RAPIER.Collider>();
  private nextId = 1;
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
    // The ground: a huge, thin slab whose top is at y = 0.
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(1000, 0.5, 1000).setTranslation(0, -0.5, 0).setCollisionGroups(WORLD_GROUPS),
    );
  }

  addBox(spec: BoxSpec): StaticHandle {
    const half = spec.angle / 2;
    const collider = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(spec.halfWidth, spec.height / 2, spec.halfDepth)
        .setTranslation(spec.x, spec.height / 2, spec.z)
        .setRotation({ x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) })
        .setCollisionGroups(WORLD_GROUPS),
    );
    this.dirty = true;
    const id = this.nextId++;
    this.boxes.set(id, collider);
    return { id, spec };
  }

  removeBox(handle: StaticHandle): void {
    const collider = this.boxes.get(handle.id);
    if (!collider) return;
    this.world.removeCollider(collider, false);
    this.boxes.delete(handle.id);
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

  moveFighter(body: FighterBody, feet: Vec3, delta: Vec3): boolean {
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
    return grounded;
  }

  teleportFighter(body: FighterBody, feet: Vec3): void {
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
