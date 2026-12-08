import { Vector2, Vector3 } from "three";
import { BOT, BOT_AIM_SPREAD, DROP, NAV, NOVA_RADIUS, VEHICLE } from "../config";
import type { Navigator } from "../nav/navigator";
import { buildingHeight, buildingStyle, roofReachable } from "../sim/buildings";
import type { Fighter } from "../sim/fighter";
import type { Game } from "../sim/game";
import type { Vec3 } from "../sim/physics";
import type { Vehicle } from "../sim/vehicle";
import { groundHeight } from "../sim/island";
import { between, type Rng } from "../sim/rng";

/**
 * A bot: stay in the zone, pick the nearest enemy it can see or hear, keep a fighting distance
 * while strafing, and use its power when it fits. Every bot fights every other fighter, not
 * just you: it's a battle royale. It only fills in `Controls`, the same as the player's input.
 *
 * With a navigation mesh it plans real paths (through doors, up stairs) when wandering,
 * chasing someone out of sight, running from the zone or getting unstuck. In a straight
 * fight it moves directly, as a person would.
 */
export class BotBrain {
  private target: Fighter | null = null;
  private targetSeen = false;
  private thinkIn = 0;
  /** Bots wait a moment after spotting someone, so they don't shoot instantly. */
  private reaction = 0;
  private strafe = 1;
  private strafeIn = 0;
  private wanderTo: Vector3 | null = null;
  private readonly lastPosition = new Vector3();
  private stuckFor = 0;
  /** The path being followed: corners from the navigation mesh, and the next one to reach. */
  private path: Vec3[] = [];
  private corner = 0;
  private repathIn = 0;
  /** What the current path leads to, so a new goal means a new path. */
  private pathFor: "wander" | "chase" | "zone" | "car" | null = null;
  /** The free car this bot is walking to, to drive to the zone; and how long its own car has been stuck. */
  private car: Vehicle | null = null;
  private carStuckFor = 0;
  /** The last car this bot left stuck: not worth taking again. */
  private abandoned: Vehicle | null = null;
  /** In the drop: where this bot wants to land, and the height it opens its parachute at. */
  private landing: Vector3 | null = null;
  private chuteAt = 0;
  /** The drop plan is made once, aboard the ship: where to land and where along the route to jump. */
  private planned = false;
  private jumpAlong = 0;

  constructor(private readonly self: Fighter, private readonly rng: Rng, private readonly nav: Navigator | null = null) {
    // Marked here, so every fighter a brain drives gets the bot fire rate.
    self.controlledByBot = true;
  }

  think(game: Game, dt: number): void {
    const { self } = this;
    const controls = self.controls;
    controls.shoot = false;
    controls.power = false;
    controls.interact = false;
    if (self.inSky) {
      this.skydive(game);
      return;
    }
    if (self.vehicle) {
      this.driveCar(game, self.vehicle, dt);
      return;
    }

    this.thinkIn -= dt;
    if (this.thinkIn <= 0) {
      this.thinkIn = BOT.thinkInterval;
      this.chooseTarget(game);
    }
    this.reaction = Math.max(0, this.reaction - dt);
    this.repathIn -= dt;
    this.strafeIn -= dt;
    if (this.strafeIn <= 0) {
      this.strafe = -this.strafe;
      this.strafeIn = between(this.rng, BOT.strafeSwitch.min, BOT.strafeSwitch.max);
    }
    this.trackStuck(dt);

    const move = new Vector2();
    const target = this.target?.alive && !this.target.inSky ? this.target : null;
    const { center, radius } = game.zone;
    const fromCenter = Math.hypot(self.position.x - center.x, self.position.z - center.y);
    const fleeing = fromCenter > radius - BOT.zoneMargin;

    if ((fleeing || !target) && !this.targetSeen && this.goToCar(game, fromCenter, move)) {
      // Walking to a free car, to drive the long way to the zone.
    } else if (fleeing) {
      // The zone overrides everything near its edge: head for the middle.
      if (!this.followPath("zone", { x: center.x, y: self.position.y, z: center.y }, NAV.repathEvery, move)) {
        move.set(center.x - self.position.x, center.y - self.position.z).normalize();
      }
      move.multiplyScalar(BOT.zoneRunWeight);
    } else if (target && !this.targetSeen) {
      // Heard but not seen (behind a wall, upstairs): find the way to them.
      if (!this.followPath("chase", target.position, NAV.chaseRepathEvery, move)) this.approach(target, move);
    } else if (target) {
      if (this.stuckFor > BOT.stuckAfter && this.nav) {
        this.followPath("chase", target.position, NAV.chaseRepathEvery, move);
      } else {
        this.approach(target, move);
      }
    } else {
      this.wander(game, move);
    }

    if (target) {
      const dist = target.position.distanceTo(self.position);
      const spread = BOT_AIM_SPREAD * dist;
      controls.aimPoint.set(
        target.position.x + between(this.rng, -spread, spread),
        target.position.y + (target.vehicle ? BOT.driverAimHeight : BOT.aimHeight)
          + between(this.rng, -spread, spread) * BOT.aimVerticalSpread,
        target.position.z + between(this.rng, -spread, spread),
      );
      controls.shoot = this.targetSeen && this.reaction === 0 && dist < self.weapon.engageRange;
      const toTarget = new Vector2(target.position.x - self.position.x, target.position.z - self.position.z).normalize();
      controls.power = this.wantsPower(dist, toTarget, move);
    } else if (move.lengthSq() > 0) {
      const ahead = move.clone().normalize();
      controls.aimPoint.set(
        self.position.x + ahead.x * BOT.wanderLookAhead,
        self.position.y + BOT.aimHeight,
        self.position.z + ahead.y * BOT.wanderLookAhead,
      );
    }

    if (this.stuckFor > BOT.sidestepAfter) move.add(new Vector2(-move.y, move.x).multiplyScalar(this.strafe));
    controls.move.copy(move.lengthSq() > 1 ? move.normalize() : move);
  }

  /** Close in when far, back off when too close, and always sidestep. */
  private approach(target: Fighter, move: Vector2): void {
    const { self } = this;
    const toTarget = new Vector2(target.position.x - self.position.x, target.position.z - self.position.z);
    const dist = toTarget.length();
    toTarget.normalize();
    // Ember Nova wants to be close; everyone else fights at their gun's range.
    const rush = self.power.kind === "nova" && self.powerCooldown < BOT.rushCooldownBelow
      && dist < BOT.rushStartDistance;
    const keep = self.weapon.engageRange * BOT.keepShare;
    const backOff = Math.min(BOT.backOffDistance, keep * 0.6);
    const close = rush ? BOT.rushDistance : keep;
    if (dist > close) move.add(toTarget);
    else if (dist < backOff && close > backOff) move.sub(toTarget);
    move.add(new Vector2(-toTarget.y, toTarget.x).multiplyScalar(this.strafe * BOT.strafeWeight));
  }

  /** Roams the zone; now and then makes for an upper floor or a rooftop. */
  private wander(game: Game, move: Vector2): void {
    const { self } = this;
    const arrived = this.wanderTo !== null && self.position.distanceTo(this.wanderTo) < BOT.wanderArrive;
    if (!this.wanderTo || arrived || this.stuckFor > BOT.stuckAfter) {
      this.wanderTo = this.pickWanderGoal(game) ?? this.wanderTo;
      this.stuckFor = 0;
      this.pathFor = null; // a new goal: plan afresh
    }
    if (!this.wanderTo) return;
    if (!this.followPath("wander", this.wanderTo, NAV.repathEvery, move)) {
      move.set(this.wanderTo.x - self.position.x, this.wanderTo.z - self.position.z).normalize();
    }
  }

  private pickWanderGoal(game: Game): Vector3 | null {
    const { center, radius } = game.zone;
    const reach = Math.max(radius * BOT.wanderShare, BOT.wanderMinRadius);
    if (this.nav && this.rng() < BOT.climbChance) {
      // A building inside the zone: its roof if the stairs reach it, else an upper floor.
      const inside = game.island.buildings.filter((b) => Math.hypot(b.x - center.x, b.z - center.y) < reach);
      const plan = inside[Math.floor(this.rng() * inside.length)];
      if (plan) {
        const floorHeight = buildingStyle(plan.style).floorHeight;
        const climbable = Math.min(plan.floors, buildingStyle(plan.style).climbable);
        const level = roofReachable(plan) ? plan.floors : Math.floor(this.rng() * climbable);
        const y = level === plan.floors ? plan.y + buildingHeight(plan) : plan.y + level * floorHeight;
        const goal = this.nav.snap({ x: plan.x, y: y + 0.2, z: plan.z }, 1);
        if (goal) return new Vector3(goal.x, goal.y, goal.z);
      }
    }
    return game.openPoint(this.rng, reach, center.x, center.y);
  }

  /**
   * Steers along a navigation path to `goal`, planning one when needed. Returns false when
   * there's no navigation mesh or no path, so the caller can fall back to moving directly.
   */
  private followPath(purpose: "wander" | "chase" | "zone" | "car", goal: Vec3, repathEvery: number, move: Vector2): boolean {
    if (!this.nav) return false;
    const { self } = this;
    if (this.pathFor !== purpose || this.repathIn <= 0 || this.corner >= this.path.length) {
      const start = this.nav.snap(self.position) ?? self.position;
      const end = this.nav.snap(goal) ?? goal;
      this.path = this.nav.path(start, end) ?? [];
      this.corner = 0;
      this.pathFor = purpose;
      this.repathIn = repathEvery;
    }
    while (this.corner < this.path.length) {
      const c = this.path[this.corner]!;
      const flat = Math.hypot(c.x - self.position.x, c.z - self.position.z);
      if (flat < NAV.cornerReach && Math.abs(c.y - self.position.y) < NAV.cornerHeight) this.corner++;
      else break;
    }
    const next = this.path[this.corner];
    if (!next) return false;
    move.set(next.x - self.position.x, next.z - self.position.z);
    if (move.lengthSq() < 1e-6) return false;
    move.normalize();
    return true;
  }

  private chooseTarget(game: Game): void {
    const eye = this.self.position.clone();
    eye.y += BOT.eyeHeight;
    let best: Fighter | null = null;
    let bestDist: number = Math.max(BOT.sight, this.self.weapon.engageRange);
    let bestSeen = false;
    for (const other of game.fighters) {
      // Someone aboard the ship or under a parachute can't be hurt yet: not worth a bullet.
      if (other === this.self || !other.alive || other.inSky) continue;
      const dist = other.position.distanceTo(this.self.position);
      if (dist >= bestDist) continue;
      const otherEye = other.position.clone();
      // A driver's eyes are below the doors from outside: look for the head above them.
      otherEye.y += other.vehicle ? BOT.driverAimHeight : BOT.eyeHeight;
      const seen = game.physics.lineOfSight(eye, otherEye);
      // Hunt anyone visible, and anyone very close even behind cover.
      if (!seen && dist > BOT.hearing) continue;
      best = other;
      bestDist = dist;
      bestSeen = seen;
    }
    if (best && best !== this.target) this.reaction = between(this.rng, BOT.reaction.min, BOT.reaction.max);
    this.target = best;
    this.targetSeen = bestSeen;
  }

  private wantsPower(dist: number, toTarget: Vector2, move: Vector2): boolean {
    const { self } = this;
    if (self.powerCooldown > 0) return false;
    const hurt = self.health / self.def.maxHealth;
    switch (self.power.kind) {
      case "nova":
        return dist < NOVA_RADIUS - BOT.novaMargin;
      case "heal":
        return hurt < BOT.healBelowHealth;
      case "wall":
        return this.targetSeen && hurt < BOT.wallBelowHealth && dist > BOT.wallMinDistance;
      case "dash":
        if (hurt < BOT.escapeBelowHealth && dist < BOT.escapeDistance) {
          move.copy(toTarget).negate(); // escape: dash away from the threat
          return true;
        }
        return dist > BOT.closeGapDistance && this.rng() < BOT.closeGapChance;
    }
  }

  /**
   * The drop: aboard the ship, pick a landing spot near the route (a town, or open ground) and
   * jump when the ship passes it; then steer for it, and open the parachute at a chosen height
   * or let it open by itself. Picking along the whole route spreads the bots over the island.
   */
  private skydive(game: Game): void {
    const { self } = this;
    const controls = self.controls;
    if (!this.planned) {
      this.planned = true;
      this.landing = this.pickLanding(game);
      this.chuteAt = this.rng() < DROP.botEarlyChute
        ? between(this.rng, DROP.botEarlyHeight.min, DROP.botEarlyHeight.max)
        : 0;
      const flight = game.flight;
      if (flight) {
        const first = game.shipAlong(flight.doorsOpen);
        const last = game.shipAlong(flight.lastCall);
        const at = this.landing ? game.routeAlong(this.landing.x, this.landing.z) - DROP.botJumpLead : between(this.rng, first, last);
        this.jumpAlong = Math.min(last, Math.max(first, at));
      }
    }
    if (self.sky === "ship") {
      if (game.doorsOpen && game.shipAlong(game.time) >= this.jumpAlong) controls.jump = true;
      return;
    }
    const goal = this.landing;
    const move = new Vector2();
    if (goal) {
      move.set(goal.x - self.position.x, goal.z - self.position.z);
      const dist = move.length();
      // Ease off when nearly over the spot, so they don't overshoot and circle.
      if (dist > 0.5) move.multiplyScalar(Math.min(1, dist / BOT.landingEase) / dist);
      else move.set(0, 0);
    }
    controls.move.copy(move);
    controls.aimPoint.set(self.position.x + move.x * 10, self.position.y - 5, self.position.z + move.y * 10);
    const height = self.position.y - groundHeight(game.island.ground, self.position.x, self.position.z);
    if (self.sky === "dive" && this.chuteAt > 0 && height < this.chuteAt) controls.jump = true;
  }

  /** A landing spot within reach of the dropship's route, over the stretch where riders can jump. */
  private pickLanding(game: Game): Vector3 | null {
    const flight = game.flight;
    const reach = DROP.botLandingReach;
    // A random point on the route between the doors opening and the last call.
    const along = flight ? between(this.rng, game.shipAlong(flight.doorsOpen), game.shipAlong(flight.lastCall)) : 0;
    const cx = flight ? flight.start.x + flight.direction.x * along : this.self.position.x;
    const cz = flight ? flight.start.z + flight.direction.y * along : this.self.position.z;
    // Towns pull most bots (that's where the buildings are); the rest land in the open.
    const towns = game.island.towns.filter((t) => Math.hypot(t.def.x - cx, t.def.z - cz) < reach);
    const town = towns.length > 0 && this.rng() < BOT.townLandingChance ? towns[Math.floor(this.rng() * towns.length)] : undefined;
    if (town) return game.openPoint(this.rng, town.def.radius * 0.9, town.def.x, town.def.z);
    return game.openPoint(this.rng, reach * 0.6, cx, cz);
  }

  /**
   * Far from the zone's middle, a free car nearby is quicker than running: walk to it and get in.
   * Returns false (run on foot) when no car is worth it.
   */
  private goToCar(game: Game, fromCenter: number, move: Vector2): boolean {
    const { self } = this;
    if (fromCenter < BOT.driveFrom) {
      this.car = null;
      return false;
    }
    if (!this.car || this.car.driver || this.car.position.distanceTo(self.position) > BOT.carSearch) {
      this.car = null;
      let best: number = BOT.carSearch;
      for (const car of game.vehicles.list) {
        const distance = car.position.distanceTo(self.position);
        if (!car.driver && car !== this.abandoned && distance < best) {
          this.car = car;
          best = distance;
        }
      }
    }
    const car = this.car;
    if (!car) return false;
    if (game.vehicles.enterable(self) === car) {
      self.controls.interact = true;
      this.car = null;
      this.carStuckFor = 0;
      return true;
    }
    // Head for the driver's door: the car's middle is a hole in the navigation mesh. No way
    // there, or no progress, and it isn't worth it: run on foot like any other bot.
    const side = VEHICLE.width / 2 + VEHICLE.exitGap;
    const door = {
      x: car.position.x + Math.cos(car.yaw) * side,
      y: car.position.y,
      z: car.position.z - Math.sin(car.yaw) * side,
    };
    if (this.stuckFor > BOT.stuckAfter || !this.followPath("car", door, NAV.repathEvery, move)) {
      this.abandoned = car;
      this.car = null;
      return false;
    }
    move.multiplyScalar(BOT.zoneRunWeight);
    return true;
  }

  /** At the wheel: drive for the zone's middle; get out near it, or when stuck. */
  private driveCar(game: Game, car: Vehicle, dt: number): void {
    const { self } = this;
    const { center, radius } = game.zone;
    const toX = center.x - self.position.x;
    const toZ = center.y - self.position.z;
    const fromCenter = Math.hypot(toX, toZ);
    this.carStuckFor = Math.abs(car.speed) < BOT.carStuckSpeed ? this.carStuckFor + dt : 0;
    const stuck = this.carStuckFor > BOT.carStuckAfter;
    // Out near the middle; in a zone smaller than that, once well inside its edge.
    const exitAt = Math.min(BOT.driveTo, Math.max(radius - BOT.carExitInside, BOT.carExitInside));
    if (fromCenter < exitAt || stuck) {
      if (stuck) this.abandoned = car;
      self.controls.move.set(0, 0);
      self.controls.interact = true; // out; tried again next step if there's no room yet
      return;
    }
    self.controls.move.set(toX / fromCenter, toZ / fromCenter);
  }

  private trackStuck(dt: number): void {
    const moved = this.self.position.distanceTo(this.lastPosition);
    const wanted = this.self.controls.move.lengthSq() > BOT.stuckMinInput ** 2;
    this.stuckFor = wanted && moved < this.self.def.speed * dt * BOT.stuckMoveShare ? this.stuckFor + dt : 0;
    this.lastPosition.copy(this.self.position);
  }
}
