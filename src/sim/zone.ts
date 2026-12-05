import { Vector2 } from "three";
import { ZONE_CENTRE_TRIES, ZONE_PHASES, ZONE_SHIFT } from "../config";
import type { Rng } from "./rng";

/**
 * The safe zone. Each phase waits, then shrinks to a smaller circle that sits somewhere inside
 * the current one, so the fight is pushed to a place nobody could plan for. Circles are placed
 * over land, so the last fight never happens out at sea.
 * Rules only: `view/zone-view.ts` draws it.
 */
export class Zone {
  readonly center = new Vector2(0, 0);
  radius: number;
  readonly nextCenter = new Vector2(0, 0);
  nextRadius: number;
  damagePerSecond = 0;

  private phase = 0;
  private elapsed = 0;
  private readonly startCenter = new Vector2();
  private startRadius: number;

  /**
   * `startRadius` covers the whole island; `onLand` says whether a point is somewhere a
   * fighter can stand.
   */
  constructor(private readonly rng: Rng, private readonly fullRadius: number,
    private readonly onLand: (x: number, z: number) => boolean = () => true) {
    this.radius = fullRadius;
    this.nextRadius = fullRadius;
    this.startRadius = fullRadius;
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
    this.nextRadius = this.fullRadius * next.share;
    // Any centre within (radius - nextRadius) keeps the new circle inside the old one.
    const room = Math.max(0, this.radius - this.nextRadius);
    for (let attempt = 0; attempt < ZONE_CENTRE_TRIES; attempt++) {
      const angle = this.rng() * Math.PI * 2;
      const dist = Math.sqrt(this.rng()) * room * ZONE_SHIFT;
      this.nextCenter.set(this.center.x + Math.cos(angle) * dist, this.center.y + Math.sin(angle) * dist);
      if (this.onLand(this.nextCenter.x, this.nextCenter.y)) return;
    }
    this.nextCenter.copy(this.center); // nowhere better found: shrink in place
  }
}
