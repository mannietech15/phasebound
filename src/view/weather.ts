import * as THREE from "three";
import { WEATHER } from "../config";
import type { Weather as WeatherKind } from "../maps";
import type { Rng } from "../sim/rng";
import { dotTexture } from "./surfaces";

/**
 * Snow, ash or blowing dust. A fixed number of particles lives in a box that travels with the
 * camera: each one falls and drifts, and wraps round the box when it leaves it, so the air
 * always looks full without simulating weather over the whole island.
 */
export class Weather {
  readonly points: THREE.Points;
  private readonly offsets: Float32Array;
  private readonly speeds: Float32Array;
  private time = 0;

  constructor(private readonly kind: Exclude<WeatherKind, "none">, count: number, rng: Rng) {
    const look = WEATHER[kind];
    const { reach, height } = WEATHER;
    this.offsets = new Float32Array(count * 3);
    this.speeds = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      this.offsets[i * 3] = (rng() * 2 - 1) * reach;
      this.offsets[i * 3 + 1] = rng() * height;
      this.offsets[i * 3 + 2] = (rng() * 2 - 1) * reach;
      this.speeds[i] = 0.6 + rng() * 0.8;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    this.points = new THREE.Points(geometry, new THREE.PointsMaterial({
      color: look.colour, size: look.size, map: dotTexture(), transparent: true, opacity: look.opacity,
      depthWrite: false, sizeAttenuation: true,
    }));
    // The box moves with the camera, so the bounds would always be stale.
    this.points.frustumCulled = false;
  }

  animate(frameTime: number, camera: THREE.Vector3): void {
    this.time += frameTime;
    const look = WEATHER[this.kind];
    const { reach, height } = WEATHER;
    const position = this.points.geometry.getAttribute("position") as THREE.BufferAttribute;
    const array = position.array as Float32Array;
    const span = reach * 2;
    for (let i = 0; i < this.speeds.length; i++) {
      const speed = this.speeds[i]!;
      const o = i * 3;
      this.offsets[o]! += (look.drift * speed + Math.sin(this.time * 0.7 + i) * 0.3) * frameTime;
      this.offsets[o + 1]! -= look.fall * speed * frameTime;
      this.offsets[o + 2]! += Math.cos(this.time * 0.5 + i * 1.3) * 0.3 * frameTime;
      // Each particle's place relative to the camera, wrapped into the box.
      array[o] = camera.x - reach + wrap(this.offsets[o]! - camera.x + reach, span);
      array[o + 1] = camera.y - height / 2 + wrap(this.offsets[o + 1]!, height);
      array[o + 2] = camera.z - reach + wrap(this.offsets[o + 2]! - camera.z + reach, span);
    }
    position.needsUpdate = true;
  }
}

function wrap(value: number, span: number): number {
  return ((value % span) + span) % span;
}
