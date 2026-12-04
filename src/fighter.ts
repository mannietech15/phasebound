import * as THREE from "three";
import type { CharacterDef } from "./characters";

/** What a fighter wants to do this frame. The player's input and the bot AI both fill this in. */
export interface Controls {
  /** Desired movement direction on the ground, length 0 to 1. */
  move: THREE.Vector2;
  /** Where the fighter is aiming, in world space. */
  aimPoint: THREE.Vector3;
  shoot: boolean;
  power: boolean;
}

export function emptyControls(): Controls {
  return { move: new THREE.Vector2(), aimPoint: new THREE.Vector3(), shoot: false, power: false };
}

/** One fighter in the arena: its state, and the meshes that draw it. */
export class Fighter {
  readonly position = new THREE.Vector3();
  readonly group = new THREE.Group();
  readonly controls = emptyControls();
  /** Facing angle around the vertical axis; 0 faces +z. */
  yaw = 0;
  health: number;
  alive = true;
  kills = 0;
  powerCooldown = 0;
  fireCooldown = 0;
  dashTimeLeft = 0;
  readonly dashDirection = new THREE.Vector2();
  /** Seconds since death, used for the fall animation. */
  deadFor = 0;
  /**
   * True when the bot AI drives this fighter. Separate from `isPlayer` because the sim and
   * demo mode let a bot play your fighter, and it must then follow the bots' rules.
   */
  controlledByBot = false;

  private hitFlash = 0;
  private readonly bodyMaterial: THREE.MeshStandardMaterial;
  private readonly healthBar: THREE.Group | null;
  private readonly healthFill: THREE.Mesh | null;

  constructor(readonly def: CharacterDef, readonly name: string, readonly isPlayer: boolean) {
    this.health = def.maxHealth;
    this.bodyMaterial = new THREE.MeshStandardMaterial({ color: def.color, roughness: 0.7 });
    const accent = new THREE.MeshStandardMaterial({ color: def.accent, roughness: 0.6 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x2a2420, roughness: 0.5 });

    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.45, 0.8, 4, 12), this.bodyMaterial);
    body.position.y = 0.9;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 12), accent);
    head.position.y = 1.65;
    // A headband in the accent colour, so you can tell fighters apart from behind.
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.05, 6, 20), this.bodyMaterial);
    band.position.y = 1.72;
    band.rotation.x = Math.PI / 2;
    const gun = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.8), dark);
    gun.position.set(-0.4, 1.2, 0.45);
    for (const mesh of [body, head, band, gun]) mesh.castShadow = true;
    this.group.add(body, head, band, gun);

    if (isPlayer) {
      this.healthBar = null;
      this.healthFill = null;
    } else {
      this.healthBar = new THREE.Group();
      const back = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.1), new THREE.MeshBasicMaterial({ color: 0x1b1714 }));
      this.healthFill = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.1), new THREE.MeshBasicMaterial({ color: 0xe8643a }));
      this.healthFill.position.z = 0.001;
      this.healthBar.add(back, this.healthFill);
      this.healthBar.position.y = 2.25;
      this.group.add(this.healthBar);
    }
  }

  /** Where bullets leave the gun: in front of the right hand. */
  muzzle(target: THREE.Vector3): THREE.Vector3 {
    const forwardX = Math.sin(this.yaw);
    const forwardZ = Math.cos(this.yaw);
    return target.set(
      this.position.x + forwardX * 0.85 - forwardZ * 0.4,
      1.2,
      this.position.z + forwardZ * 0.85 + forwardX * 0.4,
    );
  }

  get isDashing(): boolean {
    return this.dashTimeLeft > 0;
  }

  flash(): void {
    this.hitFlash = 0.12;
  }

  /** Advances timers that belong to game time, not to drawing. */
  tick(dt: number): void {
    this.hitFlash = Math.max(0, this.hitFlash - dt);
  }

  /** Copies the simulation state onto the meshes. */
  syncVisuals(dt: number, camera: THREE.Camera): void {
    this.group.position.copy(this.position);
    this.group.rotation.y = this.yaw;
    this.bodyMaterial.emissive.setHex(this.hitFlash > 0 ? 0xffffff : 0x000000);
    this.bodyMaterial.emissiveIntensity = this.hitFlash > 0 ? 0.6 : 0;
    if (!this.alive) {
      // Topple backwards, then sink into the ground.
      this.deadFor += dt;
      this.group.rotation.x = -Math.min(1, this.deadFor / 0.4) * (Math.PI / 2);
      this.group.position.y = -Math.max(0, this.deadFor - 1.5) * 0.8;
    }
    if (this.healthBar && this.healthFill) {
      this.healthBar.visible = this.alive;
      // Billboard: undo the body's turn, then face the camera.
      this.healthBar.quaternion.copy(this.group.quaternion).invert().multiply(camera.quaternion);
      const ratio = Math.max(0, this.health / this.def.maxHealth);
      this.healthFill.scale.x = Math.max(ratio, 0.001);
      this.healthFill.position.x = -(1 - ratio) / 2;
    }
  }
}
