import * as THREE from "three";
import { AIM_ASSIST } from "../config";
import type { Fighter } from "../sim/fighter";
import type { Game } from "../sim/game";

/**
 * Lock-on aim assist for the player (browser only; bots aim on their own).
 *
 * An enemy locks only when the crosshair is already close to them: within a small angle of the
 * crosshair AND passing within a metre or two of their body, in range of your gun, with nothing
 * in the way. Both limits matter. The angle stops it grabbing someone at the edge of the screen;
 * the metres stop it at long range, where a small angle is a wide miss. Far from everyone it
 * does nothing at all, so it never snaps your aim onto someone you weren't aiming at.
 *
 * Once locked, a target stays locked inside a wider cone (hysteresis), so the lock doesn't
 * flicker between two enemies standing close together.
 */

export interface Lock {
  readonly enemy: Fighter;
  /** Where the shot goes: the chest, or the head when the crosshair is nearer the head. */
  readonly aim: THREE.Vector3;
}

const chest = new THREE.Vector3();
const head = new THREE.Vector3();
const eye = new THREE.Vector3();
const toPoint = new THREE.Vector3();
const closest = new THREE.Vector3();

/** How far the ray misses a point (metres) and at what angle (radians); null if behind it. */
function miss(origin: THREE.Vector3, direction: THREE.Vector3, point: THREE.Vector3): { metres: number; angle: number } | null {
  toPoint.subVectors(point, origin);
  const along = toPoint.dot(direction);
  if (along <= 0) return null;
  closest.copy(origin).addScaledVector(direction, along);
  const metres = closest.distanceTo(point);
  return { metres, angle: Math.atan2(metres, along) };
}

export class AimAssist {
  private target: Fighter | null = null;
  private readonly aim = new THREE.Vector3();

  /** Forgets the lock (a new match, or the player died). */
  reset(): void {
    this.target = null;
  }

  /**
   * The enemy the crosshair is locked onto, or null. `origin` and `direction` are the
   * crosshair's ray from the camera; `touch` uses the wider cone made for thumbs.
   */
  find(game: Game, origin: THREE.Vector3, direction: THREE.Vector3, touch: boolean): Lock | null {
    const player = game.player;
    // No lock while driving (a driver can't shoot) or before the battle starts.
    if (!player.alive || player.inSky || player.vehicle || game.phase !== "battle") {
      this.target = null;
      return null;
    }
    const angle = touch ? AIM_ASSIST.touchAngle : AIM_ASSIST.mouseAngle;
    const metres = touch ? AIM_ASSIST.touchMiss : AIM_ASSIST.mouseMiss;
    eye.set(player.position.x, player.position.y + AIM_ASSIST.eyeHeight, player.position.z);

    type Candidate = { enemy: Fighter; angle: number; head: boolean };
    let kept: Candidate | null = null;
    let best: Candidate | null = null;
    for (const enemy of game.fighters) {
      if (enemy === player || !enemy.alive || enemy.inSky) continue;
      chest.set(enemy.position.x, enemy.position.y + AIM_ASSIST.chestHeight, enemy.position.z);
      if (chest.distanceTo(eye) > player.weapon.range) continue;
      const toChest = miss(origin, direction, chest);
      if (!toChest) continue;
      head.set(enemy.position.x, enemy.position.y + AIM_ASSIST.headHeight, enemy.position.z);
      const toHead = miss(origin, direction, head);
      const nearHead = toHead !== null && toHead.metres < toChest.metres;
      const off = nearHead && toHead ? toHead : toChest;
      const isTarget = enemy === this.target;
      // The current target keeps its lock in a wider cone.
      const scale = isTarget ? AIM_ASSIST.keepScale : 1;
      if (off.angle > angle * scale || off.metres > metres * scale) continue;
      if (!isTarget && best && off.angle >= best.angle) continue;
      if (!game.physics.lineOfSight(eye, nearHead ? head : chest)) continue;
      const candidate = { enemy, angle: off.angle, head: nearHead };
      if (isTarget) kept = candidate;
      else best = candidate;
    }
    best = kept ?? best;
    this.target = best?.enemy ?? null;
    if (!best) return null;
    const p = best.enemy.position;
    this.aim.set(p.x, p.y + (best.head ? AIM_ASSIST.headHeight : AIM_ASSIST.chestHeight), p.z);
    return { enemy: best.enemy, aim: this.aim };
  }
}
