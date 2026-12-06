import * as THREE from "three";
import { DROP, DROP_VIEW, DROPSHIP, SIM_STEP } from "../config";
import type { Game } from "../sim/game";
import { createRng } from "../sim/rng";
import { Clouds } from "./clouds";
import { Dropship } from "./dropship-model";
import type { QualityPreset } from "./quality";

/**
 * Everything above the island: the dropship on its flight, the cloud layer, and the wind that
 * streaks past the player while diving. It reads the match and never changes it.
 */
export class SkyView {
  readonly group = new THREE.Group();
  private readonly ship: Dropship | null;
  private readonly clouds: Clouds;
  private readonly streaks: THREE.LineSegments;
  private readonly streakMaterial: THREE.LineBasicMaterial;
  /** Each streak's place around the player (x, z) and its height above or below them. */
  private readonly streakSpots: Float32Array;
  private readonly rng = createRng(0x5717);
  private readonly drawnShip = new THREE.Vector3();

  constructor(private readonly game: Game, quality: QualityPreset) {
    const flight = game.flight;
    let route: { start: THREE.Vector3; direction: THREE.Vector3 } | null = null;
    if (flight) {
      this.ship = new Dropship();
      this.group.add(this.ship.group);
      route = {
        start: new THREE.Vector3(flight.start.x, DROP.altitude, flight.start.z),
        direction: new THREE.Vector3(flight.direction.x, 0, flight.direction.y),
      };
    } else {
      this.ship = null;
    }
    this.clouds = new Clouds(game.island.def, quality.clouds, route, game.island.def.layoutSeed);
    this.group.add(this.clouds.mesh);

    const count = DROP_VIEW.streaks;
    this.streakSpots = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) this.placeStreak(i, true);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 6), 3).setUsage(THREE.DynamicDrawUsage));
    this.streakMaterial = new THREE.LineBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this.streaks = new THREE.LineSegments(geometry, this.streakMaterial);
    this.streaks.frustumCulled = false;
    this.group.add(this.streaks);
  }

  /** Where the ship is drawn this frame (between the last two steps), or null without one. */
  shipPosition(alpha: number, out: THREE.Vector3): THREE.Vector3 | null {
    if (!this.game.flight) return null;
    const time = this.game.time - SIM_STEP * (1 - alpha);
    return this.game.shipPosition(time, out);
  }

  update(alpha: number, frameTime: number, camera: THREE.Vector3, player: THREE.Vector3): void {
    const flight = this.game.flight;
    if (this.ship && flight) {
      const time = this.game.time - SIM_STEP * (1 - alpha);
      const visible = time < flight.lastCall + DROP_VIEW.shipLinger;
      this.ship.group.visible = visible;
      if (visible) {
        this.game.shipPosition(time, this.drawnShip);
        this.ship.group.position.copy(this.drawnShip);
        this.ship.group.rotation.y = Math.atan2(flight.direction.x, flight.direction.y);
        // Full thrust while the doors open and just after, then a steady cruise.
        const sinceJump = time - flight.doorsOpen;
        const thrust = sinceJump < 0 ? 0.4 : Math.max(0, 1 - sinceJump / DROPSHIP.thrustTime);
        this.ship.animate(frameTime, thrust);
      }
    }
    this.clouds.update(camera);
    this.updateStreaks(frameTime, player);
  }

  dispose(): void {
    this.ship?.dispose();
    this.clouds.dispose();
    this.streaks.geometry.dispose();
    this.streakMaterial.dispose();
  }

  /** A streak somewhere around the player: below them when `anywhere` is false (new air rushing up). */
  private placeStreak(i: number, anywhere: boolean): void {
    const angle = this.rng() * Math.PI * 2;
    const r = DROP_VIEW.streakNearest + this.rng() * DROP_VIEW.streakRadius;
    this.streakSpots[i * 3] = Math.cos(angle) * r;
    this.streakSpots[i * 3 + 1] = anywhere ? (this.rng() - 0.5) * 30 : -15 - this.rng() * 5;
    this.streakSpots[i * 3 + 2] = Math.sin(angle) * r;
  }

  /** Air rushing up past a diver: lines that fly upwards, brighter the faster the fall. */
  private updateStreaks(frameTime: number, player: THREE.Vector3): void {
    const fighter = this.game.player;
    const diving = fighter.alive && fighter.sky === "dive";
    const fall = Math.max(0, -fighter.verticalSpeed);
    const target = diving ? Math.min(1, fall / DROP.diveFallSpeed) * DROP_VIEW.streakOpacity : 0;
    this.streakMaterial.opacity += (target - this.streakMaterial.opacity) * Math.min(1, frameTime * 4);
    this.streaks.visible = this.streakMaterial.opacity > 0.01;
    if (!this.streaks.visible) return;
    const positions = this.streaks.geometry.getAttribute("position");
    const rise = (fall + 8) * frameTime;
    for (let i = 0; i < DROP_VIEW.streaks; i++) {
      const y = (this.streakSpots[i * 3 + 1] ?? 0) + rise;
      this.streakSpots[i * 3 + 1] = y;
      if (y > 15) this.placeStreak(i, false);
      const x = player.x + (this.streakSpots[i * 3] ?? 0);
      const z = player.z + (this.streakSpots[i * 3 + 2] ?? 0);
      const base = player.y + (this.streakSpots[i * 3 + 1] ?? 0);
      positions.setXYZ(i * 2, x, base, z);
      positions.setXYZ(i * 2 + 1, x, base + DROP_VIEW.streakLength, z);
    }
    positions.needsUpdate = true;
  }
}
