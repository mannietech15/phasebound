import { Vector2, Vector3 } from "three";
import { CHARACTERS, defaultLoadout, POWER_LIST, type CharacterDef, type Loadout } from "../characters";
import * as C from "../config";
import { WEAPONS } from "../weapons";
import { pushCircleOutOfBox, type BoxSpec } from "./boxes";
import { Fighter } from "./fighter";
import { segmentHit, type HitZone } from "./hitboxes";
import { edgeRadius, groundHeight, isPlayable, type IslandLayout } from "./island";
import type { Physics, StaticHandle } from "./physics";
import { createRng, pick, type Rng } from "./rng";
import { VehicleSystem, type VehicleEvent } from "./vehicle";
import { Zone } from "./zone";

export interface Bullet {
  readonly id: number;
  readonly position: Vector3;
  /** Where the bullet was at the start of the last step, so the view can draw in between. */
  readonly previousPosition: Vector3;
  readonly velocity: Vector3;
  readonly owner: Fighter;
  /** Damage on a body hit (the gun's), before the headshot bonus. */
  readonly damage: number;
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
  | { kind: "shot"; fighter: Fighter; from: Vector3; direction: Vector3 }
  | { kind: "jump"; fighter: Fighter }
  | { kind: "chute"; fighter: Fighter }
  | { kind: "land"; fighter: Fighter }
  | VehicleEvent;

/**
 * Where the match is: the dropship crossing the island, the battle (from the jump on), or
 * over (docs/07-match-flow.md).
 */
export type MatchPhase = "flight" | "battle" | "over";

/** The dropship's straight path across the island, from the sea on one side to the other. */
export interface Flight {
  /** Where the ship is when the match starts: over the sea, at its cruising height. */
  readonly start: Vector3;
  /** Its heading (a unit vector, x and z). */
  readonly direction: Vector2;
  /** When the doors open (seconds into the match): from then on anyone can jump. */
  readonly doorsOpen: number;
  /** When anyone still aboard is dropped, before the ship leaves the island. */
  readonly lastCall: number;
}

export interface MatchOptions {
  /** Your gun and power. Default: your fighter's own. */
  readonly loadout?: Loadout;
  /** Start in the dropship and drop (default), or with everyone already on the ground. */
  readonly drop?: boolean;
}

const DOWN = { x: 0, y: -1, z: 0 };

const BOT_NAMES = [
  "Orrin", "Tamsin", "Juno", "Bram", "Ilka", "Dax", "Mireille", "Ostap", "Wren", "Sefa", "Corvin", "Lysa",
  "Teodor", "Anouk", "Riven", "Halla", "Pim", "Zarek", "Noor", "Quill", "Ember", "Soren", "Vada", "Kito",
];

/** The match: every rule of the game lives here, with no input, rendering or DOM code. */
export class Game {
  readonly zone: Zone;
  readonly fighters: Fighter[] = [];
  readonly player: Fighter;
  readonly kills: KillEvent[] = [];
  readonly bullets: Bullet[] = [];
  readonly wards: Ward[] = [];
  /** The drivable cars. */
  readonly vehicles: VehicleSystem;
  time = 0;
  /** Set by the view to hear about hits, impacts and powers. Nothing listens in the sim. */
  onEvent: ((event: GameEvent) => void) | null = null;

  /** The dropship's path, or null when the match started on the ground. */
  readonly flight: Flight | null;

  private readonly rng: Rng;
  /** Bullet spread has its own sequence, so shooting never changes where the zone goes. */
  private readonly shotRng: Rng;
  private nextId = 1;
  /** Each fighter's place along the dropship's hull: metres along it, and to the side. */
  private readonly seats = new Map<Fighter, { along: number; side: number }>();

  constructor(playerDef: CharacterDef, readonly seed: number, readonly physics: Physics, readonly island: IslandLayout,
    options: MatchOptions = {}) {
    this.rng = createRng(seed);
    this.shotRng = createRng(seed ^ 0x5407);
    physics.setGround(island.ground);
    physics.addStaticBoxes(island.boxes);
    // Before anyone spawns, so nobody starts inside a car.
    this.vehicles = new VehicleSystem(physics, island, this.fighters, {
      damage: (target, amount, source, cause) => this.damage(target, amount, source, cause),
      emit: (event) => this.emit(event),
    });
    this.zone = new Zone(this.rng, island.zoneRadius, (x, z) => isPlayable(island, x, z));

    const names = [...BOT_NAMES];
    const roster: { def: CharacterDef; name: string; isPlayer: boolean; loadout: Loadout }[] = [
      { def: playerDef, name: "You", isPlayer: true, loadout: options.loadout ?? defaultLoadout(playerDef) },
    ];
    for (let i = 0; i < C.BOT_COUNT; i++) {
      const name = names.splice(Math.floor(this.rng() * names.length), 1)[0] ?? `Bot ${i + 1}`;
      // Bots take any gun and any power, so every pairing gets played (and balanced).
      const loadout = { weapon: pick(this.rng, WEAPONS), power: pick(this.rng, POWER_LIST) };
      roster.push({ def: pick(this.rng, CHARACTERS), name, isPlayer: false, loadout });
    }
    this.flight = options.drop === false ? null : this.planFlight();
    const spawns = this.flight ? [] : this.spawnPoints(roster.length);
    roster.forEach((entry, index) => {
      const seat = { along: (index / (roster.length - 1) - 0.5) * C.DROP.hullSpread, side: (this.rng() - 0.5) * C.DROP.sideSpread };
      const spot = spawns[index] ?? this.seatPosition(seat, 0, new Vector3());
      const fighter = new Fighter(index, entry.def, entry.name, entry.isPlayer, physics.addFighter(spot), entry.loadout);
      fighter.position.copy(spot);
      fighter.previousPosition.copy(spot);
      if (this.flight) {
        fighter.sky = "ship";
        fighter.yaw = Math.atan2(this.flight.direction.x, this.flight.direction.y);
        this.seats.set(fighter, seat);
      } else {
        fighter.yaw = Math.atan2(-spot.x, -spot.z); // face the middle of the island
      }
      fighter.previousYaw = fighter.yaw;
      this.fighters.push(fighter);
    });
    const player = this.fighters[0];
    if (!player) throw new Error("A match needs a player");
    this.player = player;
  }

  /** Where the dropship is at a time (seconds into the match; it keeps flying after the jump). */
  shipPosition(time: number, out: Vector3): Vector3 {
    if (!this.flight) return out.set(0, C.DROP.altitude, 0);
    const { start, direction } = this.flight;
    const travelled = C.DROP.shipSpeed * time;
    return out.set(start.x + direction.x * travelled, start.y, start.z + direction.y * travelled);
  }

  /**
   * A straight line at a random angle, through a point over land near the middle, from the sea
   * beyond one coast to the sea beyond the other, so the drop lands somewhere new each match.
   */
  private planFlight(): Flight {
    const reach = this.island.zoneRadius * C.DROP.routeReach;
    let midX = 0;
    let midZ = 0;
    for (let attempt = 0; attempt < 40; attempt++) {
      const angle = this.rng() * Math.PI * 2;
      const r = Math.sqrt(this.rng()) * reach;
      midX = Math.cos(angle) * r;
      midZ = Math.sin(angle) * r;
      if (isPlayable(this.island, midX, midZ)) break;
    }
    const heading = this.rng() * Math.PI * 2;
    const direction = new Vector2(Math.sin(heading), Math.cos(heading));
    // The line passes the island's middle at `side` metres. It crosses the island's circle
    // `half` metres either side of that closest point, and the sea circle `halfSea` metres.
    const radius = this.island.zoneRadius;
    const ahead = midX * direction.x + midZ * direction.y;
    const side = Math.abs(midX * direction.y - midZ * direction.x);
    const half = Math.sqrt(Math.max(0, radius * radius - side * side));
    const halfSea = Math.sqrt((radius + C.DROP.entryMargin) ** 2 - side * side);
    // Start out at sea, behind the closest point; the last call comes before the far coast.
    const closestX = midX - direction.x * ahead;
    const closestZ = midZ - direction.y * ahead;
    const start = new Vector3(closestX - direction.x * halfSea, C.DROP.altitude, closestZ - direction.y * halfSea);
    const lastCall = (halfSea + half * C.DROP.lastCall) / C.DROP.shipSpeed;
    return { start, direction, doorsOpen: C.DROP.doorsOpenAfter, lastCall };
  }

  /** How far along its route the ship has flown at a time (m). */
  shipAlong(time: number): number {
    return C.DROP.shipSpeed * time;
  }

  /** How far along the route a point lies (m from the start, measured on the route line). */
  routeAlong(x: number, z: number): number {
    if (!this.flight) return 0;
    const { start, direction } = this.flight;
    return (x - start.x) * direction.x + (z - start.z) * direction.y;
  }

  /** Whether the doors are open, so riders may jump. */
  get doorsOpen(): boolean {
    return this.flight !== null && this.time >= this.flight.doorsOpen;
  }

  private seatPosition(seat: { along: number; side: number }, time: number, out: Vector3): Vector3 {
    this.shipPosition(time, out);
    const d = this.flight?.direction ?? new Vector2(0, 1);
    out.x += d.x * seat.along - d.y * seat.side;
    out.z += d.y * seat.along + d.x * seat.side;
    return out;
  }

  get aliveCount(): number {
    return this.fighters.filter((f) => f.alive).length;
  }

  get phase(): MatchPhase {
    if (this.aliveCount <= 1) return "over";
    if (this.flight && this.time < this.flight.doorsOpen) return "flight";
    return "battle";
  }

  /** For the screen: your match is over when you die or win. The rules play on without you. */
  get isOver(): boolean {
    return !this.player.alive || this.phase === "over";
  }

  /**
   * The one place that decides whether a fighter can take damage: alive, the battle on, and
   * on the ground. Nobody can be hurt in the dropship, diving or under a parachute.
   */
  canBeHurt(fighter: Fighter): boolean {
    return fighter.alive && this.phase === "battle" && !fighter.inSky;
  }

  /** Placement: 1 for the winner. A dead fighter places at the number alive when they fell, plus 1. */
  placementOf(fighter: Fighter): number {
    if (fighter.alive) return this.aliveCount;
    const after = this.kills.findIndex((k) => k.victim === fighter);
    return this.fighters.length - after;
  }

  /**
   * A random spot within `maxRadius` of a centre where a fighter can stand on dry ground
   * without touching anything solid, or null if none turned up.
   */
  openPoint(rng: Rng, maxRadius: number, centerX = 0, centerZ = 0): Vector3 | null {
    for (let attempt = 0; attempt < 50; attempt++) {
      const angle = rng() * Math.PI * 2;
      const dist = Math.sqrt(rng()) * maxRadius;
      const x = centerX + Math.cos(angle) * dist;
      const z = centerZ + Math.sin(angle) * dist;
      const point = this.standingPoint(x, z);
      if (point) return point;
    }
    return null;
  }

  /** The ground at (x, z) if a fighter fits there on dry land, else null. */
  private standingPoint(x: number, z: number): Vector3 | null {
    if (!isPlayable(this.island, x, z)) return null;
    const y = groundHeight(this.island.ground, x, z);
    if (y < C.ISLAND.waterLevel + 0.2) return null;
    if (this.physics.isSolid({ x, y: y + C.FIGHTER_HEIGHT / 2 + 0.1, z }, C.FIGHTER_RADIUS)) return null;
    return new Vector3(x, y + 0.05, z);
  }

  /** Spawns spread over the island, at least ISLAND.spawnGap apart (less if they don't fit). */
  private spawnPoints(count: number): Vector3[] {
    const points: Vector3[] = [];
    const reach = this.island.zoneRadius * 0.85;
    let gap: number = C.ISLAND.spawnGap;
    let misses = 0;
    while (points.length < count) {
      const point = this.openPoint(this.rng, reach);
      if (point && points.every((p) => Math.hypot(p.x - point.x, p.z - point.z) >= gap)) {
        points.push(point);
        continue;
      }
      if (++misses % 100 === 0) gap *= 0.7;
      if (misses > 5000) points.push(new Vector3(0, groundHeight(this.island.ground, 0, 0) + 0.05, 0));
    }
    return points;
  }

  step(dt: number): void {
    this.time += dt;
    for (const fighter of this.fighters) {
      fighter.previousPosition.copy(fighter.position);
      fighter.previousYaw = fighter.yaw;
    }
    for (const bullet of this.bullets) bullet.previousPosition.copy(bullet.position);
    this.vehicles.storePrevious();
    // The zone's first timer starts when the doors open, not while everyone is still boarding.
    if (this.phase !== "flight") this.zone.update(dt);
    // Last call: nobody is carried out to sea.
    if (this.flight && this.time >= this.flight.lastCall) {
      for (const fighter of this.fighters) if (fighter.sky === "ship") this.jumpOut(fighter);
    }
    this.vehicles.update(dt);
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

  /** One fighter leaves the ship, carrying its speed, and starts the dive. */
  private jumpOut(fighter: Fighter): void {
    const flight = this.flight;
    if (!flight || fighter.sky !== "ship") return;
    fighter.sky = "dive";
    fighter.verticalSpeed = 0;
    fighter.airVelocity.copy(flight.direction).multiplyScalar(C.DROP.shipSpeed);
    this.physics.teleportFighter(fighter.body, fighter.position);
    this.emit({ kind: "jump", fighter });
  }

  /** Opens the parachute (by choice, or by itself near the ground). */
  private openChute(fighter: Fighter): void {
    if (fighter.sky !== "dive") return;
    fighter.sky = "chute";
    fighter.chuteOpen = 0;
    this.emit({ kind: "chute", fighter });
  }

  /** Diving and gliding: steer with the move controls; Jump opens the parachute. */
  private updateSky(fighter: Fighter, dt: number): void {
    const { controls } = fighter;
    if (controls.jump) {
      controls.jump = false;
      this.openChute(fighter);
    }
    // Whatever is below, ground or roof: too close and the canopy opens by itself.
    if (fighter.sky === "dive" && this.physics.raycast(fighter.position, DOWN, C.DROP.autoOpenHeight) !== null) {
      this.openChute(fighter);
    }
    const chute = fighter.sky === "chute";
    if (chute) fighter.chuteOpen = Math.min(1, fighter.chuteOpen + dt / C.DROP.chuteOpenTime);

    // Steering builds up gradually: you lean into a direction, you don't snap to it.
    const steer = chute ? C.DROP.chuteSteerSpeed : C.DROP.diveSteerSpeed;
    const accel = (chute ? C.DROP.chuteSteerAccel : C.DROP.diveSteerAccel) * dt;
    const move = controls.move.lengthSq() > 1 ? controls.move.clone().normalize() : controls.move;
    const dvx = move.x * steer - fighter.airVelocity.x;
    const dvz = move.y * steer - fighter.airVelocity.y;
    const change = Math.hypot(dvx, dvz);
    const share = change > accel ? accel / change : 1;
    fighter.airVelocity.x += dvx * share;
    fighter.airVelocity.y += dvz * share;

    if (chute) {
      // The canopy catches the air as it opens: the fall slows to a glide.
      const rate = Math.min(1, (dt * 3) / C.DROP.chuteOpenTime);
      fighter.verticalSpeed += (-C.DROP.chuteFallSpeed - fighter.verticalSpeed) * rate;
    } else {
      fighter.verticalSpeed = Math.max(-C.DROP.diveFallSpeed, fighter.verticalSpeed - C.GRAVITY * dt);
    }

    const delta = new Vector3(fighter.airVelocity.x * dt, fighter.verticalSpeed * dt, fighter.airVelocity.y * dt);
    // An invisible fence in the air keeps everyone over the island.
    const nx = fighter.position.x + delta.x;
    const nz = fighter.position.z + delta.z;
    const r = Math.hypot(nx, nz);
    const limit = edgeRadius(this.island, Math.atan2(nz, nx)) - C.DROP.edgeMargin;
    if (r > limit) {
      delta.x = (nx * limit) / r - fighter.position.x;
      delta.z = (nz * limit) / r - fighter.position.z;
      fighter.airVelocity.multiplyScalar(0.5);
    }
    const beforeY = fighter.position.y;
    const grounded = this.physics.moveFighter(fighter.body, fighter.position, delta);
    // Landed: on the ground, or stopped falling on something too steep to stand on.
    const stalled = beforeY - fighter.position.y < Math.abs(delta.y) * 0.25;
    fighter.skyStall = stalled ? fighter.skyStall + dt : 0;
    if (grounded || fighter.skyStall > C.DROP.landStall) this.land(fighter);
  }

  private land(fighter: Fighter): void {
    fighter.sky = null;
    fighter.chuteOpen = 0;
    fighter.skyStall = 0;
    fighter.verticalSpeed = 0;
    fighter.airVelocity.set(0, 0);
    fighter.grounded = true;
    this.emit({ kind: "land", fighter });
  }

  private updateFighter(fighter: Fighter, dt: number): void {
    const { controls } = fighter;
    // Taken in every step, so a press in the air doesn't wait to fire on landing.
    const interact = controls.interact;
    controls.interact = false;
    // Face the aim point (in the air too, so you turn with the camera).
    const faceX = controls.aimPoint.x - fighter.position.x;
    const faceZ = controls.aimPoint.z - fighter.position.z;
    if (faceX * faceX + faceZ * faceZ > 0.01) fighter.yaw = Math.atan2(faceX, faceZ);
    if (fighter.sky === "ship") {
      const seat = this.seats.get(fighter);
      if (seat) this.seatPosition(seat, this.time, fighter.position);
      // Jump pressed before the doors open is simply ignored.
      if (controls.jump) {
        controls.jump = false;
        if (this.doorsOpen) this.jumpOut(fighter);
      }
      return;
    }
    if (fighter.sky) {
      this.updateSky(fighter, dt);
      return;
    }
    fighter.fireCooldown = Math.max(0, fighter.fireCooldown - dt);
    fighter.powerCooldown = Math.max(0, fighter.powerCooldown - dt);
    if (fighter.healTimeLeft > 0) {
      const share = Math.min(dt, fighter.healTimeLeft) / C.HEAL_DURATION;
      fighter.health = Math.min(fighter.def.maxHealth, fighter.health + C.HEAL_AMOUNT * share);
      fighter.healTimeLeft = Math.max(0, fighter.healTimeLeft - dt);
    }

    if (interact) this.vehicles.interact(fighter);
    if (fighter.vehicle) {
      // Driving: the car carries you. No shooting or powers at the wheel, but the zone still bites.
      controls.jump = false;
      this.vehicles.drive(fighter, dt);
      this.zoneDamage(fighter, dt);
      return;
    }

    const delta = new Vector3();
    if (fighter.isDashing) {
      fighter.dashTimeLeft -= dt;
      const speed = C.DASH_DISTANCE / C.DASH_DURATION;
      delta.x = fighter.dashDirection.x * speed * dt;
      delta.z = fighter.dashDirection.y * speed * dt;
    } else {
      const move = controls.move.lengthSq() > 1 ? controls.move.clone().normalize() : controls.move;
      delta.x = move.x * fighter.runSpeed * dt;
      delta.z = move.y * fighter.runSpeed * dt;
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

    this.zoneDamage(fighter, dt);
    // A safety net: nobody should get past the edge wall, but if they do, the sea takes them.
    if (fighter.position.y < C.ISLAND.waterLevel - C.ISLAND.fallOut) this.damage(fighter, fighter.health, null, "the sea");
  }

  private zoneDamage(fighter: Fighter, dt: number): void {
    if (!this.zone.contains(fighter.position.x, fighter.position.z)) {
      this.damage(fighter, this.zone.damagePerSecond * dt, null, "the zone");
    }
  }

  /** Fighters are solid to each other: overlapping pairs push apart as part of the move. */
  private addSeparation(fighter: Fighter, delta: Vector3): void {
    const min = C.FIGHTER_RADIUS * 2;
    for (const other of this.fighters) {
      if (other === fighter || !other.alive || other.inSky || other.vehicle) continue;
      const dx = fighter.position.x - other.position.x;
      const dz = fighter.position.z - other.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist >= min || dist < 1e-6) continue;
      delta.x += (dx / dist) * (min - dist);
      delta.z += (dz / dist) * (min - dist);
    }
  }

  private shoot(fighter: Fighter): void {
    const weapon = fighter.weapon;
    fighter.fireCooldown = weapon.fireInterval * (fighter.controlledByBot ? C.BOT_FIRE_SLOWDOWN : 1);
    const start = fighter.muzzle(new Vector3());
    const direction = fighter.controls.aimPoint.clone().sub(start);
    if (direction.lengthSq() < 0.01) return;
    direction.normalize();
    this.emit({ kind: "shot", fighter, from: start.clone(), direction: direction.clone() });
    // One bullet per shot, straying a little from the aim line by the gun's spread.
    const heading = direction.clone();
    if (weapon.spread > 0) {
      heading.x += (this.shotRng() * 2 - 1) * weapon.spread;
      heading.y += (this.shotRng() * 2 - 1) * weapon.spread;
      heading.z += (this.shotRng() * 2 - 1) * weapon.spread;
      heading.normalize();
    }
    this.bullets.push({
      id: this.nextId++,
      position: start.clone(),
      previousPosition: start.clone(),
      velocity: heading.multiplyScalar(weapon.bulletSpeed),
      owner: fighter,
      damage: weapon.damage,
      life: weapon.range / weapon.bulletSpeed,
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
        if (fighter === bullet.owner || !fighter.alive || fighter.isDashing || fighter.inSky) continue;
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
        const amount = bullet.damage * (targetZone === "head" ? C.HEADSHOT_MULTIPLIER : 1);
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
    fighter.powerCooldown = fighter.power.cooldown;
    const forward = new Vector2(Math.sin(fighter.yaw), Math.cos(fighter.yaw));
    switch (fighter.power.kind) {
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
          if (other === fighter || !other.alive || other.inSky) continue;
          const dx = other.position.x - fighter.position.x;
          const dz = other.position.z - fighter.position.z;
          const dist = Math.hypot(dx, dz);
          if (dist > C.NOVA_RADIUS) continue;
          // Full damage up close, less toward the edge of the ring.
          const amount = C.NOVA_DAMAGE * (1 - C.NOVA_EDGE_FALLOFF * (dist / C.NOVA_RADIUS));
          this.damage(other, amount, fighter, fighter.power.name);
          if (other.vehicle) continue; // a driver is hurt, but the car holds them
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
    const x = fighter.position.x + forward.x * C.WALL_DISTANCE;
    const z = fighter.position.z + forward.y * C.WALL_DISTANCE;
    const spec: BoxSpec = {
      x,
      z,
      // Rises from a little below the fighter's feet, so it meets sloping ground with no gap.
      y: fighter.position.y - C.WALL_SINK_DEPTH,
      tilt: 0,
      halfWidth: C.WALL_HALF_LENGTH,
      halfDepth: C.WALL_HALF_THICKNESS,
      height: C.WALL_HEIGHT + C.WALL_SINK_DEPTH,
      angle: fighter.yaw,
      kind: "ward",
      variant: 0,
    };
    this.wards.push({ id: this.nextId++, spec, handle: this.physics.addBox(spec), life: C.WALL_LIFETIME });
    // Anyone the wall rises under is pushed out to the nearest side, or to the far side when
    // the near one is inside something solid (a building wall, a crate, another ward).
    for (const other of this.fighters) {
      if (!other.alive || other.inSky || other.vehicle) continue;
      const near = pushCircleOutOfBox(other.position.x, other.position.z, C.FIGHTER_RADIUS, spec);
      if (!near) continue;
      const far = pushCircleOutOfBox(2 * spec.x - other.position.x, 2 * spec.z - other.position.z, C.FIGHTER_RADIUS, spec);
      const out = [near, far].find((spot) => spot && this.standsClear(spot.x, other.position.y, spot.z)) ?? near;
      other.position.x = out.x;
      other.position.z = out.z;
      this.physics.teleportFighter(other.body, other.position);
    }
  }

  /** True if a fighter standing with their feet at this point overlaps nothing solid. */
  private standsClear(x: number, feetY: number, z: number): boolean {
    // A little slimmer than the fighter, so just touching a wall still counts as clear.
    const radius = C.FIGHTER_RADIUS * C.CLEAR_CHECK_SHRINK;
    return !this.physics.isSolid({ x, y: feetY + C.FIGHTER_HEIGHT / 2 + 0.1, z }, radius);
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
