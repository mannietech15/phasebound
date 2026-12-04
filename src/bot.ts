import * as THREE from "three";
import { BOT_AIM_SPREAD, BOT_SIGHT, NOVA_RADIUS } from "./config";
import type { Fighter } from "./fighter";
import type { Game } from "./game";
import { between, type Rng } from "./rng";

const EYE = new THREE.Vector3(0, 1.4, 0);

/**
 * A simple bot: stay in the zone, pick the nearest visible enemy, keep a fighting distance
 * while strafing, and use its power when it fits. Every bot fights every other fighter, not
 * just you: it's a battle royale.
 */
export class BotBrain {
  private target: Fighter | null = null;
  private targetSeen = false;
  private thinkIn = 0;
  /** Bots wait a moment after spotting someone, so they don't shoot instantly. */
  private reaction = 0;
  private strafe = 1;
  private strafeIn = 0;
  private wanderTo: THREE.Vector3 | null = null;
  private readonly lastPosition = new THREE.Vector3();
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
      this.thinkIn = 0.3;
      this.chooseTarget(game);
    }
    this.reaction = Math.max(0, this.reaction - dt);
    this.strafeIn -= dt;
    if (this.strafeIn <= 0) {
      this.strafe = -this.strafe;
      this.strafeIn = between(this.rng, 0.8, 2.2);
    }
    this.trackStuck(dt);

    const move = new THREE.Vector2();
    const target = this.target?.alive ? this.target : null;
    if (target) {
      const toTarget = new THREE.Vector2(target.position.x - self.position.x, target.position.z - self.position.z);
      const dist = toTarget.length();
      toTarget.normalize();
      // Close in when far, back off when too close, and always sidestep.
      // Vex wants to be close enough for Ember Nova; everyone else fights at range.
      const rush = self.def.power.kind === "nova" && self.powerCooldown < 1 && dist < 12;
      const close = rush ? 4 : 15;
      if (dist > close) move.add(toTarget);
      else if (dist < 7 && close > 7) move.sub(toTarget);
      move.add(new THREE.Vector2(-toTarget.y, toTarget.x).multiplyScalar(this.strafe * 0.8));

      const spread = BOT_AIM_SPREAD * dist;
      controls.aimPoint.set(
        target.position.x + between(this.rng, -spread, spread),
        1.1 + between(this.rng, -spread, spread) * 0.5,
        target.position.z + between(this.rng, -spread, spread),
      );
      controls.shoot = this.targetSeen && this.reaction === 0 && dist < 38;
      controls.power = this.wantsPower(dist, toTarget, move);
    } else {
      if (!this.wanderTo || self.position.distanceTo(this.wanderTo) < 2 || this.stuckFor > 1) {
        const { center, radius } = game.zone;
        this.wanderTo = game.world.openPoint(this.rng, Math.max(radius * 0.6, 2), center.x, center.y);
        this.stuckFor = 0;
      }
      move.set(this.wanderTo.x - self.position.x, this.wanderTo.z - self.position.z).normalize();
      controls.aimPoint.set(self.position.x + move.x * 10, 1.2, self.position.z + move.y * 10);
    }

    // The zone overrides everything near its edge: run for the middle.
    const { center, radius } = game.zone;
    const fromCenter = Math.hypot(self.position.x - center.x, self.position.z - center.y);
    if (fromCenter > radius - 4) {
      move.set(center.x - self.position.x, center.y - self.position.z).normalize().multiplyScalar(1.5);
    }
    if (this.stuckFor > 0.6) move.add(new THREE.Vector2(-move.y, move.x).multiplyScalar(this.strafe));
    controls.move.copy(move.lengthSq() > 1 ? move.normalize() : move);
  }

  private chooseTarget(game: Game): void {
    const eye = this.self.position.clone().add(EYE);
    let best: Fighter | null = null;
    let bestDist = BOT_SIGHT;
    let bestSeen = false;
    for (const other of game.fighters) {
      if (other === this.self || !other.alive) continue;
      const dist = other.position.distanceTo(this.self.position);
      if (dist >= bestDist) continue;
      const seen = game.world.lineOfSight(eye, other.position.clone().add(EYE));
      // Hunt anyone visible, and anyone very close even behind cover.
      if (!seen && dist > 14) continue;
      best = other;
      bestDist = dist;
      bestSeen = seen;
    }
    if (best && best !== this.target) this.reaction = between(this.rng, 0.35, 0.8);
    this.target = best;
    this.targetSeen = bestSeen;
  }

  private wantsPower(dist: number, toTarget: THREE.Vector2, move: THREE.Vector2): boolean {
    const { self } = this;
    if (self.powerCooldown > 0) return false;
    const hurt = self.health / self.def.maxHealth;
    switch (self.def.power.kind) {
      case "nova":
        return dist < NOVA_RADIUS - 0.5;
      case "wall":
        return this.targetSeen && hurt < 0.85 && dist > 6;
      case "dash":
        if (hurt < 0.4 && dist < 18) {
          move.copy(toTarget).negate(); // escape: dash away from the threat
          return true;
        }
        return dist > 20 && this.rng() < 0.01; // sometimes dash in to close the gap
    }
  }

  private trackStuck(dt: number): void {
    const moved = this.self.position.distanceTo(this.lastPosition);
    const wanted = this.self.controls.move.lengthSq() > 0.25;
    this.stuckFor = wanted && moved < this.self.def.speed * dt * 0.2 ? this.stuckFor + dt : 0;
    this.lastPosition.copy(this.self.position);
  }
}
