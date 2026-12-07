import * as THREE from "three";
import { EFFECTS as E } from "../config";
import { ParticlePool, randomDirection } from "./particles";

/** A short-lived mesh. `update` returns false when it has finished and can be removed. */
interface MeshEffect {
  readonly object: THREE.Mesh;
  update(dt: number): boolean;
}

const v = new THREE.Vector3();
const w = new THREE.Vector3();

/** A soft glow texture, painted once, used by flashes and the explosion's core. */
function glowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D isn't available");
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.25, "rgba(255,255,255,0.6)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

/**
 * Every visual effect in a match. Particles live in two pools (light-giving and
 * light-blocking); the few shaped effects (shock rings, scorch marks, flashes) are meshes.
 */
export class Effects {
  readonly group = new THREE.Group();
  private readonly glow: ParticlePool;
  private readonly smoke: ParticlePool;
  private readonly meshes: MeshEffect[] = [];
  private readonly glowMap = glowTexture();

  constructor() {
    this.glow = new ParticlePool(E.glowParticles, true);
    this.smoke = new ParticlePool(E.smokeParticles, false);
    this.group.add(this.smoke.points, this.glow.points);
  }

  setViewport(heightPixels: number, fovDegrees: number): void {
    this.glow.setViewport(heightPixels, fovDegrees);
    this.smoke.setViewport(heightPixels, fovDegrees);
  }

  update(dt: number): void {
    this.glow.update(dt);
    this.smoke.update(dt);
    this.updateSprites(dt);
    for (let i = this.meshes.length - 1; i >= 0; i--) {
      const effect = this.meshes[i]!;
      if (effect.update(dt)) continue;
      this.group.remove(effect.object);
      effect.object.geometry.dispose();
      const material = effect.object.material;
      if (material instanceof THREE.Material) material.dispose();
      this.meshes.splice(i, 1);
    }
  }

  dispose(): void {
    this.glow.dispose();
    this.smoke.dispose();
    this.glowMap.dispose();
  }

  /**
   * The flash at a gun's muzzle: a bright star, a few small sparks thrown out to the sides and a
   * wisp of smoke. Nothing but the bullet's own tracer flies forward, so a shot reads as one bullet.
   */
  muzzleFlash(at: THREE.Vector3, direction: THREE.Vector3, fiery: boolean): void {
    this.flash(at, fiery ? E.flashSizeFire : E.flashSize, fiery ? 0xff7a2a : 0xffd27a, E.flashLife);
    for (let i = 0; i < (fiery ? E.muzzleSparksFire : E.muzzleSparks); i++) {
      // A random direction with its forward part removed: out to the side of the barrel.
      randomDirection(v);
      v.addScaledVector(direction, -v.dot(direction)).normalize().multiplyScalar(E.muzzleSparkSpeed * (0.5 + Math.random()));
      this.glow.spawn({
        position: at, velocity: v, life: 0.04 + Math.random() * 0.04, size: [0.07, 0.02],
        colour: [0xfff3c0, fiery ? 0xff4a10 : 0xffa040], opacity: [0.9, 0], drag: 8,
      });
    }
    this.smoke.spawn({
      position: at, velocity: w.copy(direction).multiplyScalar(1.2).setY(0.6), life: 0.7, size: [0.12, 0.6],
      colour: [0xd8d2c8, 0xb8b2a8], opacity: [0.22, 0], drag: 2,
    });
  }

  /** A bullet striking the world: sparks off hard surfaces and a puff of dust. */
  impact(at: THREE.Vector3): void {
    for (let i = 0; i < 9; i++) {
      randomDirection(v, 0.3).multiplyScalar(E.sparkSpeed * (0.3 + Math.random() * 0.7));
      this.glow.spawn({
        position: at, velocity: v, life: 0.2 + Math.random() * 0.25, size: [0.12, 0.02],
        colour: [0xfff1c4, 0xff8a30], opacity: [1, 0], gravity: 9.8, drag: 1.5,
      });
    }
    for (let i = 0; i < 3; i++) {
      randomDirection(v, 0.5).multiplyScalar(0.8);
      this.smoke.spawn({
        position: at, velocity: v, life: 0.9 + Math.random() * 0.5, size: [0.35, 1.3],
        colour: [0xa89878, 0x8a7d66], opacity: [0.5, 0], gravity: -0.3, drag: 2,
      });
    }
  }

  /** A bullet striking a fighter: a burst in their colour, gold for a headshot. */
  hit(at: THREE.Vector3, colour: number, headshot: boolean): void {
    this.flash(at, headshot ? 0.9 : 0.55, headshot ? 0xffd34a : 0xffffff, 0.08);
    for (let i = 0; i < (headshot ? 18 : 10); i++) {
      randomDirection(v).multiplyScalar(E.sparkSpeed * 0.6 * (0.4 + Math.random()));
      this.glow.spawn({
        position: at, velocity: v, life: 0.25 + Math.random() * 0.2, size: [0.15, 0.03],
        colour: [headshot ? 0xfff0a0 : 0xffffff, colour], opacity: [1, 0], gravity: 4, drag: 3,
      });
    }
  }

  /** Each frame along a fireball's path: flame licking off it and smoke trailing behind. */
  fireballTrail(at: THREE.Vector3, velocity: THREE.Vector3, dt: number): void {
    const count = Math.max(1, Math.round(E.fireballTrailRate * dt));
    for (let i = 0; i < count; i++) {
      // Spread along the step travelled, so fast fireballs leave an unbroken trail.
      v.copy(at).addScaledVector(velocity, -dt * Math.random());
      randomDirection(w).multiplyScalar(0.6);
      this.glow.spawn({
        position: v, velocity: w, life: 0.2 + Math.random() * 0.15, size: [1.1, 0.3],
        colour: [0xffb84a, 0xa82410], opacity: [0.75, 0], drag: 4,
      });
    }
    if (Math.random() < 0.5) {
      this.smoke.spawn({
        position: at, velocity: w.set(0, 0.8, 0), life: 0.9, size: [0.35, 1.2],
        colour: [0x2e2722, 0x6a625a], opacity: [0.4, 0], drag: 1,
      });
    }
  }

  /**
   * Ember Nova: a blinding core, a fireball blooming outward to the edge of the ring, flames
   * rising, embers raining, a shock ring racing along the ground, then smoke and a scorch mark.
   */
  explosion(at: THREE.Vector3, radius: number): void {
    const centre = w.set(at.x, at.y + 1, at.z).clone();
    this.flash(centre, radius * 1.1, 0xff9a40, 0.22);
    for (let i = 0; i < E.explosionFire; i++) {
      // Fast at first, braked hard by drag, so the fire stops near the edge of the ring.
      randomDirection(v, 0.15).multiplyScalar(radius * (2.2 + Math.random() * 2));
      v.y *= 0.45;
      this.glow.spawn({
        position: centre, velocity: v, life: 0.55 + Math.random() * 0.5, size: [1.5, 3.2],
        colour: [0xffb040, 0x8a1a06], opacity: [0.42, 0], drag: 4.2, gravity: -2,
      });
    }
    for (let i = 0; i < E.explosionFlames; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * radius * 0.8;
      v.set(at.x + Math.cos(a) * r, at.y + 0.2, at.z + Math.sin(a) * r);
      this.glow.spawn({
        position: v, velocity: w.set(0, 3 + Math.random() * 4, 0), life: 0.5 + Math.random() * 0.5,
        size: [1.2, 0.35], colour: [0xff9a30, 0x7a1405], opacity: [0.5, 0], drag: 1.5,
      });
    }
    for (let i = 0; i < E.explosionEmbers; i++) {
      randomDirection(v, 0.45).multiplyScalar(6 + Math.random() * 10);
      this.glow.spawn({
        position: centre, velocity: v, life: 1 + Math.random() * 1.2, size: [0.2, 0.06],
        colour: [0xffe08a, 0xff5010], opacity: [1, 0], gravity: 9.8, drag: 0.6,
      });
    }
    for (let i = 0; i < E.explosionSmoke; i++) {
      randomDirection(v, 0.3).multiplyScalar(radius * (0.5 + Math.random() * 0.6));
      this.smoke.spawn({
        position: centre, velocity: v, life: 2.2 + Math.random() * 1.5, size: [1.2, 5.5],
        colour: [0x1c1714, 0x5f5953], opacity: [0.7, 0], gravity: -1.2, drag: 1.4,
      });
    }
    this.shockRing(at, radius);
    this.scorch(at, radius);
  }

  /** Kael's Gale Step: streaks of wind along the dash. */
  dash(from: THREE.Vector3, colour: number): void {
    for (let i = 0; i < 30; i++) {
      v.set(from.x + (Math.random() - 0.5), from.y + 0.2 + Math.random() * 1.6, from.z + (Math.random() - 0.5));
      this.glow.spawn({
        position: v, velocity: randomDirection(w).multiplyScalar(1.5), life: 0.35 + Math.random() * 0.3,
        size: [0.35, 0.05], colour: [0xe8fff8, colour], opacity: [0.7, 0], drag: 3,
      });
    }
  }

  /** Mira's Tidemend: light rising and swirling around her while she heals. */
  healAura(at: THREE.Vector3, dt: number, colour: number): void {
    const count = Math.max(1, Math.round(E.healRate * dt));
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      v.set(at.x + Math.cos(a) * 0.7, at.y + Math.random() * 0.4, at.z + Math.sin(a) * 0.7);
      w.set(-Math.sin(a) * 1.2, 1.6 + Math.random(), Math.cos(a) * 1.2);
      this.glow.spawn({
        position: v, velocity: w, life: 0.9 + Math.random() * 0.4, size: [0.28, 0.06],
        colour: [0xd8f4ff, colour], opacity: [0.85, 0], drag: 0.5,
      });
    }
  }

  private flash(at: THREE.Vector3, size: number, colour: number, life: number): void {
    const material = new THREE.SpriteMaterial({
      map: this.glowMap, color: colour, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    });
    const sprite = new THREE.Sprite(material);
    sprite.position.copy(at);
    sprite.scale.setScalar(size);
    this.group.add(sprite);
    let age = 0;
    // Sprites aren't meshes, so this one tracks itself instead of joining `meshes`.
    const tick = (dt: number): boolean => {
      age += dt;
      material.opacity = Math.max(0, 1 - age / life);
      sprite.scale.setScalar(size * (1 + (age / life) * 0.4));
      return age < life;
    };
    this.sprites.push({ sprite, tick });
  }

  private readonly sprites: { sprite: THREE.Sprite; tick: (dt: number) => boolean }[] = [];

  /** Advances flashes; called from `update` through `updateSprites`. */
  updateSprites(dt: number): void {
    for (let i = this.sprites.length - 1; i >= 0; i--) {
      const s = this.sprites[i]!;
      if (s.tick(dt)) continue;
      this.group.remove(s.sprite);
      s.sprite.material.dispose();
      this.sprites.splice(i, 1);
    }
  }

  private shockRing(at: THREE.Vector3, radius: number): void {
    const material = new THREE.MeshBasicMaterial({
      color: 0xff8a3d, transparent: true, opacity: 0.9, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const mesh = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 64), material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(at.x, at.y + 0.15, at.z);
    let age = 0;
    this.add({
      object: mesh,
      update(dt) {
        age += dt;
        const t = Math.min(1, age / 0.4);
        mesh.scale.setScalar(0.5 + (1 - (1 - t) ** 3) * radius);
        material.opacity = 0.9 * (1 - t);
        return t < 1;
      },
    });
  }

  private scorch(at: THREE.Vector3, radius: number): void {
    const material = new THREE.MeshBasicMaterial({
      map: this.glowMap, color: 0x000000, transparent: true, opacity: 0.6, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2,
    });
    // The glow texture's alpha gives a soft-edged dark patch.
    material.alphaMap = this.glowMap;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(radius * 1.6, radius * 1.6), material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(at.x, at.y + 0.02, at.z);
    let age = 0;
    this.add({
      object: mesh,
      update(dt) {
        age += dt;
        material.opacity = 0.6 * Math.min(1, Math.max(0, (E.scorchLife - age) / 2));
        return age < E.scorchLife;
      },
    });
  }

  private add(effect: MeshEffect): void {
    this.group.add(effect.object);
    this.meshes.push(effect);
  }
}
