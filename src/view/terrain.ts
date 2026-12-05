import * as THREE from "three";
import { ISLAND } from "../config";
import type { MapDef } from "../maps";
import { groundHeight, type IslandLayout } from "../sim/island";
import { smoothstep, ValueNoise } from "../sim/noise";
import { createRng } from "../sim/rng";

/**
 * The island's ground as a mesh, from the very heights the rules walk on, painted by height
 * and slope: sand on the beach, meadow, dry grass, rock on steep slopes, snow up high.
 */
export class Terrain {
  private readonly noise: ValueNoise;

  constructor(private readonly island: IslandLayout) {
    this.noise = new ValueNoise(island.def.layoutSeed + 17);
  }

  height(x: number, z: number): number {
    return groundHeight(this.island.ground, x, z);
  }

  /** Steepness at a point: 0 flat, 1 vertical. */
  slope(x: number, z: number): number {
    const e = 1.5;
    const nx = this.height(x - e, z) - this.height(x + e, z);
    const nz = this.height(x, z - e) - this.height(x, z + e);
    return 1 - (2 * e) / Math.hypot(nx, 2 * e, nz);
  }

  /** True inside a town's flat ground (plus a margin). */
  inTown(x: number, z: number, margin = 0): boolean {
    return this.island.towns.some((t) => Math.hypot(x - t.def.x, z - t.def.z) < t.def.radius + margin);
  }

  /** `stride` 1 uses every ground sample; 2 every other one (Low and Medium presets). */
  mesh(stride: number, detail: THREE.Texture): THREE.Mesh {
    const { ground } = this.island;
    const cells = Math.floor(ground.cells / stride);
    const size = ground.size;
    const geometry = new THREE.PlaneGeometry(size, size, cells, cells);
    geometry.rotateX(-Math.PI / 2);
    const position = geometry.getAttribute("position");
    const colours = new Float32Array(position.count * 3);
    const colour = new THREE.Color();
    const tint = createRng(0x5eed);
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i);
      const z = position.getZ(i);
      const y = this.height(x, z);
      position.setY(i, y);
      this.groundColour(x, y, z, colour);
      colour.offsetHSL(0, 0, (tint() - 0.5) * 0.03);
      colours.set([colour.r, colour.g, colour.b], i * 3);
    }
    geometry.setAttribute("color", new THREE.BufferAttribute(colours, 3));
    geometry.computeVertexNormals();
    detail.repeat.set(size / 10, size / 10);
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, map: detail, roughness: 0.95 });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    return mesh;
  }

  private groundColour(x: number, y: number, z: number, out: THREE.Color): void {
    const g = this.island.def.ground;
    const slope = this.slope(x, z);
    const patch = this.noise.fbm(x / 45 + 3, z / 45 - 5, 3);
    out.setHex(g.grass).lerp(new THREE.Color(g.dryGrass), smoothstep(0.35, 0.7, patch));
    // Sand along the water's edge (and the lagoon's).
    out.lerp(new THREE.Color(g.sand), smoothstep(ISLAND.waterLevel + 2.6, ISLAND.waterLevel + 0.9, y));
    out.lerp(new THREE.Color(g.seabed), smoothstep(ISLAND.waterLevel - 0.6, ISLAND.waterLevel - 2.5, y));
    const rock = smoothstep(0.32, 0.52, slope) + smoothstep(55, 90, y) * 0.7;
    out.lerp(new THREE.Color(g.rock), Math.min(1, rock));
    const snow = smoothstep(g.snowLine - 6, g.snowLine + 6, y) * (1 - smoothstep(0.5, 0.7, slope));
    out.lerp(new THREE.Color(g.snow), snow);
    const lagoon = this.island.def.island.lagoon;
    if (lagoon?.ice && Math.hypot(x, z) < lagoon.radius * 1.2 && y < ISLAND.waterLevel + 0.2) out.setHex(0xbcd8e6);
  }
}

/** Shades of the map's colours, for the lobby's island thumbnails. */
export function thumbnailColour(def: MapDef, height: number, out: THREE.Color): THREE.Color {
  if (height < ISLAND.waterLevel - 0.3) return out.setHex(def.water.colour).multiplyScalar(0.8);
  if (height < ISLAND.waterLevel + 1.4) return out.setHex(def.ground.sand);
  return out.setHex(def.ground.grass).lerp(new THREE.Color(def.ground.rock), smoothstep(20, 80, height));
}
