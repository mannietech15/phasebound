import * as THREE from "three";
import { HITBOX, RIFLE_HOLD, SKY_POSE } from "../config";
import type { Fighter } from "../sim/fighter";
import { Body, type BodyModel } from "./body-model";
import { Canopy } from "./canopy-model";

/** How long a fighter flashes white when hurt, and how the body falls when it dies (seconds). */
const HIT_FLASH = 0.12;
const TOPPLE_TIME = 0.4;
const SINK_AFTER = 1.5;
const SINK_SPEED = 0.8;

const moved = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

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
  /** Only the simple-shapes fallback has a separate gun; the body carries its own rifle. */
  private readonly gun: THREE.Mesh | null;
  private readonly healthBar: THREE.Group | null;
  private readonly healthFill: THREE.Mesh | null;
  private readonly lastDrawn = new THREE.Vector3();
  /**
   * The body hangs from a pivot at the hips, so a diver tips forward around their middle
   * rather than around their feet. `inner` puts the feet back at the group's origin.
   */
  private readonly tilt = new THREE.Group();
  private readonly inner = new THREE.Group();
  private canopy: Canopy | null = null;
  private skyTime = 0;

  constructor(readonly fighter: Fighter, model: BodyModel | null) {
    const { def } = fighter;
    this.tilt.position.y = SKY_POSE.pivot;
    this.inner.position.y = -SKY_POSE.pivot;
    this.tilt.add(this.inner);
    this.group.add(this.tilt);
    // Turn first, then tip forward in the turned frame.
    this.group.rotation.order = "YXZ";
    if (model) {
      this.body = new Body(model, def, fighter.weapon.id);
      this.gun = null;
      this.flashMaterials = [this.body.material];
      this.inner.add(this.body.mesh);
    } else {
      this.body = null;
      this.gun = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.75), new THREE.MeshStandardMaterial({ color: 0x2a2420 }));
      this.gun.castShadow = true;
      this.gun.position.set(-0.4, 1.2, 0.45);
      this.flashMaterials = this.buildShapes();
      this.inner.add(this.gun);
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
    for (const mesh of [body, head, band]) mesh.castShadow = true;
    this.inner.add(body, head, band);
    return [bodyMaterial];
  }

  flash(): void {
    this.hitFlash = HIT_FLASH;
  }

  /** The muzzle in world space, or null when drawn as simple shapes. */
  muzzle(out: THREE.Vector3): THREE.Vector3 | null {
    return this.body ? this.body.muzzle(out) : null;
  }

  /** This fighter just fired: kick the rifle back. */
  fired(): void {
    this.body?.kick();
  }

  /**
   * Places the model between the fighter's last two simulated positions. `alpha` is how far
   * real time has moved past the last step (0 to 1), which keeps motion smooth at any frame rate.
   */
  sync(alpha: number, frameTime: number, camera: THREE.Camera): void {
    const f = this.fighter;
    // Aboard the dropship, fighters are inside the hull.
    this.group.visible = f.sky !== "ship";
    // At the wheel, the driver sits under the car's smoked-glass canopy: their body isn't drawn
    // (a tall model would poke through the roof), but their health bar still shows above it.
    this.inner.visible = f.vehicle === null || !f.alive;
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
      moved.applyAxisAngle(UP, -this.group.rotation.y);
      // A dash covers metres in a few frames: don't let the legs spin wildly through it.
      if (!f.alive || f.isDashing) moved.set(0, 0, 0);
      // Up/down aim, from the shoulder to the aim point.
      const aim = f.controls.aimPoint;
      const flat = Math.hypot(aim.x - f.position.x, aim.z - f.position.z);
      const aimPitch = flat > 0.5 ? Math.atan2(aim.y - (f.position.y + RIFLE_HOLD.pivot[1]), flat) : 0;
      if (f.alive) {
        const sky = f.vehicle ? "drive" : f.sky === "dive" || f.sky === "chute" ? f.sky : null;
        this.body.pose({
          moved, frameTime, maxSpeed: f.runSpeed, airborne: !f.grounded, verticalSpeed: f.verticalSpeed, aimPitch, sky,
        });
      }
    }
    this.updateSky(frameTime);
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

  /** The dive's forward tip, and the parachute. */
  private updateSky(frameTime: number): void {
    const f = this.fighter;
    const target = f.sky === "dive" ? SKY_POSE.diveTilt : 0;
    this.tilt.rotation.x += (target - this.tilt.rotation.x) * Math.min(1, frameTime * SKY_POSE.tiltRate);
    if (f.sky === "chute" && !this.canopy) {
      this.canopy = new Canopy(f.def.accent);
      this.group.add(this.canopy.group);
    }
    if (this.canopy) {
      this.skyTime += frameTime;
      this.canopy.update(f.sky === "chute" ? f.chuteOpen : 0, this.skyTime);
    }
  }
}

/** Blends two angles the short way round. */
function lerpAngle(from: number, to: number, t: number): number {
  const diff = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + diff * t;
}
