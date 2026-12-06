import * as THREE from "three";
import { CLOUDS, DROP } from "../config";
import type { MapDef } from "../maps";
import { between, createRng, type Rng } from "../sim/rng";

/**
 * The cloud layer: banks of soft puffs between CLOUDS.low and CLOUDS.high, some placed along
 * the dropship's route so it flies through them. Each puff is a camera-facing card drawn from
 * four painted cloud textures; the textures are lit from above (their undersides are in their
 * own shadow), and the colours of the lit tops and shaded bellies come from the island's sky.
 *
 * Cards are sorted far to near every frame so the soft edges layer properly, and a card fades
 * away as the camera comes close, so flying through a cloud is a soft white-out, not a pop.
 */

interface Puff {
  readonly position: THREE.Vector3;
  readonly size: number;
  readonly variant: number;
  readonly flip: number;
  readonly opacity: number;
  distance: number;
}

/** Smooth 2D value noise, for ragged cloud edges. */
function valueNoise(rng: Rng, cells: number): (x: number, y: number) => number {
  const grid = Array.from({ length: (cells + 1) * (cells + 1) }, () => rng());
  const at = (i: number, j: number): number => grid[(j % (cells + 1)) * (cells + 1) + (i % (cells + 1))] ?? 0;
  return (x, y) => {
    const fx = x * cells;
    const fy = y * cells;
    const i = Math.floor(fx);
    const j = Math.floor(fy);
    const tx = fx - i;
    const ty = fy - j;
    const sx = tx * tx * (3 - 2 * tx);
    const sy = ty * ty * (3 - 2 * ty);
    const top = at(i, j) + (at(i + 1, j) - at(i, j)) * sx;
    const bottom = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * sx;
    return top + (bottom - top) * sy;
  };
}

/**
 * Four cloud puffs in a 2×2 texture. Red holds the light (1 sunlit, 0 in shadow), alpha the
 * density. Each puff is a heap of round blobs with a flatter base, eaten at the edges by noise.
 */
function cloudAtlas(rng: Rng): THREE.DataTexture {
  const size = CLOUDS.textureSize;
  const data = new Uint8Array(size * 2 * size * 2 * 4);
  const noise = [valueNoise(rng, 6), valueNoise(rng, 14), valueNoise(rng, 30)];
  for (let variant = 0; variant < 4; variant++) {
    const count = 9 + Math.floor(rng() * 6);
    const blobs = Array.from({ length: count }, (_, i) => {
      const along = (i + 0.5) / count;
      // A heap: wide at the bottom, the biggest blobs in the middle, rising towards the top.
      const x = 0.18 + along * 0.64 + between(rng, -0.06, 0.06);
      const middle = 1 - Math.abs(along - 0.5) * 2;
      const r = 0.1 + middle * between(rng, 0.08, 0.17);
      const y = 0.62 - middle * between(rng, 0.05, 0.22) - r * 0.3;
      return { x, y, r };
    });
    const density = new Float32Array(size * size);
    for (let py = 0; py < size; py++) {
      for (let px = 0; px < size; px++) {
        const x = px / size;
        const y = py / size;
        let d = 0;
        for (const b of blobs) {
          const dx = (x - b.x) / b.r;
          const dy = (y - b.y) / b.r;
          d = Math.max(d, 1 - (dx * dx + dy * dy));
        }
        const n = (noise[0]!(x + variant, y) * 0.55 + noise[1]!(x, y + variant) * 0.3 + noise[2]!(x + variant * 0.5, y) * 0.15);
        // A flatter base: density fades out quickly below the cloud's floor.
        const floor = THREE.MathUtils.smoothstep(0.78 - y, -0.02, 0.08);
        // And everything fades before the card's edge, so no square ever shows.
        const edge = THREE.MathUtils.smoothstep(Math.min(x, 1 - x, y, 1 - y), 0, 0.12);
        density[py * size + px] = THREE.MathUtils.clamp((d * 1.6 + (n - 0.55) * 0.9) * floor * edge, 0, 1);
      }
    }
    // Light: march down each column from the top; the more cloud above, the darker.
    const ox = (variant % 2) * size;
    const oy = Math.floor(variant / 2) * size;
    for (let px = 0; px < size; px++) {
      let above = 0;
      for (let py = 0; py < size; py++) {
        const d = density[py * size + px] ?? 0;
        above += d / size;
        const light = Math.exp(-above * CLOUDS.shadow * 4) * 0.85 + 0.15;
        const i = ((oy + py) * size * 2 + ox + px) * 4;
        data[i] = Math.round(light * 255);
        data[i + 1] = data[i];
        data[i + 2] = data[i];
        data[i + 3] = Math.round(Math.min(1, d * 1.25) * 255);
      }
    }
  }
  const texture = new THREE.DataTexture(data, size * 2, size * 2, THREE.RGBAFormat);
  // Row 0 is the top of each puff; flip so the texture's v runs up like the card's.
  texture.flipY = false;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

const vertexShader = /* glsl */ `
  attribute vec3 offset;
  attribute vec4 look; // size, variant, flip, opacity
  uniform float fadeNear;
  varying vec2 vUv;
  varying float vAlpha;
  #include <fog_pars_vertex>
  void main() {
    vec4 mvPosition = viewMatrix * vec4(offset, 1.0);
    // A camera-facing card, a little wider than tall.
    mvPosition.xy += vec2(position.x * look.z, position.y * 0.62) * look.x;
    float distance = -mvPosition.z;
    vAlpha = look.w * smoothstep(fadeNear * 0.25, fadeNear, distance);
    float column = mod(look.y, 2.0);
    float row = floor(look.y / 2.0);
    // The texture's rows run top to bottom, the card's v bottom to top.
    vUv = (vec2(uv.x, 1.0 - uv.y) + vec2(column, row)) * 0.5;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const fragmentShader = /* glsl */ `
  uniform sampler2D atlas;
  uniform vec3 lit;
  uniform vec3 shade;
  varying vec2 vUv;
  varying float vAlpha;
  #include <fog_pars_fragment>
  void main() {
    vec4 cloud = texture2D(atlas, vUv);
    float alpha = cloud.a * vAlpha;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(mix(shade, lit, cloud.r), alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

export class Clouds {
  readonly mesh: THREE.Mesh;
  private readonly puffs: Puff[] = [];
  private readonly offsets: THREE.InstancedBufferAttribute;
  private readonly looks: THREE.InstancedBufferAttribute;
  private readonly atlas: THREE.DataTexture;

  /**
   * `count` comes from the quality preset; `route` is the dropship's line across the island
   * (a point on it and its direction), or null without a flight.
   */
  constructor(map: MapDef, count: number, route: { start: THREE.Vector3; direction: THREE.Vector3 } | null, seed: number) {
    const rng = createRng(seed);
    this.atlas = cloudAtlas(createRng(0xc10d));
    const spread = map.island.radius * CLOUDS.spread;
    const total = Math.round(count * map.clouds.cover);
    while (this.puffs.length < total) {
      const centre = new THREE.Vector3();
      if (route && rng() < CLOUDS.onRoute) {
        // On the route: somewhere along the ship's line, a little to one side, at its height.
        const along = between(rng, 0, spread * 2.2);
        centre.copy(route.start).addScaledVector(route.direction, along);
        centre.x += between(rng, -70, 70);
        centre.z += between(rng, -70, 70);
        centre.y = DROP.altitude + between(rng, -35, 25);
      } else {
        centre.set(between(rng, -spread, spread), between(rng, CLOUDS.low, CLOUDS.high), between(rng, -spread, spread));
      }
      const puffs = Math.round(between(rng, CLOUDS.puffs[0], CLOUDS.puffs[1]));
      const bank = between(rng, 0.7, 1.25);
      for (let i = 0; i < puffs && this.puffs.length < total; i++) {
        const size = between(rng, CLOUDS.size[0], CLOUDS.size[1]) * bank;
        this.puffs.push({
          position: new THREE.Vector3(
            centre.x + between(rng, -1, 1) * size * 0.9,
            centre.y + between(rng, -0.12, 0.2) * size,
            centre.z + between(rng, -1, 1) * size * 0.9,
          ),
          size,
          variant: Math.floor(rng() * 4),
          flip: rng() < 0.5 ? 1 : -1,
          opacity: between(rng, 0.75, 1),
          distance: 0,
        });
      }
    }

    const geometry = new THREE.InstancedBufferGeometry();
    const card = new THREE.PlaneGeometry(1, 1);
    geometry.index = card.index;
    geometry.setAttribute("position", card.getAttribute("position"));
    geometry.setAttribute("uv", card.getAttribute("uv"));
    this.offsets = new THREE.InstancedBufferAttribute(new Float32Array(this.puffs.length * 3), 3);
    this.looks = new THREE.InstancedBufferAttribute(new Float32Array(this.puffs.length * 4), 4);
    this.offsets.setUsage(THREE.DynamicDrawUsage);
    this.looks.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute("offset", this.offsets);
    geometry.setAttribute("look", this.looks);
    geometry.instanceCount = this.puffs.length;
    const material = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
        atlas: { value: null },
        lit: { value: new THREE.Color(map.clouds.lit) },
        shade: { value: new THREE.Color(map.clouds.shade) },
        fadeNear: { value: CLOUDS.fadeNear },
      }]),
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      fog: true,
    });
    // Textures can't go through UniformsUtils.merge (it clones them), so set it afterwards.
    const atlasUniform = material.uniforms.atlas;
    if (atlasUniform) atlasUniform.value = this.atlas;
    this.mesh = new THREE.Mesh(geometry, material);
    // The cards move in the shader, so three.js can't know their bounds: never cull them.
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  /** Re-sorts the cards far to near from the camera. */
  update(camera: THREE.Vector3): void {
    for (const puff of this.puffs) puff.distance = puff.position.distanceToSquared(camera);
    this.puffs.sort((a, b) => b.distance - a.distance);
    const offsets = this.offsets.array;
    const looks = this.looks.array;
    this.puffs.forEach((puff, i) => {
      offsets[i * 3] = puff.position.x;
      offsets[i * 3 + 1] = puff.position.y;
      offsets[i * 3 + 2] = puff.position.z;
      looks[i * 4] = puff.size;
      looks[i * 4 + 1] = puff.variant;
      looks[i * 4 + 2] = puff.flip;
      looks[i * 4 + 3] = puff.opacity;
    });
    this.offsets.needsUpdate = true;
    this.looks.needsUpdate = true;
  }

  dispose(): void {
    this.atlas.dispose();
  }
}
