import { Vector3 } from "three";
import * as C from "../config";
import { pushCircleOutOfBox, type BoxSpec } from "./boxes";
import type { Fighter } from "./fighter";
import { groundHeight, type IslandLayout } from "./island";
import type { Physics, VehicleBody } from "./physics";

const V = C.VEHICLE;

/** What happened to a car during a step, for the view (sounds, sparks, the HUD). */
export type VehicleEvent =
  | { kind: "enter"; fighter: Fighter; vehicle: Vehicle }
  | { kind: "exit"; fighter: Fighter; vehicle: Vehicle }
  | { kind: "carHit"; at: Vector3; target: Fighter; vehicle: Vehicle }
  | { kind: "crash"; at: Vector3; vehicle: Vehicle };

/** What the cars need from the match: hurting fighters (with kill credit) and telling the view. */
export interface VehicleHooks {
  damage(target: Fighter, amount: number, source: Fighter | null, cause: string): void;
  emit(event: VehicleEvent): void;
}

/**
 * One drivable car's state in the rules. No meshes here: `view/vehicle-model.ts` draws it.
 * `position` is the middle of the car, on the ground.
 */
export class Vehicle {
  readonly position = new Vector3();
  /** Where the car was at the start of the last step, so the view can draw in between. */
  readonly previousPosition = new Vector3();
  /** Heading around the vertical axis; 0 faces +z, like a fighter. */
  yaw: number;
  previousYaw: number;
  /** Metres per second along the heading; negative when reversing. */
  speed = 0;
  /** The front wheels' turn in radians; positive turns the heading up (to the left). */
  steer = 0;
  /** Nose up (positive) and left side up (positive), following the ground. View only. */
  pitch = 0;
  roll = 0;
  /** How far the wheels have turned, in radians. View only. */
  wheelSpin = 0;
  driver: Fighter | null = null;
  /**
   * Who got out while it was still rolling: a car left at speed keeps going, and anyone it
   * runs over is their hit. Forgotten once the car stops or someone else gets in.
   */
  lastDriver: Fighter | null = null;

  constructor(readonly id: number, readonly variant: number, readonly body: VehicleBody, at: Vector3, yaw: number) {
    this.position.copy(at);
    this.previousPosition.copy(at);
    this.yaw = yaw;
    this.previousYaw = yaw;
  }

  /** The car's outline on the ground, as a box (whose long side runs along its local x). */
  footprint(x = this.position.x, z = this.position.z, yaw = this.yaw): BoxSpec {
    return carFootprint(x, this.position.y, z, yaw, this.variant);
  }

  /** Horizontal distance from (x, z) to the car's outline (0 when inside it). */
  distanceTo(x: number, z: number): number {
    const dx = x - this.position.x;
    const dz = z - this.position.z;
    const along = dx * Math.sin(this.yaw) + dz * Math.cos(this.yaw);
    const across = dx * Math.cos(this.yaw) - dz * Math.sin(this.yaw);
    return Math.hypot(Math.max(0, Math.abs(along) - V.length / 2), Math.max(0, Math.abs(across) - V.width / 2));
  }
}

/**
 * Every drivable car on the island: getting in and out, driving, and running people over.
 * Driving is arcade-style: push the stick the way you want to go and the car steers there,
 * reversing if you point behind it. The physics engine stops it at walls; these rules add
 * speed, steering, slopes and the sea.
 */
export class VehicleSystem {
  readonly list: Vehicle[] = [];
  /** When each fighter can next be hurt by a car, so one bump isn't counted every step. */
  private readonly hitAgain = new Map<Fighter, number>();
  private time = 0;
  private nextId = 1;

  constructor(
    private readonly physics: Physics,
    private readonly island: IslandLayout,
    private readonly fighters: readonly Fighter[],
    private readonly hooks: VehicleHooks,
  ) {
    for (const spot of island.vehicles) this.spawn(spot.x, spot.z, spot.yaw, spot.variant);
  }

  /** Puts a car on the ground at (x, z). The island's own cars are placed this way; tests add more. */
  spawn(x: number, z: number, yaw: number, variant = 0): Vehicle {
    const at = new Vector3(x, groundHeight(this.island.ground, x, z), z);
    const vehicle = new Vehicle(this.nextId++, variant, this.physics.addVehicle(at, yaw), at, yaw);
    this.settle(vehicle, 1);
    this.list.push(vehicle);
    return vehicle;
  }

  /** Start of a step: remember where every car was, for drawing in between. */
  storePrevious(): void {
    for (const car of this.list) {
      car.previousPosition.copy(car.position);
      car.previousYaw = car.yaw;
    }
  }

  /** Cars nobody drives: a dead driver falls out, and a car left rolling slows to a stop. */
  update(dt: number): void {
    this.time += dt;
    for (const car of this.list) {
      const driver = car.driver;
      if (driver && !driver.alive && !this.leave(driver)) {
        // Nowhere clear to put the body down: it stays where it is, and the car is free.
        driver.vehicle = null;
        car.driver = null;
      }
      if (car.driver || car.speed === 0) continue;
      car.steer = approach(car.steer, 0, V.steerRate * dt);
      car.speed = approach(car.speed, 0, V.coastDrag * dt);
      this.roll(car, dt);
      if (car.speed === 0) car.lastDriver = null;
    }
  }

  /** The free car this fighter could get into right now, or null. */
  enterable(fighter: Fighter): Vehicle | null {
    if (!fighter.alive || fighter.inSky || fighter.vehicle || !fighter.grounded || fighter.isDashing) return null;
    let best: Vehicle | null = null;
    let bestDistance: number = V.enterReach;
    for (const car of this.list) {
      if (car.driver) continue;
      // Within reach of the car's side, and not standing on its roof.
      if (Math.abs(fighter.position.y - car.position.y) > V.bodyTop + 0.5) continue;
      const distance = car.distanceTo(fighter.position.x, fighter.position.z);
      if (distance <= bestDistance) {
        best = car;
        bestDistance = distance;
      }
    }
    return best;
  }

  /** The Interact press: get into the nearest free car, or out of the one you drive. */
  interact(fighter: Fighter): void {
    if (fighter.vehicle) {
      this.leave(fighter);
      return;
    }
    const car = this.enterable(fighter);
    if (car) this.board(fighter, car);
  }

  /**
   * Puts a fighter at the wheel of a free car, wherever they are. `interact` calls it once
   * they're in reach; the `&drive=1` demo uses it to start you in the nearest car.
   */
  board(fighter: Fighter, car: Vehicle): boolean {
    if (car.driver || fighter.vehicle || !fighter.alive || fighter.inSky) return false;
    car.driver = fighter;
    car.lastDriver = null;
    fighter.vehicle = car;
    fighter.verticalSpeed = 0;
    fighter.jumpBuffer = 0;
    this.seat(car);
    this.hooks.emit({ kind: "enter", fighter, vehicle: car });
    return true;
  }

  /** The driver's step: their move controls steer and throttle the car, and they ride along. */
  drive(fighter: Fighter, dt: number): void {
    const car = fighter.vehicle;
    if (!car) return;
    const { move } = fighter.controls;
    const amount = Math.min(1, move.length());
    let throttle = 0;
    let wantSteer = 0;
    if (amount > V.deadZone) {
      // How far the wanted direction is from the nose: ahead or to the side drives forward
      // and steers toward it; well behind reverses, steering the tail toward it.
      const turn = wrapAngle(Math.atan2(move.x, move.y) - car.yaw);
      if (Math.abs(turn) > V.reverseAngle) {
        throttle = -amount;
        wantSteer = -wrapAngle(turn - Math.PI);
      } else {
        throttle = amount;
        wantSteer = turn;
      }
    }
    // Less steering at speed, so a fast car sweeps through a turn instead of spinning.
    const limit = V.maxSteer / (1 + Math.abs(car.speed) / V.steerHalfSpeed);
    wantSteer = Math.max(-limit, Math.min(limit, wantSteer));
    car.steer = approach(car.steer, wantSteer, V.steerRate * dt);
    car.speed = nextSpeed(car.speed, throttle, dt);
    this.roll(car, dt);
    this.seat(car);
  }

  /** Gets the fighter out beside the car, on whichever side is clear. False if none is. */
  leave(fighter: Fighter): boolean {
    const car = fighter.vehicle;
    if (!car) return false;
    const fx = Math.sin(car.yaw);
    const fz = Math.cos(car.yaw);
    // The driver's door first, then the other side, then behind and in front.
    const side = V.width / 2 + V.exitGap;
    const end = V.length / 2 + V.exitGap;
    const spots = [[fz * side, -fx * side], [-fz * side, fx * side], [-fx * end, -fz * end], [fx * end, fz * end]];
    for (const [ox = 0, oz = 0] of spots) {
      const x = car.position.x + ox;
      const z = car.position.z + oz;
      const y = groundHeight(this.island.ground, x, z);
      if (y < C.ISLAND.waterLevel) continue; // not out into the sea (the car can't be in it either)
      if (this.physics.isSolid({ x, y: y + C.FIGHTER_HEIGHT / 2 + 0.1, z }, C.FIGHTER_RADIUS)) continue;
      fighter.position.set(x, y + 0.05, z);
      this.physics.teleportFighter(fighter.body, fighter.position);
      fighter.vehicle = null;
      fighter.verticalSpeed = 0;
      fighter.grounded = true;
      car.driver = null;
      // A driver who died at the wheel isn't credited with where the empty car rolls.
      car.lastDriver = fighter.alive ? fighter : null;
      this.hooks.emit({ kind: "exit", fighter, vehicle: car });
      return true;
    }
    return false;
  }

  /** Moves a car by its speed for one step: slopes, the sea, fighters and walls in the way. */
  private roll(car: Vehicle, dt: number): void {
    if (car.speed === 0) return;
    const yaw = car.yaw + (car.speed * Math.tan(car.steer) / V.wheelbase) * dt;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const step = car.speed * dt;
    const x = car.position.x + fx * step;
    const z = car.position.z + fz * step;

    // The ground just past the leading bumper: no driving up cliffs or into the sea.
    const lead = Math.sign(car.speed) * V.length / 2;
    const noseY = groundHeight(this.island.ground, x + fx * lead, z + fz * lead);
    const rise = noseY - groundHeight(this.island.ground, car.position.x, car.position.z);
    if (noseY < C.ISLAND.waterLevel || rise > V.maxClimb * (V.length / 2 + Math.abs(step))) {
      this.crash(car);
      return;
    }

    // Slowly, a car stops at a fighter in its way; fast, it knocks them aside.
    const inWay = this.fightersUnder(car, x, z, yaw);
    if (inWay.length > 0 && Math.abs(car.speed) < V.hitSpeed) {
      car.speed = 0;
      return;
    }

    const beforeX = car.position.x;
    const beforeZ = car.position.z;
    car.yaw = wrapAngle(this.physics.moveVehicle(car.body, car.position, yaw, fx * step, fz * step));
    const moved = (car.position.x - beforeX) * fx + (car.position.z - beforeZ) * fz;
    car.wheelSpin = (car.wheelSpin + moved / V.wheelRadius) % (Math.PI * 2);
    // Most of the move blocked means a wall: bounce back a little. A glancing blow just slides.
    const share = moved / step;
    if (share < 0.5) this.crash(car);
    else car.speed *= Math.min(1, share);

    for (const target of this.fightersUnder(car, car.position.x, car.position.z, car.yaw)) this.hit(car, target);
    this.settle(car, Math.min(1, V.tiltRate * dt));
  }

  /** A sudden stop against something: a small bounce back, and a bang if it was fast. */
  private crash(car: Vehicle): void {
    if (Math.abs(car.speed) >= V.hitSpeed) this.hooks.emit({ kind: "crash", at: car.position.clone(), vehicle: car });
    car.speed = Math.abs(car.speed) >= V.hitSpeed ? car.speed * V.crashBounce : 0;
  }

  /** Fighters on foot whose bodies overlap the car's outline at (x, z, yaw). */
  private fightersUnder(car: Vehicle, x: number, z: number, yaw: number): Fighter[] {
    const box = car.footprint(x, z, yaw);
    const out: Fighter[] = [];
    for (const f of this.fighters) {
      if (!f.alive || f.inSky || f.vehicle) continue;
      // Someone on a roof above the road (or deep below it) isn't in the car's way.
      const height = f.position.y - car.position.y;
      if (height > V.bodyTop || height < -C.FIGHTER_HEIGHT) continue;
      if (pushCircleOutOfBox(f.position.x, f.position.z, C.FIGHTER_RADIUS, box)) out.push(f);
    }
    return out;
  }

  /** A car at speed meets a fighter: they are thrown clear and hurt by how fast it was going. */
  private hit(car: Vehicle, target: Fighter): void {
    const out = pushCircleOutOfBox(target.position.x, target.position.z, C.FIGHTER_RADIUS, car.footprint());
    if (!out) return;
    let awayX = out.x - car.position.x;
    let awayZ = out.z - car.position.z;
    const length = Math.hypot(awayX, awayZ) || 1;
    awayX /= length;
    awayZ /= length;
    // Thrown out to the side if there's room; otherwise just clear of the car.
    for (const throwDistance of [V.hitThrow, 0.05]) {
      const x = out.x + awayX * throwDistance;
      const z = out.z + awayZ * throwDistance;
      const y = Math.max(target.position.y, groundHeight(this.island.ground, x, z));
      if (this.physics.isSolid({ x, y: y + C.FIGHTER_HEIGHT / 2 + 0.1, z }, C.FIGHTER_RADIUS)) continue;
      target.position.set(x, y, z);
      this.physics.teleportFighter(target.body, target.position);
      break;
    }
    const speed = Math.abs(car.speed);
    if (speed < V.hitSpeed || (this.hitAgain.get(target) ?? 0) > this.time) return;
    this.hitAgain.set(target, this.time + V.hitCooldown);
    car.speed *= V.hitSlowdown;
    this.hooks.emit({ kind: "carHit", at: target.position.clone(), target, vehicle: car });
    this.hooks.damage(target, speed * V.hitDamagePerSpeed, car.driver ?? car.lastDriver, "a car");
  }

  /** Puts the driver in the seat: low, so only the head shows above the doors. */
  private seat(car: Vehicle): void {
    const driver = car.driver;
    if (!driver) return;
    const fx = Math.sin(car.yaw);
    const fz = Math.cos(car.yaw);
    // The seat is on the car's left (left of the heading is (cos yaw, -sin yaw)).
    driver.position.set(
      car.position.x + fx * V.seatForward + fz * V.seatSide,
      car.position.y + V.seatHeight,
      car.position.z + fz * V.seatForward - fx * V.seatSide,
    );
    driver.yaw = car.yaw;
    driver.grounded = true;
    this.physics.teleportFighter(driver.body, driver.position);
  }

  /** Tilts the car to the ground under its wheels, `share` of the way there. */
  private settle(car: Vehicle, share: number): void {
    const g = this.island.ground;
    const fx = Math.sin(car.yaw);
    const fz = Math.cos(car.yaw);
    const { x, z } = car.position;
    const half = V.wheelbase / 2;
    const side = V.width / 2;
    const front = groundHeight(g, x + fx * half, z + fz * half);
    const back = groundHeight(g, x - fx * half, z - fz * half);
    const left = groundHeight(g, x + fz * side, z - fx * side);
    const right = groundHeight(g, x - fz * side, z + fx * side);
    car.pitch += (Math.atan2(front - back, V.wheelbase) - car.pitch) * share;
    car.roll += (Math.atan2(left - right, V.width) - car.roll) * share;
  }
}

/** The car's next speed: throttle toward its top speed, brake when asked to go the other way. */
function nextSpeed(speed: number, throttle: number, dt: number): number {
  if (throttle === 0) return approach(speed, 0, V.coastDrag * dt);
  const target = throttle > 0 ? throttle * V.maxSpeed : throttle * V.reverseSpeed;
  if (speed !== 0 && Math.sign(target) !== Math.sign(speed)) return approach(speed, 0, V.braking * dt);
  // Faster than wanted (a light touch on the stick): ease off rather than brake.
  return approach(speed, target, (Math.abs(speed) > Math.abs(target) ? V.coastDrag : V.acceleration) * dt);
}

function approach(value: number, target: number, step: number): number {
  return value < target ? Math.min(target, value + step) : Math.max(target, value - step);
}

/** An angle brought into -π..π. */
function wrapAngle(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

/**
 * A drivable car's outline as a box, its long side along the box's local x: the shape that
 * stops fighters, and (for a parked car) a hole in the bots' navigation mesh.
 */
export function carFootprint(x: number, y: number, z: number, yaw: number, variant = 0): BoxSpec {
  return {
    x, z, y, height: V.bodyTop, angle: yaw - Math.PI / 2, tilt: 0,
    halfWidth: V.length / 2, halfDepth: V.width / 2, kind: "car", variant,
  };
}
