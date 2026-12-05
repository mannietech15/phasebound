import { Vector2, Vector3 } from "three";
import type { CharacterDef } from "../characters";
import { MUZZLE } from "../config";
import type { FighterBody } from "./physics";

/** What a fighter wants to do this step. The player's input and the bot AI both fill this in. */
export interface Controls {
  /** Desired movement direction on the ground, length 0 to 1. */
  move: Vector2;
  /** Where the fighter is aiming, in world space. */
  aimPoint: Vector3;
  shoot: boolean;
  power: boolean;
  /** A jump was pressed. The rules clear it once they've taken it in. */
  jump: boolean;
}

export function emptyControls(): Controls {
  return { move: new Vector2(), aimPoint: new Vector3(), shoot: false, power: false, jump: false };
}

/**
 * One fighter's state in the rules. No meshes here: `view/fighter-view.ts` draws it.
 * `position` is the point between the feet.
 */
export class Fighter {
  readonly position = new Vector3();
  /** Where the fighter was at the start of the last step, so the view can draw in between. */
  readonly previousPosition = new Vector3();
  readonly controls = emptyControls();
  /** Facing angle around the vertical axis; 0 faces +z. */
  yaw = 0;
  previousYaw = 0;
  health: number;
  alive = true;
  kills = 0;
  powerCooldown = 0;
  fireCooldown = 0;
  dashTimeLeft = 0;
  readonly dashDirection = new Vector2();
  /** Vertical speed in m/s, positive is up. Gravity pulls it down while airborne. */
  verticalSpeed = 0;
  grounded = true;
  /** Seconds of healing left (Tidemend). */
  healTimeLeft = 0;
  /** Seconds left in which a recent jump press still counts (input buffering). */
  jumpBuffer = 0;
  /** Seconds left in which the fighter may still jump after leaving the ground. */
  coyoteTime = 0;
  /**
   * True when the bot AI drives this fighter. Separate from `isPlayer` because the sim and
   * demo mode let a bot play your fighter, and it must then follow the bots' rules.
   */
  controlledByBot = false;

  constructor(
    readonly id: number,
    readonly def: CharacterDef,
    readonly name: string,
    readonly isPlayer: boolean,
    readonly body: FighterBody,
  ) {
    this.health = def.maxHealth;
  }

  /** Where bullets leave the gun: in front of the right hand. */
  muzzle(target: Vector3): Vector3 {
    const forwardX = Math.sin(this.yaw);
    const forwardZ = Math.cos(this.yaw);
    return target.set(
      this.position.x + forwardX * MUZZLE.forward - forwardZ * MUZZLE.right,
      this.position.y + MUZZLE.height,
      this.position.z + forwardZ * MUZZLE.forward + forwardX * MUZZLE.right,
    );
  }

  get isDashing(): boolean {
    return this.dashTimeLeft > 0;
  }
}
