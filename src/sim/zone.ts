import { Vector2 } from "three";
import { ZONE_PHASES, ZONE_SHIFT, ZONE_START_RADIUS } from "../config";
import type { Rng } from "./rng";

/**
 * The safe zone. Each phase waits, then shrinks to a smaller circle that sits somewhere inside
 * the current one, so the fight is pushed to a place nobody could plan for.
 * Rules only: `view/zone-view.ts` draws it.
 */
export class Zone {
  readonly center = new Vector2(0, 0);
  radius = ZONE_START_RADIUS;
  readonly nextCenter = new Vector2(0, 0);
  nextRadius = ZONE_START_RADIUS;
  damagePerSecond = 0;

  private phase = 0;
  private elapsed = 0;
  private readonly startCenter = new Vector2();
  private startRadius = ZONE_START_RADIUS;

  constructor(private readonly rng: Rng) {
    this.planNextCircle();
  }

  update(dt: number): void {
    const current = ZONE_PHASES[this.phase];
    if (!current) return; // the last phase has finished: the zone stays where it is
    this.elapsed += dt;
    this.damagePerSecond = current.dps;
    if (this.elapsed > current.wait) {
      const t = Math.min(1, (this.elapsed - current.wait) / current.shrink);
      this.center.lerpVectors(this.startCenter, this.nextCenter, t);
      this.radius = this.startRadius + (this.nextRadius - this.startRadius) * t;
      if (t >= 1) {
        this.phase++;
        this.elapsed = 0;
        this.planNextCircle();
      }
    }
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
    const dist = Math.sqrt(this.rng()) * room * ZONE_SHIFT;
    this.nextCenter.set(this.center.x + Math.cos(angle) * dist, this.center.y + Math.sin(angle) * dist);
    this.nextRadius = next.radius;
  }
}
