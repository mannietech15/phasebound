import { Vector2, Vector3 } from "three";
import { BOT, BOT_AIM_SPREAD, NOVA_RADIUS } from "../config";
import type { Fighter } from "../sim/fighter";
import type { Game } from "../sim/game";
import { between, type Rng } from "../sim/rng";

/**
 * A simple bot: stay in the zone, pick the nearest visible enemy, keep a fighting distance
 * while strafing, and use its power when it fits. Every bot fights every other fighter, not
 * just you: it's a battle royale. It only fills in `Controls`, the same as the player's input.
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

  constructor(private readonly self: Fighter, private readonly rng: Rng) {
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
    this.strafeIn -= dt;
    if (this.strafeIn <= 0) {
      this.strafe = -this.strafe;
      this.strafeIn = between(this.rng, BOT.strafeSwitch.min, BOT.strafeSwitch.max);
    }
    this.trackStuck(dt);

    const move = new Vector2();
    const target = this.target?.alive ? this.target : null;
    if (target) {
      const toTarget = new Vector2(target.position.x - self.position.x, target.position.z - self.position.z);
      const dist = toTarget.length();
      toTarget.normalize();
      // Close in when far, back off when too close, and always sidestep.
      // Vex wants to be close enough for Ember Nova; everyone else fights at range.
      const rush = self.def.power.kind === "nova" && self.powerCooldown < BOT.rushCooldownBelow
        && dist < BOT.rushStartDistance;
      const close = rush ? BOT.rushDistance : BOT.keepDistance;
      if (dist > close) move.add(toTarget);
      else if (dist < BOT.backOffDistance && close > BOT.backOffDistance) move.sub(toTarget);
      move.add(new Vector2(-toTarget.y, toTarget.x).multiplyScalar(this.strafe * BOT.strafeWeight));

      const spread = BOT_AIM_SPREAD * dist;
      controls.aimPoint.set(
        target.position.x + between(this.rng, -spread, spread),
        target.position.y + BOT.aimHeight + between(this.rng, -spread, spread) * BOT.aimVerticalSpread,
        target.position.z + between(this.rng, -spread, spread),
      );
      controls.shoot = this.targetSeen && this.reaction === 0 && dist < BOT.fireRange;
      controls.power = this.wantsPower(dist, toTarget, move);
    } else {
      if (!this.wanderTo || self.position.distanceTo(this.wanderTo) < BOT.wanderArrive || this.stuckFor > BOT.stuckAfter) {
        const { center, radius } = game.zone;
        this.wanderTo = game.openPoint(this.rng, Math.max(radius * BOT.wanderShare, BOT.wanderMinRadius), center.x, center.y);
        this.stuckFor = 0;
      }
      move.set(this.wanderTo.x - self.position.x, this.wanderTo.z - self.position.z).normalize();
      controls.aimPoint.set(
        self.position.x + move.x * BOT.wanderLookAhead,
        self.position.y + BOT.aimHeight,
        self.position.z + move.y * BOT.wanderLookAhead,
      );
    }

    // The zone overrides everything near its edge: run for the middle.
    const { center, radius } = game.zone;
    const fromCenter = Math.hypot(self.position.x - center.x, self.position.z - center.y);
    if (fromCenter > radius - BOT.zoneMargin) {
      move.set(center.x - self.position.x, center.y - self.position.z).normalize().multiplyScalar(BOT.zoneRunWeight);
    }
    if (this.stuckFor > BOT.sidestepAfter) move.add(new Vector2(-move.y, move.x).multiplyScalar(this.strafe));
    controls.move.copy(move.lengthSq() > 1 ? move.normalize() : move);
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
