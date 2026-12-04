import * as THREE from "three";
import { ZONE_PHASES, ZONE_START_RADIUS } from "./config";
import type { Rng } from "./rng";

/**
 * The safe zone. Each phase waits, then shrinks to a smaller circle that sits somewhere inside
 * the current one, so the fight is pushed to a place nobody could plan for.
 */
export class Zone {
  readonly center = new THREE.Vector2(0, 0);
  radius = ZONE_START_RADIUS;
  readonly nextCenter = new THREE.Vector2(0, 0);
  nextRadius = ZONE_START_RADIUS;
  damagePerSecond = 0;

  private phase = 0;
  private elapsed = 0;
  private readonly startCenter = new THREE.Vector2();
  private startRadius = ZONE_START_RADIUS;
  private readonly wall: THREE.Mesh;
  private readonly marker: THREE.Mesh;

  constructor(scene: THREE.Scene, private readonly rng: Rng) {
    this.wall = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1, 12, 96, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xe8643a, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false,
      }),
    );
    this.wall.position.y = 6;
    this.marker = new THREE.Mesh(
      new THREE.RingGeometry(0.985, 1, 128),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, side: THREE.DoubleSide }),
    );
    this.marker.rotation.x = -Math.PI / 2;
    this.marker.position.y = 0.05;
    scene.add(this.wall, this.marker);
    this.planNextCircle();
    this.syncMeshes();
  }

  update(dt: number): void {
    const current = ZONE_PHASES[this.phase];
    if (!current) return; // the last phase has finished: the zone stays where it is
    this.elapsed += dt;
    this.damagePerSecond = current.dps;
    if (this.elapsed > current.wait) {
      const t = Math.min(1, (this.elapsed - current.wait) / current.shrink);
      this.center.lerpVectors(this.startCenter, this.nextCenter, t);
      this.radius = THREE.MathUtils.lerp(this.startRadius, this.nextRadius, t);
      if (t >= 1) {
        this.phase++;
        this.elapsed = 0;
        this.planNextCircle();
      }
    }
    this.syncMeshes();
  }

  contains(x: number, z: number, margin = 0): boolean {
    return Math.hypot(x - this.center.x, z - this.center.y) <= this.radius - margin;
  }

  /** What the HUD shows: "Zone shrinks in 12 s" or "Zone shrinking: 8 s". */
  status(): { label: string; seconds: number } {
    const current = ZONE_PHASES[this.phase];
    if (!current) return { label: "Final zone", seconds: 0 };
    if (this.elapsed < current.wait) return { label: "Zone shrinks in", seconds: current.wait - this.elapsed };
    return { label: "Zone shrinking", seconds: current.wait + current.shrink - this.elapsed };
  }

  private planNextCircle(): void {
    const next = ZONE_PHASES[this.phase];
    this.startCenter.copy(this.center);
    this.startRadius = this.radius;
    if (!next) return;
    // Any centre within (radius - nextRadius) keeps the new circle inside the old one.
    const room = Math.max(0, this.radius - next.radius);
    const angle = this.rng() * Math.PI * 2;
    const dist = Math.sqrt(this.rng()) * room * 0.8;
    this.nextCenter.set(this.center.x + Math.cos(angle) * dist, this.center.y + Math.sin(angle) * dist);
    this.nextRadius = next.radius;
  }

  private syncMeshes(): void {
    this.wall.position.set(this.center.x, 6, this.center.y);
    this.wall.scale.set(this.radius, 1, this.radius);
    this.marker.position.set(this.nextCenter.x, 0.05, this.nextCenter.y);
    this.marker.scale.setScalar(Math.max(this.nextRadius, 0.5));
  }
}
