import { Vector2, Vector3 } from "three";
import { BOT, BOT_AIM_SPREAD, NAV, NOVA_RADIUS } from "../config";
import type { Navigator } from "../nav/navigator";
import { buildingHeight, buildingStyle, roofReachable } from "../sim/buildings";
import type { Fighter } from "../sim/fighter";
import type { Game } from "../sim/game";
import type { Vec3 } from "../sim/physics";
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
  private pathFor: "wander" | "chase" | "zone" | null = null;

  constructor(private readonly self: Fighter, private readonly rng: Rng, private readonly nav: Navigator | null = null) {
    // Marked here, so every fighter a brain drives gets the bot fire rate.
    self.controlledByBot = true;
  }

  think(game: Game, dt: number): void {
    const { self } = this;
    const controls = self.controls;
    controls.shoot = false;
    controls.power = false;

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
    const target = this.target?.alive ? this.target : null;
    const { center, radius } = game.zone;
    const fromCenter = Math.hypot(self.position.x - center.x, self.position.z - center.y);
    const fleeing = fromCenter > radius - BOT.zoneMargin;

    if (fleeing) {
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
        target.position.y + BOT.aimHeight + between(this.rng, -spread, spread) * BOT.aimVerticalSpread,
        target.position.z + between(this.rng, -spread, spread),
      );
      controls.shoot = this.targetSeen && this.reaction === 0 && dist < BOT.fireRange;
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
    // Vex wants to be close enough for Ember Nova; everyone else fights at range.
    const rush = self.def.power.kind === "nova" && self.powerCooldown < BOT.rushCooldownBelow
      && dist < BOT.rushStartDistance;
    const close = rush ? BOT.rushDistance : BOT.keepDistance;
    if (dist > close) move.add(toTarget);
    else if (dist < BOT.backOffDistance && close > BOT.backOffDistance) move.sub(toTarget);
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
  private followPath(purpose: "wander" | "chase" | "zone", goal: Vec3, repathEvery: number, move: Vector2): boolean {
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
    let bestDist: number = BOT.sight;
    let bestSeen = false;
    for (const other of game.fighters) {
      if (other === this.self || !other.alive) continue;
      const dist = other.position.distanceTo(this.self.position);
      if (dist >= bestDist) continue;
      const otherEye = other.position.clone();
      otherEye.y += BOT.eyeHeight;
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
    switch (self.def.power.kind) {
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

  private trackStuck(dt: number): void {
    const moved = this.self.position.distanceTo(this.lastPosition);
    const wanted = this.self.controls.move.lengthSq() > BOT.stuckMinInput ** 2;
    this.stuckFor = wanted && moved < this.self.def.speed * dt * BOT.stuckMoveShare ? this.stuckFor + dt : 0;
    this.lastPosition.copy(this.self.position);
  }
}
