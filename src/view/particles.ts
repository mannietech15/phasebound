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

interface Particle {
  age: number;
  life: number;
  size0: number;
  size1: number;
  colour0: THREE.Color;
  colour1: THREE.Color;
  opacity0: number;
  opacity1: number;
  gravity: number;
  drag: number;
  velocity: THREE.Vector3;
}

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

export class ParticlePool {
  readonly points: THREE.Points;
  private readonly particles: (Particle | null)[];
  private readonly positions: Float32Array;
  private readonly sizes: Float32Array;
  private readonly tints: Float32Array;
  private readonly geometry = new THREE.BufferGeometry();
  private readonly material: THREE.ShaderMaterial;
  private next = 0;
  private live = 0;

  constructor(capacity: number, additive: boolean) {
    this.particles = new Array<Particle | null>(capacity).fill(null);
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
    this.next = (this.next + 1) % this.particles.length; // the oldest is replaced when full
    if (!this.particles[i]) this.live++;
    this.particles[i] = {
      age: 0,
      life: spec.life,
      size0: spec.size[0],
      size1: spec.size[1],
      colour0: new THREE.Color(spec.colour[0]),
      colour1: new THREE.Color(spec.colour[1]),
      opacity0: spec.opacity[0],
      opacity1: spec.opacity[1],
      gravity: spec.gravity ?? 0,
      drag: spec.drag ?? 0,
      velocity: spec.velocity.clone(),
    };
    this.positions.set([spec.position.x, spec.position.y, spec.position.z], i * 3);
  }

  update(dt: number): void {
    if (this.live === 0) return;
    const colour = new THREE.Color();
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p) continue;
      p.age += dt;
      if (p.age >= p.life) {
        this.particles[i] = null;
        this.live--;
        this.sizes[i] = 0;
        this.tints[i * 4 + 3] = 0;
        continue;
      }
      const t = p.age / p.life;
      p.velocity.multiplyScalar(Math.max(0, 1 - p.drag * dt));
      p.velocity.y -= p.gravity * dt;
      this.positions[i * 3] += p.velocity.x * dt;
      this.positions[i * 3 + 1] += p.velocity.y * dt;
      this.positions[i * 3 + 2] += p.velocity.z * dt;
      this.sizes[i] = p.size0 + (p.size1 - p.size0) * t;
      colour.copy(p.colour0).lerp(p.colour1, t);
      this.tints.set([colour.r, colour.g, colour.b, p.opacity0 + (p.opacity1 - p.opacity0) * t], i * 4);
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
