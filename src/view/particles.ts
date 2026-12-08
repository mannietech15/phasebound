import * as THREE from "three";

/**
 * A pool of soft round particles drawn in one draw call: fire, smoke, sparks, embers, dust.
 * Each particle moves on its own (velocity, gravity, drag) and blends its size, colour and
 * opacity from start to end over its life. Two pools are used: an additive one for things
 * that give off light (fire, sparks) and a normal one for things that block it (smoke, dust).
 */
export interface ParticleSpec {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  life: number;
  size: [number, number];
  colour: [THREE.ColorRepresentation, THREE.ColorRepresentation];
  opacity: [number, number];
  /** Metres per second squared, downwards. Negative rises (hot smoke). */
  gravity?: number;
  /** Share of speed lost per second (0 none, 3 stops fast). */
  drag?: number;
}

/** Numbers of per-particle state kept in `ParticlePool.state`. */
const STATE = 8;

const VERTEX = `
attribute float size;
attribute vec4 tint;
varying vec4 vTint;
uniform float pixelsPerMetre;
void main() {
  vTint = tint;
  vec4 view = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * view;
  gl_PointSize = size * pixelsPerMetre / max(-view.z, 0.05);
}`;

const FRAGMENT = `
varying vec4 vTint;
void main() {
  // A soft disc: bright middle, fading edge.
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = smoothstep(1.0, 0.0, d);
  if (a * vTint.a < 0.004) discard;
  gl_FragColor = vec4(vTint.rgb, vTint.a * a * a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Scratch colour for reading a spec's colours; nothing keeps a reference to it. */
const scratch = new THREE.Color();

/**
 * Particle state lives in typed arrays allocated once, not in an object per particle: a gun
 * fight spawns hundreds a second, and garbage from each one made frames hitch on phones.
 */
export class ParticlePool {
  readonly points: THREE.Points;
  private readonly capacity: number;
  private readonly alive: Uint8Array;
  /** Per particle: age, life, size0, size1, opacity0, opacity1, gravity, drag. */
  private readonly state: Float32Array;
  /** Per particle: start r, g, b, end r, g, b. */
  private readonly colours: Float32Array;
  private readonly velocities: Float32Array;
  private readonly positions: Float32Array;
  private readonly sizes: Float32Array;
  private readonly tints: Float32Array;
  private readonly geometry = new THREE.BufferGeometry();
  private readonly material: THREE.ShaderMaterial;
  private next = 0;
  private live = 0;

  constructor(capacity: number, additive: boolean) {
    this.capacity = capacity;
    this.alive = new Uint8Array(capacity);
    this.state = new Float32Array(capacity * STATE);
    this.colours = new Float32Array(capacity * 6);
    this.velocities = new Float32Array(capacity * 3);
    this.positions = new Float32Array(capacity * 3);
    this.sizes = new Float32Array(capacity);
    this.tints = new Float32Array(capacity * 4);
    this.geometry.setAttribute("position", new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute("size", new THREE.BufferAttribute(this.sizes, 1).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute("tint", new THREE.BufferAttribute(this.tints, 4).setUsage(THREE.DynamicDrawUsage));
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: { pixelsPerMetre: { value: 600 } },
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(this.geometry, this.material);
    // Particles move every frame anywhere in the world; culling by the first bounds would hide them.
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 3 : 2;
  }

  /** Call when the canvas height or field of view changes, so sizes are in metres. */
  setViewport(heightPixels: number, fovDegrees: number): void {
    this.material.uniforms.pixelsPerMetre!.value = heightPixels / (2 * Math.tan(THREE.MathUtils.degToRad(fovDegrees) / 2));
  }

  spawn(spec: ParticleSpec): void {
    const i = this.next;
    this.next = (this.next + 1) % this.capacity; // the oldest is replaced when full
    if (!this.alive[i]) this.live++;
    this.alive[i] = 1;
    const s = i * STATE;
    this.state[s] = 0;
    this.state[s + 1] = spec.life;
    this.state[s + 2] = spec.size[0];
    this.state[s + 3] = spec.size[1];
    this.state[s + 4] = spec.opacity[0];
    this.state[s + 5] = spec.opacity[1];
    this.state[s + 6] = spec.gravity ?? 0;
    this.state[s + 7] = spec.drag ?? 0;
    scratch.set(spec.colour[0]);
    this.colours[i * 6] = scratch.r;
    this.colours[i * 6 + 1] = scratch.g;
    this.colours[i * 6 + 2] = scratch.b;
    scratch.set(spec.colour[1]);
    this.colours[i * 6 + 3] = scratch.r;
    this.colours[i * 6 + 4] = scratch.g;
    this.colours[i * 6 + 5] = scratch.b;
    this.velocities[i * 3] = spec.velocity.x;
    this.velocities[i * 3 + 1] = spec.velocity.y;
    this.velocities[i * 3 + 2] = spec.velocity.z;
    this.positions[i * 3] = spec.position.x;
    this.positions[i * 3 + 1] = spec.position.y;
    this.positions[i * 3 + 2] = spec.position.z;
  }

  update(dt: number): void {
    if (this.live === 0) return;
    const { state, colours, velocities: vel, positions: pos } = this;
    for (let i = 0; i < this.capacity; i++) {
      if (!this.alive[i]) continue;
      const s = i * STATE;
      const age = state[s]! + dt;
      const life = state[s + 1]!;
      if (age >= life) {
        this.alive[i] = 0;
        this.live--;
        this.sizes[i] = 0;
        this.tints[i * 4 + 3] = 0;
        continue;
      }
      state[s] = age;
      const t = age / life;
      const keep = Math.max(0, 1 - state[s + 7]! * dt);
      const v = i * 3;
      vel[v] = vel[v]! * keep;
      vel[v + 1] = vel[v + 1]! * keep - state[s + 6]! * dt;
      vel[v + 2] = vel[v + 2]! * keep;
      pos[v] = pos[v]! + vel[v]! * dt;
      pos[v + 1] = pos[v + 1]! + vel[v + 1]! * dt;
      pos[v + 2] = pos[v + 2]! + vel[v + 2]! * dt;
      this.sizes[i] = state[s + 2]! + (state[s + 3]! - state[s + 2]!) * t;
      const c = i * 6;
      const tint = i * 4;
      this.tints[tint] = colours[c]! + (colours[c + 3]! - colours[c]!) * t;
      this.tints[tint + 1] = colours[c + 1]! + (colours[c + 4]! - colours[c + 1]!) * t;
      this.tints[tint + 2] = colours[c + 2]! + (colours[c + 5]! - colours[c + 2]!) * t;
      this.tints[tint + 3] = state[s + 4]! + (state[s + 5]! - state[s + 4]!) * t;
    }
    for (const name of ["position", "size", "tint"]) this.geometry.getAttribute(name).needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}

/** A random direction, optionally biased upwards (`up` 0 = any way, 1 = straight up). */
export function randomDirection(out: THREE.Vector3, up = 0): THREE.Vector3 {
  const y = up + (1 - up) * (Math.random() * 2 - 1);
  const r = Math.sqrt(Math.max(0, 1 - y * y));
  const a = Math.random() * Math.PI * 2;
  return out.set(Math.cos(a) * r, y, Math.sin(a) * r);
}
