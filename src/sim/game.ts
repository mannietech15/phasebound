import { Vector2, Vector3 } from "three";
import { CHARACTERS, type CharacterDef } from "../characters";
import * as C from "../config";
import { generateArena, pushCircleOutOfBox, type ArenaLayout, type BoxSpec } from "./arena";
import { Fighter } from "./fighter";
import { segmentHit, type HitZone } from "./hitboxes";
import type { Physics, StaticHandle } from "./physics";
import { createRng, pick, type Rng } from "./rng";
import { Zone } from "./zone";

export interface Bullet {
  readonly id: number;
  readonly position: Vector3;
  /** Where the bullet was at the start of the last step, so the view can draw in between. */
  readonly previousPosition: Vector3;
  readonly velocity: Vector3;
  readonly owner: Fighter;
  life: number;
}

/** Nyra's Stone Ward: a wall that stands for a while, then sinks. */
export interface Ward {
  readonly id: number;
  readonly spec: BoxSpec;
  readonly handle: StaticHandle;
  life: number;
}

export interface KillEvent {
  killer: Fighter | null;
  victim: Fighter;
  cause: string;
}

/** Things that happened during a step, for the view to show. The rules never wait on them. */
export type GameEvent =
  | { kind: "hit"; at: Vector3; target: Fighter; zone: HitZone }
  | { kind: "impact"; at: Vector3 }
  | { kind: "hurt"; target: Fighter }
  | { kind: "dash"; fighter: Fighter; from: Vector3 }
  | { kind: "nova"; fighter: Fighter; at: Vector3 }
  | { kind: "heal"; fighter: Fighter }
  | { kind: "shot"; fighter: Fighter; from: Vector3; direction: Vector3 };

/**
 * Where the match is. Only `battle` and `over` exist so far; the lobby and the flight
 * arrive with the dropship in P4 (docs/07-match-flow.md).
 */
export type MatchPhase = "battle" | "over";

const BOT_NAMES = ["Orrin", "Tamsin", "Juno", "Bram", "Ilka", "Dax", "Mireille", "Ostap", "Wren", "Sefa"];

/** The match: every rule of the game lives here, with no input, rendering or DOM code. */
export class Game {
  readonly arena: ArenaLayout;
  readonly zone: Zone;
  readonly fighters: Fighter[] = [];
  readonly player: Fighter;
  readonly kills: KillEvent[] = [];
  readonly bullets: Bullet[] = [];
  readonly wards: Ward[] = [];
  time = 0;
  /** Set by the view to hear about hits, impacts and powers. Nothing listens in the sim. */
  onEvent: ((event: GameEvent) => void) | null = null;

  private readonly rng: Rng;
  private nextId = 1;

  constructor(playerDef: CharacterDef, readonly seed: number, readonly physics: Physics) {
    this.rng = createRng(seed);
    this.arena = generateArena(this.rng);
    for (const box of this.arena.boxes) physics.addBox(box);
    this.zone = new Zone(this.rng);

    const names = [...BOT_NAMES];
    const roster: { def: CharacterDef; name: string; isPlayer: boolean }[] = [
      { def: playerDef, name: "You", isPlayer: true },
    ];
    for (let i = 0; i < C.BOT_COUNT; i++) {
      const name = names.splice(Math.floor(this.rng() * names.length), 1)[0] ?? `Bot ${i + 1}`;
      roster.push({ def: pick(this.rng, CHARACTERS), name, isPlayer: false });
    }
    roster.forEach((entry, index) => {
      // Spread everyone around a circle, so nobody spawns next to an enemy.
      const angle = (index / roster.length) * Math.PI * 2 + this.rng() * 0.3;
      const spot = this.openPoint(this.rng, C.SPAWN_SCATTER, Math.cos(angle) * C.SPAWN_RING, Math.sin(angle) * C.SPAWN_RING);
      const fighter = new Fighter(index, entry.def, entry.name, entry.isPlayer, physics.addFighter(spot));
      fighter.position.copy(spot);
      fighter.previousPosition.copy(spot);
      fighter.yaw = Math.atan2(-spot.x, -spot.z); // face the centre
      fighter.previousYaw = fighter.yaw;
      this.fighters.push(fighter);
    });
    const player = this.fighters[0];
    if (!player) throw new Error("A match needs a player");
    this.player = player;
  }

  get aliveCount(): number {
    return this.fighters.filter((f) => f.alive).length;
  }

  get phase(): MatchPhase {
    return this.aliveCount <= 1 ? "over" : "battle";
  }

  /** For the screen: your match is over when you die or win. The rules play on without you. */
  get isOver(): boolean {
    return !this.player.alive || this.phase === "over";
  }

  /**
   * The one place that decides whether a fighter can take damage. P4 adds "not while still
   * in the dropship or under a parachute" here, and only here.
   */
  canBeHurt(fighter: Fighter): boolean {
    return fighter.alive && this.phase === "battle";
  }

  /** Placement: 1 for the winner. A dead fighter places at the number alive when they fell, plus 1. */
  placementOf(fighter: Fighter): number {
    if (fighter.alive) return this.aliveCount;
    const after = this.kills.findIndex((k) => k.victim === fighter);
    return this.fighters.length - after;
  }

  /** A random spot within `maxRadius` of a centre where a fighter fits without touching cover. */
  openPoint(rng: Rng, maxRadius: number, centerX = 0, centerZ = 0): Vector3 {
    const limit = this.arena.halfSize - 2;
    for (let attempt = 0; attempt < 50; attempt++) {
      const angle = rng() * Math.PI * 2;
      const dist = Math.sqrt(rng()) * maxRadius;
      const x = centerX + Math.cos(angle) * dist;
      const z = centerZ + Math.sin(angle) * dist;
      if (Math.abs(x) > limit || Math.abs(z) > limit) continue;
      if (!this.physics.isSolid({ x, y: C.FIGHTER_HEIGHT / 2, z }, C.FIGHTER_RADIUS)) return new Vector3(x, 0, z);
    }
    return new Vector3(centerX, 0, centerZ);
  }

  step(dt: number): void {
    this.time += dt;
    for (const fighter of this.fighters) {
      fighter.previousPosition.copy(fighter.position);
      fighter.previousYaw = fighter.yaw;
    }
    for (const bullet of this.bullets) bullet.previousPosition.copy(bullet.position);
    this.zone.update(dt);
    for (const fighter of this.fighters) if (fighter.alive) this.updateFighter(fighter, dt);
    this.updateBullets(dt);
    this.updateWards(dt);
  }

  damage(target: Fighter, amount: number, source: Fighter | null, cause: string): void {
    if (!this.canBeHurt(target)) return;
    target.healTimeLeft = 0; // damage breaks Tidemend
    target.health -= amount;
    if (source) this.emit({ kind: "hurt", target });
    if (target.health > 0) return;
    target.health = 0;
    target.alive = false;
    if (source && source !== target) source.kills++;
    this.kills.push({ killer: source, victim: target, cause });
  }

  dispose(): void {
    this.physics.dispose();
  }

  /**
   * Starts a jump if one was pressed recently and the fighter is (or just was) on the ground.
   * Both grace windows make jumping feel fair at the edge of cover and on landing (docs/03).
   */
  private updateJump(fighter: Fighter, dt: number): void {
    if (fighter.controls.jump) {
      fighter.jumpBuffer = C.JUMP_BUFFER_TIME;
      fighter.controls.jump = false;
    }
    fighter.coyoteTime = fighter.grounded ? C.JUMP_COYOTE_TIME : Math.max(0, fighter.coyoteTime - dt);
    if (fighter.jumpBuffer > 0 && fighter.coyoteTime > 0) {
      fighter.verticalSpeed = C.JUMP_SPEED;
      fighter.jumpBuffer = 0;
      fighter.coyoteTime = 0; // no second jump in the air
    }
    fighter.jumpBuffer = Math.max(0, fighter.jumpBuffer - dt);
  }

  private updateFighter(fighter: Fighter, dt: number): void {
    const { controls } = fighter;
    fighter.fireCooldown = Math.max(0, fighter.fireCooldown - dt);
    fighter.powerCooldown = Math.max(0, fighter.powerCooldown - dt);
    if (fighter.healTimeLeft > 0) {
      const share = Math.min(dt, fighter.healTimeLeft) / C.HEAL_DURATION;
      fighter.health = Math.min(fighter.def.maxHealth, fighter.health + C.HEAL_AMOUNT * share);
      fighter.healTimeLeft = Math.max(0, fighter.healTimeLeft - dt);
    }

    // Face the aim point.
    const aimX = controls.aimPoint.x - fighter.position.x;
    const aimZ = controls.aimPoint.z - fighter.position.z;
    if (aimX * aimX + aimZ * aimZ > 0.01) fighter.yaw = Math.atan2(aimX, aimZ);

    const delta = new Vector3();
    if (fighter.isDashing) {
      fighter.dashTimeLeft -= dt;
      const speed = C.DASH_DISTANCE / C.DASH_DURATION;
      delta.x = fighter.dashDirection.x * speed * dt;
      delta.z = fighter.dashDirection.y * speed * dt;
    } else {
      const move = controls.move.lengthSq() > 1 ? controls.move.clone().normalize() : controls.move;
      delta.x = move.x * fighter.def.speed * dt;
      delta.z = move.y * fighter.def.speed * dt;
    }
    this.addSeparation(fighter, delta);
    this.updateJump(fighter, dt);
    fighter.verticalSpeed -= C.GRAVITY * dt;
    delta.y = fighter.verticalSpeed * dt;
    // The physics sweeps the whole move, so even the dash can't pass through a wall.
    fighter.grounded = this.physics.moveFighter(fighter.body, fighter.position, delta);
    if (fighter.grounded && fighter.verticalSpeed < 0) fighter.verticalSpeed = 0;

    if (controls.power && fighter.powerCooldown === 0) this.usePower(fighter);
    if (controls.shoot && fighter.fireCooldown === 0 && !fighter.isDashing) this.shoot(fighter);

    if (!this.zone.contains(fighter.position.x, fighter.position.z)) {
      this.damage(fighter, this.zone.damagePerSecond * dt, null, "the zone");
    }
  }

  /** Fighters are solid to each other: overlapping pairs push apart as part of the move. */
  private addSeparation(fighter: Fighter, delta: Vector3): void {
    const min = C.FIGHTER_RADIUS * 2;
    for (const other of this.fighters) {
      if (other === fighter || !other.alive) continue;
      const dx = fighter.position.x - other.position.x;
      const dz = fighter.position.z - other.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist >= min || dist < 1e-6) continue;
      delta.x += (dx / dist) * (min - dist);
      delta.z += (dz / dist) * (min - dist);
    }
  }

  private shoot(fighter: Fighter): void {
    fighter.fireCooldown = fighter.controlledByBot ? C.BOT_FIRE_INTERVAL : C.PLAYER_FIRE_INTERVAL;
    const start = fighter.muzzle(new Vector3());
    const direction = fighter.controls.aimPoint.clone().sub(start);
    if (direction.lengthSq() < 0.01) return;
    direction.normalize();
    this.emit({ kind: "shot", fighter, from: start.clone(), direction: direction.clone() });
    this.bullets.push({
      id: this.nextId++,
      position: start,
      previousPosition: start.clone(),
      velocity: direction.multiplyScalar(C.BULLET_SPEED),
      owner: fighter,
      life: C.BULLET_LIFETIME,
    });
  }

  private updateBullets(dt: number): void {
    const from = new Vector3();
    const direction = new Vector3();
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const bullet = this.bullets[i]!;
      from.copy(bullet.position);
      bullet.position.addScaledVector(bullet.velocity, dt);
      bullet.life -= dt;
      const length = from.distanceTo(bullet.position);
      direction.copy(bullet.velocity).normalize();

      // Whatever the bullet reaches first along this step's path wins: a wall or a fighter.
      const wall = this.physics.raycast(from, direction, length);
      let target: Fighter | null = null;
      let targetZone: HitZone = "torso";
      let targetDistance = wall ?? Infinity;
      for (const fighter of this.fighters) {
        // Kael's Gale Step: bullets pass through a dashing fighter.
        if (fighter === bullet.owner || !fighter.alive || fighter.isDashing) continue;
        const hit = segmentHit(from, bullet.position, fighter.position);
        if (hit && hit.t * length < targetDistance) {
          target = fighter;
          targetZone = hit.zone;
          targetDistance = hit.t * length;
        }
      }

      let done = bullet.life <= 0;
      if (target) {
        const at = from.clone().addScaledVector(direction, targetDistance);
        const amount = C.BULLET_DAMAGE * (targetZone === "head" ? C.HEADSHOT_MULTIPLIER : 1);
        this.damage(target, amount, bullet.owner, "a shot");
        this.emit({ kind: "hit", at, target, zone: targetZone });
        done = true;
      } else if (wall !== null) {
        this.emit({ kind: "impact", at: from.clone().addScaledVector(direction, wall) });
        done = true;
      }
      if (done) this.bullets.splice(i, 1);
    }
  }

  private usePower(fighter: Fighter): void {
    fighter.powerCooldown = fighter.def.power.cooldown;
    const forward = new Vector2(Math.sin(fighter.yaw), Math.cos(fighter.yaw));
    switch (fighter.def.power.kind) {
      case "dash": {
        const direction = fighter.controls.move.lengthSq() > 0.01 ? fighter.controls.move : forward;
        fighter.dashDirection.copy(direction).normalize();
        fighter.dashTimeLeft = C.DASH_DURATION;
        this.emit({ kind: "dash", fighter, from: fighter.position.clone() });
        break;
      }
      case "wall": {
        this.raiseWard(fighter, forward);
        break;
      }
      case "heal": {
        fighter.healTimeLeft = C.HEAL_DURATION;
        this.emit({ kind: "heal", fighter });
        break;
      }
      case "nova": {
        this.emit({ kind: "nova", fighter, at: fighter.position.clone() });
        for (const other of this.fighters) {
          if (other === fighter || !other.alive) continue;
          const dx = other.position.x - fighter.position.x;
          const dz = other.position.z - fighter.position.z;
          const dist = Math.hypot(dx, dz);
          if (dist > C.NOVA_RADIUS) continue;
          // Full damage up close, less toward the edge of the ring.
          const amount = C.NOVA_DAMAGE * (1 - C.NOVA_EDGE_FALLOFF * (dist / C.NOVA_RADIUS));
          this.damage(other, amount, fighter, fighter.def.power.name);
          // Thrown back through the physics, so nobody is knocked into a wall.
          const push = C.NOVA_KNOCKBACK / Math.max(dist, 0.5);
          this.physics.moveFighter(other.body, other.position, new Vector3(dx * push, 0, dz * push));
        }
        break;
      }
    }
  }

  private raiseWard(fighter: Fighter, forward: Vector2): void {
    // The wall's long side runs across the aim direction.
    const spec: BoxSpec = {
      x: fighter.position.x + forward.x * C.WALL_DISTANCE,
      z: fighter.position.z + forward.y * C.WALL_DISTANCE,
      halfWidth: C.WALL_HALF_LENGTH,
      halfDepth: C.WALL_HALF_THICKNESS,
      height: C.WALL_HEIGHT,
      angle: fighter.yaw,
      kind: "ward",
      variant: 0,
    };
    this.wards.push({ id: this.nextId++, spec, handle: this.physics.addBox(spec), life: C.WALL_LIFETIME });
    // Anyone the wall rises under is pushed out to the nearest side.
    for (const other of this.fighters) {
      const out = pushCircleOutOfBox(other.position.x, other.position.z, C.FIGHTER_RADIUS, spec);
      if (!out) continue;
      other.position.x = out.x;
      other.position.z = out.z;
      this.physics.teleportFighter(other.body, other.position);
    }
  }

  private updateWards(dt: number): void {
    for (let i = this.wards.length - 1; i >= 0; i--) {
      const ward = this.wards[i]!;
      ward.life -= dt;
      if (ward.life <= 0) {
        this.physics.removeBox(ward.handle);
        this.wards.splice(i, 1);
      }
    }
  }

  private emit(event: GameEvent): void {
    this.onEvent?.(event);
  }
}
