import { Vector2, Vector3 } from "three";
import type { CharacterDef, Loadout, Power } from "../characters";
import type { WeaponDef } from "../weapons";
import { MUZZLE } from "../config";
import type { FighterBody } from "./physics";
import type { Vehicle } from "./vehicle";

/** What a fighter wants to do this step. The player's input and the bot AI both fill this in. */
export interface Controls {
  /** Desired movement direction on the ground, length 0 to 1. */
  move: Vector2;
  /** Where the fighter is aiming, in world space. */
  aimPoint: Vector3;
  shoot: boolean;
  power: boolean;
  /** A jump was pressed (in the air: open the parachute). The rules clear it once taken in. */
  jump: boolean;
  /** Get into a car nearby, or out of the one you drive. The rules clear it once taken in. */
  interact: boolean;
}

/**
 * Where a fighter is in the drop: aboard the dropship, diving head first, under the parachute,
 * or on the ground (null), where the battle happens.
 */
export type SkyState = "ship" | "dive" | "chute" | null;

export function emptyControls(): Controls {
  return { move: new Vector2(), aimPoint: new Vector3(), shoot: false, power: false, jump: false, interact: false };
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
  /** Aboard, diving, gliding, or landed (null). */
  sky: SkyState = null;
  /** Horizontal speed in the air (m/s), x and z. Steering changes it gradually. */
  readonly airVelocity = new Vector2();
  /** How far the parachute has opened, 0 to 1 (the opening slows the fall gradually). */
  chuteOpen = 0;
  /** Seconds the fall has been stopped by something (a steep roof or slope): long enough means landed. */
  skyStall = 0;
  /** The car this fighter is driving, or null on foot. */
  vehicle: Vehicle | null = null;
  readonly weapon: WeaponDef;
  readonly power: Power;

  constructor(
    readonly id: number,
    readonly def: CharacterDef,
    readonly name: string,
    readonly isPlayer: boolean,
    readonly body: FighterBody,
    loadout: Loadout,
  ) {
    this.health = def.maxHealth;
    this.weapon = loadout.weapon;
    this.power = loadout.power;
  }

  /** Run speed with the gun's weight taken into account. */
  get runSpeed(): number {
    return this.def.speed * this.weapon.mobility;
  }

  /** In the dropship or falling: can't shoot, use powers or be hurt. */
  get inSky(): boolean {
    return this.sky !== null;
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
