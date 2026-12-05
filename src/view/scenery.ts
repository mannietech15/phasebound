import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { LANDSCAPE as L } from "../config";
import type { BoxSpec } from "../sim/arena";
import { between, type Rng } from "../sim/rng";
import type { Terrain } from "./terrain";
import { plasterTexture } from "./textures";

/**
 * Everything that grows or stands on the land. Repeated things (trees, rocks, grass, logs)
 * are instanced: one draw call draws thousands of copies, which is what keeps a full
 * landscape inside the draw-call budget (docs/02-art-direction.md).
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

/** A conifer: trunk and three stacked cones, 1 m tall before scaling. */
function pineGeometry(): THREE.BufferGeometry {
  const trunk = painted(new THREE.CylinderGeometry(0.035, 0.05, 0.35, 6).translate(0, 0.175, 0), 0x5a4030);
  const tiers = [[0.3, 0.42, 0.3], [0.24, 0.36, 0.52], [0.16, 0.3, 0.74]].map(([radius, height, y]) =>
    painted(new THREE.ConeGeometry(radius, height, 8).translate(0, y!, 0), 0xffffff));
  return merge([trunk, ...tiers]);
}

/** A broadleaf tree: trunk and a cluster of leafy blobs. */
function broadleafGeometry(): THREE.BufferGeometry {
  const trunk = painted(new THREE.CylinderGeometry(0.04, 0.06, 0.5, 6).translate(0, 0.25, 0), 0x5e4632);
  const blobs = [[0, 0.62, 0, 0.26], [0.15, 0.55, 0.05, 0.2], [-0.13, 0.57, -0.06, 0.21], [0.02, 0.78, -0.04, 0.2]].map(
    ([x, y, z, r]) => painted(new THREE.IcosahedronGeometry(r, 1).translate(x!, y!, z!), 0xffffff));
  return merge([trunk, ...blobs]);
}

function rockGeometry(rng: Rng): THREE.BufferGeometry {
  const geometry = new THREE.IcosahedronGeometry(1, 1);
  const position = geometry.getAttribute("position");
  // Push corners in and out so no two rocks look the same shape... per variant.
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
    // Taper to a point.
    const p = blade.getAttribute("position");
    for (let v = 0; v < p.count; v++) p.setX(v, p.getX(v) * (1 - p.getY(v) * 0.85));
    // Fan outwards, each blade leaning a different way and a little shorter or taller.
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
    const t = p.getY(v);
    // Linear colour values: dark olive at the root to sunlit yellow-green at the tip.
    colours.set([0.05 + t * 0.12, 0.09 + t * 0.15, 0.02 + t * 0.03], v * 3);
  }
  merged.setAttribute("color", new THREE.BufferAttribute(colours, 3));
  return merged;
}

const matrix = new THREE.Matrix4();
const quaternion = new THREE.Quaternion();
const scale = new THREE.Vector3();
const place = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class Scenery {
  readonly group = new THREE.Group();
  /** Shared clock for the wind on grass, read by the grass shader. */
  private readonly wind = { value: 0 };

  constructor(private readonly terrain: Terrain, private readonly halfSize: number, private readonly rng: Rng) {}

  /** Advances the wind. */
  animate(frameTime: number): void {
    this.wind.value += frameTime;
  }

  /** A random spot on dry land outside the fence, or null if this try landed somewhere unsuitable. */
  private landSpot(maxHeight: number, maxSlope: number): THREE.Vector3 | null {
    const angle = this.rng() * Math.PI * 2;
    // Square root spreads points evenly over the area instead of bunching them in the middle.
    const inner = this.halfSize + 4;
    const r = Math.sqrt(between(this.rng, inner * inner, L.sceneryRadius * L.sceneryRadius));
    const x = Math.cos(angle) * r;
    const z = Math.sin(angle) * r;
    if (Math.max(Math.abs(x), Math.abs(z)) < this.halfSize + 3) return null;
    const y = this.terrain.height(x, z);
    if (y < L.waterLevel + 0.8 || y > maxHeight || this.terrain.slope(x, z) > maxSlope) return null;
    return place.set(x, y, z);
  }

  addTrees(count: number): void {
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true });
    const kinds = [
      { geometry: pineGeometry(), share: 0.6, height: [7, 15], greens: [0x3d5a35, 0x4a6b3c, 0x35502f] },
      { geometry: broadleafGeometry(), share: 0.4, height: [6, 11], greens: [0x5b7a3a, 0x6b8a42, 0x4e6e36, 0x7a8a3e] },
    ];
    for (const kind of kinds) {
      const total = Math.round(count * kind.share);
      const mesh = new THREE.InstancedMesh(kind.geometry, material, total);
      const colour = new THREE.Color();
      let placed = 0;
      for (let tries = 0; placed < total && tries < total * 20; tries++) {
        const spot = this.landSpot(L.treeLine, L.treeMaxSlope);
        if (!spot) continue;
        const h = between(this.rng, kind.height[0]!, kind.height[1]!);
        quaternion.setFromAxisAngle(UP, this.rng() * Math.PI * 2);
        scale.set(h * between(this.rng, 0.85, 1.15), h, h * between(this.rng, 0.85, 1.15));
        mesh.setMatrixAt(placed, matrix.compose(spot.setY(spot.y - 0.2), quaternion, scale));
        // Vertex colours are white on leaves and brown on trunks; the instance colour tints
        // the leaves green and barely changes the trunk's dark brown.
        mesh.setColorAt(placed, colour.setHex(kind.greens[placed % kind.greens.length]!).multiplyScalar(2.4));
        placed++;
      }
      mesh.count = placed;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
  }

  addRocks(count: number): void {
    const material = new THREE.MeshStandardMaterial({ color: 0x8a857b, roughness: 1, flatShading: true });
    const geometry = rockGeometry(this.rng);
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    let placed = 0;
    for (let tries = 0; placed < count && tries < count * 20; tries++) {
      const spot = this.landSpot(Infinity, 1);
      if (!spot) continue;
      const size = between(this.rng, 0.5, 3.5);
      quaternion.setFromEuler(new THREE.Euler(this.rng() * 0.4, this.rng() * Math.PI * 2, this.rng() * 0.4));
      scale.set(size * between(this.rng, 0.8, 1.6), size, size * between(this.rng, 0.8, 1.4));
      mesh.setMatrixAt(placed++, matrix.compose(spot.setY(spot.y + size * 0.15), quaternion, scale));
    }
    mesh.count = placed;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  /** Grass tufts on the arena floor, swaying in the wind. Never inside or right next to cover. */
  addGrass(count: number, boxes: readonly BoxSpec[]): void {
    if (count === 0) return;
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.windTime = this.wind;
      shader.vertexShader = shader.vertexShader
        .replace("void main() {", "uniform float windTime;\nvoid main() {")
        .replace("#include <begin_vertex>", `#include <begin_vertex>
// Sway grows with height up the blade; the phase follows the tuft's position, so waves of
// wind roll across the field instead of every blade moving together.
vec4 rootWorld = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
float phase = windTime * ${L.windSpeed.toFixed(2)} + rootWorld.x * 0.15 + rootWorld.z * 0.11;
float sway = (sin(phase) * 0.7 + sin(phase * 2.3) * 0.3) * ${L.windSway.toFixed(3)} / max(${L.grassHeight.toFixed(2)}, 0.01);
transformed.x += sway * position.y * position.y;
transformed.z += sway * 0.5 * position.y * position.y;`);
    };
    const mesh = new THREE.InstancedMesh(grassGeometry(), material, count);
    const blocked = (x: number, z: number): boolean => boxes.some((b) => {
      if (b.kind === "fence") return false;
      const c = Math.cos(-b.angle);
      const s = Math.sin(-b.angle);
      const lx = (x - b.x) * c - (z - b.z) * s;
      const lz = (x - b.x) * s + (z - b.z) * c;
      return Math.abs(lx) < b.halfWidth + L.grassCoverGap && Math.abs(lz) < b.halfDepth + L.grassCoverGap;
    });
    let placed = 0;
    const limit = this.halfSize - 0.5;
    for (let tries = 0; placed < count && tries < count * 3; tries++) {
      // Clumps: most tufts land near another one, as real grass grows in patches.
      const x = between(this.rng, -limit, limit);
      const z = between(this.rng, -limit, limit);
      if (blocked(x, z)) continue;
      const h = L.grassHeight * between(this.rng, 0.5, 1.4);
      // A slight random lean, so the field doesn't look combed.
      quaternion.setFromEuler(new THREE.Euler(between(this.rng, -0.25, 0.25), this.rng() * Math.PI, between(this.rng, -0.25, 0.25)));
      scale.set(h * 1.6, h, h * 1.6);
      mesh.setMatrixAt(placed++, matrix.compose(place.set(x, 0, z), quaternion, scale));
    }
    mesh.count = placed;
    mesh.receiveShadow = true;
    // Thousands of tiny blades add nothing to shadows but cost a lot to draw into them.
    mesh.castShadow = false;
    this.group.add(mesh);
  }

  /** The boundary drawn as a palisade of sharpened logs along each fence box. */
  addPalisade(fences: readonly BoxSpec[]): void {
    const log = new THREE.CylinderGeometry(L.palisadeRadius, L.palisadeRadius * 1.1, 1, 7).translate(0, 0.5, 0);
    const tip = new THREE.ConeGeometry(L.palisadeRadius, L.palisadeRadius * 2.2, 7).translate(0, 1 + L.palisadeRadius * 1.1, 0);
    const geometry = merge([painted(log, 0xffffff), painted(tip, 0xffffff)]);
    const material = new THREE.MeshStandardMaterial({ color: 0x6e5238, roughness: 0.95 });
    const positions: { x: number; z: number; height: number }[] = [];
    for (const fence of fences) {
      const long = Math.max(fence.halfWidth, fence.halfDepth);
      const alongX = fence.halfWidth >= fence.halfDepth;
      const c = Math.cos(fence.angle);
      const s = Math.sin(fence.angle);
      for (let d = -long; d <= long; d += L.palisadeSpacing) {
        const lx = alongX ? d : 0;
        const lz = alongX ? 0 : d;
        positions.push({ x: fence.x + lx * c + lz * s, z: fence.z - lx * s + lz * c, height: fence.height * between(this.rng, 0.92, 1.05) });
      }
    }
    const mesh = new THREE.InstancedMesh(geometry, material, positions.length);
    const colour = new THREE.Color();
    positions.forEach((p, i) => {
      quaternion.setFromEuler(new THREE.Euler(between(this.rng, -0.03, 0.03), this.rng() * Math.PI, between(this.rng, -0.03, 0.03)));
      mesh.setMatrixAt(i, matrix.compose(place.set(p.x, 0, p.z), quaternion, scale.set(1, p.height, 1)));
      mesh.setColorAt(i, colour.setScalar(between(this.rng, 0.8, 1.15)));
    });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  /** Watchtowers at the arena's corners and farmhouses dotted over the hills. */
  addBuildings(): void {
    const wood = new THREE.MeshStandardMaterial({ color: 0x6b4e34, roughness: 0.9 });
    const roofMaterial = new THREE.MeshStandardMaterial({ color: 0x8e4a32, roughness: 0.8, flatShading: true });
    const plaster = plasterTexture(this.rng);
    const walls = new THREE.MeshStandardMaterial({ map: plaster, roughness: 0.95 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x2d2621, roughness: 0.6 });

    for (const [cx, cz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      const tower = new THREE.Group();
      const d = this.halfSize + 3.5;
      for (const [lx, lz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.3, 7, 0.3), wood);
        leg.position.set(lx * 1.3, 3.5, lz * 1.3);
        tower.add(leg);
      }
      const deck = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.25, 3.4), wood);
      deck.position.y = 7;
      const rail = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.9, 3.4), wood);
      rail.position.y = 7.55;
      const roof = new THREE.Mesh(new THREE.ConeGeometry(2.8, 1.8, 4), roofMaterial);
      roof.position.y = 9.9;
      roof.rotation.y = Math.PI / 4;
      tower.add(deck, rail, roof);
      for (let i = 0; i < 4; i++) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.6, 0.2), wood);
        post.position.set(i % 2 ? 1.5 : -1.5, 8.8, i < 2 ? 1.5 : -1.5);
        tower.add(post);
      }
      tower.position.set(cx * d, 0, cz * d);
      this.addShadows(tower);
      this.group.add(tower);
    }

    let placed = 0;
    for (let tries = 0; placed < L.houses && tries < 400; tries++) {
      const angle = this.rng() * Math.PI * 2;
      const r = between(this.rng, L.houseDistance[0], L.houseDistance[1]);
      const x = Math.cos(angle) * r;
      const z = Math.sin(angle) * r;
      if (this.terrain.slope(x, z) > 0.25 || this.terrain.height(x, z) < 1) continue;
      const house = this.house(walls, roofMaterial, dark, wood);
      // Sit on the lowest corner, so no corner floats; the hillside covers the rest.
      const ground = Math.min(...[[-4, -3], [4, -3], [4, 3], [-4, 3]].map(([dx, dz]) => this.terrain.height(x + dx!, z + dz!)));
      house.position.set(x, ground - 0.3, z);
      house.rotation.y = this.rng() * Math.PI * 2;
      this.group.add(house);
      placed++;
    }
  }

  private house(walls: THREE.Material, roof: THREE.Material, dark: THREE.Material, wood: THREE.Material): THREE.Group {
    const house = new THREE.Group();
    const width = between(this.rng, 6, 9);
    const depth = between(this.rng, 5, 7);
    const height = between(this.rng, 3, 4.5);
    const body = new THREE.Mesh(new THREE.BoxGeometry(width, height + 1, depth), walls);
    body.position.y = (height + 1) / 2;
    // A gable roof: a triangular prism laid along the house, with overhang.
    const shape = new THREE.Shape();
    const rise = depth * 0.42;
    shape.moveTo(-depth / 2 - 0.5, 0);
    shape.lineTo(depth / 2 + 0.5, 0);
    shape.lineTo(0, rise);
    shape.closePath();
    const roofGeometry = new THREE.ExtrudeGeometry(shape, { depth: width + 0.8, bevelEnabled: false });
    roofGeometry.translate(0, 0, -(width + 0.8) / 2);
    roofGeometry.rotateY(Math.PI / 2);
    const roofMesh = new THREE.Mesh(roofGeometry, roof);
    roofMesh.position.y = height + 1;
    const door = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.1, 0.1), wood);
    door.position.set(0, 1.05 + 1, depth / 2 + 0.03);
    house.add(body, roofMesh, door);
    for (const side of [-1, 1]) {
      const pane = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 0.1), dark);
      pane.position.set(side * width * 0.3, height * 0.6 + 1, depth / 2 + 0.03);
      house.add(pane);
    }
    const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.7, 2, 0.7), dark);
    chimney.position.set(width * 0.3, height + 1 + rise * 0.6, 0);
    house.add(chimney);
    this.addShadows(house);
    return house;
  }

  private addShadows(group: THREE.Object3D): void {
    group.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
  }
}
