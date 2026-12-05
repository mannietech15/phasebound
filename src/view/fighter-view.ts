import * as THREE from "three";
import { HITBOX, type Point3, RIFLE_POSE } from "../config";
import type { Fighter } from "../sim/fighter";
import { Body, type BodyModel } from "./body-model";

/** How long a fighter flashes white when hurt, and how the body falls when it dies (seconds). */
const HIT_FLASH = 0.12;
const TOPPLE_TIME = 0.4;
const SINK_AFTER = 1.5;
const SINK_SPEED = 0.8;

const gunOffset = new THREE.Vector3(...(RIFLE_POSE.gunFromHand satisfies Point3));
const moved = new THREE.Vector3();
const hand = new THREE.Vector3();

/**
 * Draws one fighter: the human body when its model loaded (or simple shapes when it didn't),
 * a gun, and (for bots) a health bar.
 */
export class FighterView {
  readonly group = new THREE.Group();
  /**
   * An invisible stand-in for aiming rays: hitting a skinned mesh means skinning thousands of
   * triangles on the CPU every frame, while this simple shape matches the real hitbox.
   */
  readonly aimProxy: THREE.Mesh;
  private hitFlash = 0;
  private deadFor = 0;
  private readonly flashMaterials: THREE.MeshStandardMaterial[];
  private readonly body: Body | null;
  private readonly gun: THREE.Mesh;
  private readonly healthBar: THREE.Group | null;
  private readonly healthFill: THREE.Mesh | null;
  private readonly lastDrawn = new THREE.Vector3();

  constructor(readonly fighter: Fighter, model: BodyModel | null) {
    const { def } = fighter;
    const dark = new THREE.MeshStandardMaterial({ color: 0x2a2420, roughness: 0.5 });
    this.gun = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.75), dark);
    this.gun.castShadow = true;

    if (model) {
      this.body = new Body(model, def);
      this.flashMaterials = [this.body.material];
      this.group.add(this.body.mesh, this.gun);
    } else {
      this.body = null;
      this.flashMaterials = this.buildShapes();
    }

    this.aimProxy = new THREE.Mesh(
      new THREE.CylinderGeometry(HITBOX.radius, HITBOX.radius, HITBOX.top, 12),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    this.aimProxy.position.y = HITBOX.top / 2;
    this.group.add(this.aimProxy);

    if (fighter.isPlayer) {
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
    this.lastDrawn.copy(fighter.position);
  }

  /** The look used before human models: a capsule body, head and headband. */
  private buildShapes(): THREE.MeshStandardMaterial[] {
    const { def } = this.fighter;
    const bodyMaterial = new THREE.MeshStandardMaterial({ color: def.color, roughness: 0.7 });
    const accent = new THREE.MeshStandardMaterial({ color: def.accent, roughness: 0.6 });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.45, 0.8, 4, 12), bodyMaterial);
    body.position.y = 0.9;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 12), accent);
    head.position.y = 1.65;
    // A headband in the body colour, so you can tell fighters apart from behind.
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.05, 6, 20), bodyMaterial);
    band.position.y = 1.72;
    band.rotation.x = Math.PI / 2;
    this.gun.position.set(-0.4, 1.2, 0.45);
    for (const mesh of [body, head, band]) mesh.castShadow = true;
    this.group.add(body, head, band, this.gun);
    return [bodyMaterial];
  }

  flash(): void {
    this.hitFlash = HIT_FLASH;
  }

  /**
   * Places the model between the fighter's last two simulated positions. `alpha` is how far
   * real time has moved past the last step (0 to 1), which keeps motion smooth at any frame rate.
   */
  sync(alpha: number, frameTime: number, camera: THREE.Camera): void {
    const f = this.fighter;
    this.group.position.lerpVectors(f.previousPosition, f.position, alpha);
    this.group.rotation.y = lerpAngle(f.previousYaw, f.yaw, alpha);
    this.hitFlash = Math.max(0, this.hitFlash - frameTime);
    for (const material of this.flashMaterials) {
      material.emissive.setHex(this.hitFlash > 0 ? 0xffffff : 0x000000);
      material.emissiveIntensity = this.hitFlash > 0 ? 0.6 : 0;
    }
    if (this.body) {
      // How far the body moved since the last frame, turned into its own facing.
      moved.subVectors(this.group.position, this.lastDrawn);
      moved.y = 0;
      moved.applyAxisAngle(new THREE.Vector3(0, 1, 0), -this.group.rotation.y);
      // A dash covers metres in a few frames: don't let the legs spin wildly through it.
      const dashing = f.isDashing;
      this.body.pose(f.alive && !dashing ? moved : moved.set(0, 0, 0), frameTime, f.def.speed, !f.grounded);
      this.body.rightHand(hand, this.group);
      this.gun.position.copy(hand).add(gunOffset);
    }
    this.lastDrawn.copy(this.group.position);
    if (!f.alive) {
      // Topple backwards, then sink into the ground.
      this.deadFor += frameTime;
      this.group.rotation.x = -Math.min(1, this.deadFor / TOPPLE_TIME) * (Math.PI / 2);
      this.group.position.y -= Math.max(0, this.deadFor - SINK_AFTER) * SINK_SPEED;
    }
    if (this.healthBar && this.healthFill) {
      this.healthBar.visible = f.alive;
      // Billboard: undo the body's turn, then face the camera.
      this.healthBar.quaternion.copy(this.group.quaternion).invert().multiply(camera.quaternion);
      const ratio = Math.max(0, f.health / f.def.maxHealth);
      this.healthFill.scale.x = Math.max(ratio, 0.001);
      this.healthFill.position.x = -(1 - ratio) / 2;
    }
  }
}

/** Blends two angles the short way round. */
function lerpAngle(from: number, to: number, t: number): number {
  const diff = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + diff * t;
}
