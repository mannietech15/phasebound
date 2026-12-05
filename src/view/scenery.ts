import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { ISLAND, SCENERY as S } from "../config";
import type { TreeKind } from "../maps";
import type { BoxSpec } from "../sim/boxes";
import type { IslandLayout, RoadSegment } from "../sim/island";
import { between, createRng, type Rng } from "../sim/rng";
import type { Terrain } from "./terrain";

/**
 * Everything that grows on an island. Repeated things (trees, rocks, grass) are instanced:
 * one draw call draws thousands of copies, which keeps a whole island inside the draw-call
 * budget (docs/02-art-direction.md).
 */

/** Paints a whole geometry one colour (as vertex colours), so parts can be merged into one mesh. */
function painted(geometry: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  const colour = new THREE.Color(hex);
  const count = g.getAttribute("position").count;
  const colours = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colours.set([colour.r, colour.g, colour.b], i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(colours, 3));
  g.deleteAttribute("uv");
  return g;
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts);
  if (!merged) throw new Error("Scenery parts don't match");
  merged.computeVertexNormals();
  return merged;
}

/**
 * Tree shapes, 1 m tall before scaling. White parts take the instance colour (leaves);
 * coloured parts (trunks) keep their own.
 */
const TREES: Record<TreeKind, { geometry: () => THREE.BufferGeometry; height: [number, number] }> = {
  pine: {
    height: [7, 15],
    geometry: () => merge([
      painted(new THREE.CylinderGeometry(0.035, 0.05, 0.35, 6).translate(0, 0.175, 0), 0x5a4030),
      ...[[0.3, 0.42, 0.3], [0.24, 0.36, 0.52], [0.16, 0.3, 0.74]].map(([r, h, y]) =>
        painted(new THREE.ConeGeometry(r, h, 7).translate(0, y!, 0), 0xffffff)),
    ]),
  },
  broadleaf: {
    height: [6, 11],
    geometry: () => merge([
      painted(new THREE.CylinderGeometry(0.04, 0.06, 0.5, 6).translate(0, 0.25, 0), 0x5e4632),
      ...[[0, 0.62, 0, 0.26], [0.15, 0.55, 0.05, 0.2], [-0.13, 0.57, -0.06, 0.21], [0.02, 0.78, -0.04, 0.2]].map(
        ([x, y, z, r]) => painted(new THREE.IcosahedronGeometry(r, 0).translate(x!, y!, z!), 0xffffff)),
    ]),
  },
  palm: {
    height: [7, 12],
    geometry: () => {
      // A gently curved trunk of stacked segments, and drooping fronds at the top.
      const parts: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 6; i++) {
        const lean = i * i * 0.006;
        parts.push(painted(new THREE.CylinderGeometry(0.03, 0.036, 0.15, 6).translate(lean, i * 0.14 + 0.075, 0), 0x8a6a48));
      }
      for (let f = 0; f < 7; f++) {
        const frond = new THREE.ConeGeometry(0.05, 0.5, 4).rotateZ(Math.PI / 2 + 0.5).translate(0.22, 0.83, 0);
        frond.rotateY((f / 7) * Math.PI * 2);
        frond.translate(0.18, 0, 0);
        parts.push(painted(frond, 0xffffff));
      }
      return merge(parts);
    },
  },
  dead: {
    height: [4, 9],
    geometry: () => merge([
      painted(new THREE.CylinderGeometry(0.02, 0.05, 0.8, 5).translate(0, 0.4, 0), 0xffffff),
      painted(new THREE.CylinderGeometry(0.012, 0.022, 0.35, 4).rotateZ(0.9).translate(0.12, 0.62, 0), 0xffffff),
      painted(new THREE.CylinderGeometry(0.01, 0.02, 0.3, 4).rotateZ(-0.8).rotateY(1.8).translate(-0.06, 0.7, 0.08), 0xffffff),
      painted(new THREE.CylinderGeometry(0.01, 0.016, 0.25, 4).rotateZ(0.6).rotateY(3.6).translate(-0.05, 0.5, -0.08), 0xffffff),
    ]),
  },
  cactus: {
    height: [2.2, 4.5],
    geometry: () => merge([
      painted(new THREE.CylinderGeometry(0.1, 0.11, 1, 8).translate(0, 0.5, 0), 0xffffff),
      painted(new THREE.CylinderGeometry(0.07, 0.07, 0.3, 8).rotateZ(Math.PI / 2).translate(0.2, 0.45, 0), 0xffffff),
      painted(new THREE.CylinderGeometry(0.065, 0.07, 0.35, 8).translate(0.33, 0.62, 0), 0xffffff),
      painted(new THREE.CylinderGeometry(0.06, 0.065, 0.25, 8).rotateZ(Math.PI / 2).translate(-0.18, 0.6, 0), 0xffffff),
      painted(new THREE.CylinderGeometry(0.055, 0.06, 0.28, 8).translate(-0.29, 0.75, 0), 0xffffff),
    ]),
  },
};

function rockGeometry(rng: Rng): THREE.BufferGeometry {
  const geometry = new THREE.IcosahedronGeometry(1, 1);
  const position = geometry.getAttribute("position");
  const bumps = new Map<string, number>();
  for (let i = 0; i < position.count; i++) {
    const key = `${position.getX(i).toFixed(3)},${position.getY(i).toFixed(3)},${position.getZ(i).toFixed(3)}`;
    const bump = bumps.get(key) ?? between(rng, 0.75, 1.2);
    bumps.set(key, bump);
    position.setXYZ(i, position.getX(i) * bump, position.getY(i) * bump * 0.7, position.getZ(i) * bump);
  }
  geometry.computeVertexNormals();
  return geometry;
}

/** A tuft of grass: five blades fanning out from one root, darker at the root. */
function grassGeometry(): THREE.BufferGeometry {
  const blades: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 5; i++) {
    const blade = new THREE.PlaneGeometry(0.16, 1, 1, 2);
    blade.translate(0, 0.5, 0);
    const p = blade.getAttribute("position");
    for (let v = 0; v < p.count; v++) p.setX(v, p.getX(v) * (1 - p.getY(v) * 0.85));
    blade.scale(1, 0.75 + ((i * 37) % 10) / 20, 1);
    blade.rotateX(0.25 + (i % 2) * 0.15);
    blade.rotateY((i * Math.PI * 2) / 5);
    blades.push(blade);
  }
  const merged = mergeGeometries(blades);
  if (!merged) throw new Error("Grass blades don't match");
  const p = merged.getAttribute("position");
  const colours = new Float32Array(p.count * 3);
  for (let v = 0; v < p.count; v++) {
    // Darker at the root, lighter at the tip; the island's grass colour multiplies over this.
    const t = 0.35 + p.getY(v) * 0.65;
    colours.set([t, t, t], v * 3);
  }
  merged.setAttribute("color", new THREE.BufferAttribute(colours, 3));
  return merged;
}

const matrix = new THREE.Matrix4();
const quaternion = new THREE.Quaternion();
const scale = new THREE.Vector3();
const place = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

function nearRoad(roads: readonly RoadSegment[], x: number, z: number, margin: number): boolean {
  return roads.some((r) => {
    const dx = r.x1 - r.x0;
    const dz = r.z1 - r.z0;
    const t = Math.max(0, Math.min(1, ((x - r.x0) * dx + (z - r.z0) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(x - (r.x0 + dx * t), z - (r.z0 + dz * t)) < r.width / 2 + margin;
  });
}

export class Scenery {
  readonly group = new THREE.Group();
  private readonly wind = { value: 0 };
  private grass: THREE.InstancedMesh | null = null;
  private readonly grassCentre = new THREE.Vector2(Infinity, Infinity);
  /** Boxes near which nothing grows, bucketed by 16 m cell. */
  private readonly boxCells = new Map<string, BoxSpec[]>();

  constructor(private readonly terrain: Terrain, private readonly island: IslandLayout, private readonly rng: Rng) {
    for (const box of island.boxes) {
      if (box.kind === "edge") continue;
      const key = `${Math.floor(box.x / 16)},${Math.floor(box.z / 16)}`;
      const list = this.boxCells.get(key);
      if (list) list.push(box);
      else this.boxCells.set(key, [box]);
    }
  }

  animate(frameTime: number, camera: THREE.Vector3): void {
    this.wind.value += frameTime;
    // Grass grows only around the camera: re-plant it once you've moved far enough.
    if (this.grass && Math.hypot(camera.x - this.grassCentre.x, camera.z - this.grassCentre.y) > S.grassReplant) {
      this.plantGrass(camera.x, camera.z);
    }
  }

  /** A random spot for something to grow, or null if this try landed somewhere unsuitable. */
  private growSpot(maxSlope: number, townMargin: number): THREE.Vector3 | null {
    const reach = this.island.zoneRadius;
    const angle = this.rng() * Math.PI * 2;
    const r = Math.sqrt(this.rng()) * reach;
    const x = Math.cos(angle) * r;
    const z = Math.sin(angle) * r;
    const y = this.terrain.height(x, z);
    if (y < ISLAND.waterLevel + 0.8 || this.terrain.slope(x, z) > maxSlope) return null;
    if (this.terrain.inTown(x, z, townMargin) || nearRoad(this.island.roads, x, z, 2)) return null;
    if (this.blocked(x, z, 1.5)) return null;
    return place.set(x, y, z);
  }

  addTrees(count: number): void {
    const { trees } = this.island.def;
    const total = Math.round(count * trees.density);
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true });
    trees.kinds.forEach((kind, k) => {
      const shape = TREES[kind];
      const wanted = Math.max(1, Math.round(total / trees.kinds.length));
      const mesh = new THREE.InstancedMesh(shape.geometry(), material, wanted);
      const colour = new THREE.Color();
      let placed = 0;
      for (let tries = 0; placed < wanted && tries < wanted * 20; tries++) {
        const spot = this.growSpot(S.treeMaxSlope, 6);
        if (!spot || spot.y > S.treeLine) continue;
        const h = between(this.rng, shape.height[0], shape.height[1]);
        quaternion.setFromAxisAngle(UP, this.rng() * Math.PI * 2);
        scale.set(h * between(this.rng, 0.85, 1.15), h, h * between(this.rng, 0.85, 1.15));
        mesh.setMatrixAt(placed, matrix.compose(spot.setY(spot.y - 0.2), quaternion, scale));
        const leaf = kind === "dead" ? 0x4a3a30 : trees.leaf[(placed + k) % trees.leaf.length]!;
        mesh.setColorAt(placed, colour.setHex(leaf).multiplyScalar(kind === "dead" ? 1 : S.leafBrightness));
        placed++;
      }
      mesh.count = placed;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    });
  }

  addRocks(count: number): void {
    const material = new THREE.MeshStandardMaterial({
      color: new THREE.Color(this.island.def.ground.rock).lerp(new THREE.Color(0x8a857b), 0.5), roughness: 1, flatShading: true,
    });
    const mesh = new THREE.InstancedMesh(rockGeometry(this.rng), material, count);
    let placed = 0;
    for (let tries = 0; placed < count && tries < count * 20; tries++) {
      const spot = this.growSpot(1, 3);
      if (!spot) continue;
      const size = between(this.rng, 0.4, 2.2);
      quaternion.setFromEuler(new THREE.Euler(this.rng() * 0.4, this.rng() * Math.PI * 2, this.rng() * 0.4));
      scale.set(size * between(this.rng, 0.8, 1.6), size, size * between(this.rng, 0.8, 1.4));
      mesh.setMatrixAt(placed++, matrix.compose(spot.setY(spot.y + size * 0.1), quaternion, scale));
    }
    mesh.count = placed;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  /** Grass tufts swaying in the wind, planted around the camera (see `animate`). */
  addGrass(count: number): void {
    const colour = this.island.def.grassColour;
    if (count === 0 || colour === null) return;
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, color: colour, roughness: 1, side: THREE.DoubleSide });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.windTime = this.wind;
      shader.vertexShader = shader.vertexShader
        .replace("void main() {", "uniform float windTime;\nvoid main() {")
        .replace("#include <begin_vertex>", `#include <begin_vertex>
// Sway grows with height up the blade; the phase follows the tuft's position, so waves of
// wind roll across the field instead of every blade moving together.
vec4 rootWorld = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
float phase = windTime * ${S.windSpeed.toFixed(2)} + rootWorld.x * 0.15 + rootWorld.z * 0.11;
float sway = (sin(phase) * 0.7 + sin(phase * 2.3) * 0.3) * ${S.windSway.toFixed(3)} / max(${S.grassHeight.toFixed(2)}, 0.01);
transformed.x += sway * position.y * position.y;
transformed.z += sway * 0.5 * position.y * position.y;`);
    };
    this.grass = new THREE.InstancedMesh(grassGeometry(), material, count);
    this.grass.receiveShadow = true;
    // Thousands of tiny blades add nothing to shadows but cost a lot to draw into them.
    this.grass.castShadow = false;
    this.grass.frustumCulled = false;
    this.grass.count = 0;
    this.group.add(this.grass);
  }

  private plantGrass(cx: number, cz: number): void {
    const grass = this.grass;
    if (!grass) return;
    this.grassCentre.set(cx, cz);
    // Seeded by the patch, so coming back to a spot shows the same tufts.
    const rng = createRng((Math.round(cx / 8) * 73856093) ^ (Math.round(cz / 8) * 19349663));
    let placed = 0;
    const capacity = grass.instanceMatrix.count;
    for (let tries = 0; placed < capacity && tries < capacity * 3; tries++) {
      const angle = rng() * Math.PI * 2;
      const r = Math.sqrt(rng()) * S.grassRadius;
      const x = cx + Math.cos(angle) * r;
      const z = cz + Math.sin(angle) * r;
      const y = this.terrain.height(x, z);
      if (y < ISLAND.waterLevel + 0.6 || this.terrain.slope(x, z) > S.grassMaxSlope) continue;
      if (this.terrain.inTown(x, z, -2) || nearRoad(this.island.roads, x, z, 0.5)) continue;
      if (this.blocked(x, z, S.grassCoverGap)) continue;
      const h = S.grassHeight * between(rng, 0.5, 1.4);
      quaternion.setFromEuler(new THREE.Euler(between(rng, -0.25, 0.25), rng() * Math.PI, between(rng, -0.25, 0.25)));
      scale.set(h * 1.6, h, h * 1.6);
      grass.setMatrixAt(placed++, matrix.compose(place.set(x, y - 0.02, z), quaternion, scale));
    }
    grass.count = placed;
    grass.instanceMatrix.needsUpdate = true;
  }

  /** True if (x, z) is inside or right next to a box (a wall, a crate, a building). */
  private blocked(x: number, z: number, gap: number): boolean {
    const cx = Math.floor(x / 16);
    const cz = Math.floor(z / 16);
    for (let i = cx - 2; i <= cx + 2; i++) {
      for (let j = cz - 2; j <= cz + 2; j++) {
        for (const b of this.boxCells.get(`${i},${j}`) ?? []) {
          const c = Math.cos(-b.angle);
          const s = Math.sin(-b.angle);
          const lx = (x - b.x) * c - (z - b.z) * s;
          const lz = (x - b.x) * s + (z - b.z) * c;
          if (Math.abs(lx) < b.halfWidth + gap && Math.abs(lz) < b.halfDepth + gap) return true;
        }
      }
    }
    return false;
  }
}
