import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { BUILDING } from "../config";
import { BUILDING_STYLES } from "../maps";
import type { BoxSpec } from "../sim/boxes";
import type { StairFlight } from "../sim/buildings";
import type { IslandLayout } from "../sim/island";
import type { Surface } from "./surfaces";

/**
 * Draws every building on an island. Thousands of wall pieces are merged into a few meshes:
 * one per town and wall finish (each building's tint rides along as a vertex colour), so the
 * whole city costs a few dozen draw calls. Texture coordinates come from world positions, so
 * brick courses and glass storeys line up across separate wall pieces.
 */

const PITCHED_ROOF_COLOURS = [0x9a4a34, 0x5f514a, 0x4e5f6e, 0x7a3a2e];
const FURNITURE_COLOUR = 0x6b5038;

/** Which finish a box is drawn with, and its colour. */
function finishOf(box: BoxSpec, island: IslandLayout): { look: string; colour: number } {
  const plan = box.building === undefined ? undefined : island.buildings[box.building];
  const tints = plan ? BUILDING_STYLES[plan.style].tints : [0xffffff];
  const tint = tints[box.variant % tints.length] ?? 0xffffff;
  switch (box.kind) {
    case "slab":
      return { look: "floor", colour: 0xd8d2c8 };
    case "roof":
      return box.tilt !== 0
        ? { look: "roof", colour: PITCHED_ROOF_COLOURS[box.variant % PITCHED_ROOF_COLOURS.length]! }
        : { look: "flatroof", colour: 0xffffff };
    case "furniture":
      return { look: "wood", colour: FURNITURE_COLOUR };
    default:
      return { look: box.look ?? "concrete", colour: tint };
  }
}

const v = new THREE.Vector3();
const n = new THREE.Vector3();

/** Texture coordinates from world positions: walls by distance along them and height, floors by x and z. */
function worldUvs(geometry: THREE.BufferGeometry, surface: Surface): void {
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i);
    n.fromBufferAttribute(normal, i);
    if (Math.abs(n.y) > 0.6) {
      uv[i * 2] = v.x / surface.across;
      uv[i * 2 + 1] = v.z / surface.across;
    } else {
      // Along the wall: the horizontal direction perpendicular to its normal.
      const len = Math.hypot(n.x, n.z) || 1;
      uv[i * 2] = (v.x * -n.z + v.z * n.x) / len / surface.across;
      uv[i * 2 + 1] = v.y / surface.up;
    }
  }
  geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
}

function paint(geometry: THREE.BufferGeometry, hex: number): void {
  const colour = new THREE.Color(hex);
  const count = geometry.getAttribute("position").count;
  const colours = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colours.set([colour.r, colour.g, colour.b], i * 3);
  geometry.setAttribute("color", new THREE.BufferAttribute(colours, 3));
}

const tiltQ = new THREE.Quaternion();
const yawQ = new THREE.Quaternion();
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);

/** A box placed in the world, as non-indexed geometry ready to merge. */
function boxGeometry(box: BoxSpec): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(box.halfWidth * 2, box.height, box.halfDepth * 2).toNonIndexed();
  // Same order as the physics: tilt about x (+z end up), then turn about the vertical.
  tiltQ.setFromAxisAngle(X, -box.tilt);
  yawQ.setFromAxisAngle(Y, box.angle);
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(box.x, box.y + box.height / 2, box.z), yawQ.clone().multiply(tiltQ), new THREE.Vector3(1, 1, 1));
  g.applyMatrix4(m);
  return g;
}

/** A flight of stairs as real steps: one extruded side profile, the width of the lane. */
function stairGeometry(flight: StairFlight): THREE.BufferGeometry {
  const steps = Math.max(2, Math.round(flight.rise / 0.19));
  const tread = flight.run / steps;
  const riser = flight.rise / steps;
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  for (let i = 0; i < steps; i++) {
    shape.lineTo(i * tread, (i + 1) * riser);
    shape.lineTo((i + 1) * tread, (i + 1) * riser);
  }
  // The underside slopes back down to the foot, like a concrete stair.
  shape.lineTo(flight.run, flight.rise - 0.35);
  shape.lineTo(0.35, 0);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: flight.width, bevelEnabled: false }).toNonIndexed();
  // Profile x runs up the flight, y is up, extrusion (z) runs across the lane.
  g.translate(0, 0, -flight.width / 2);
  const yaw = Math.atan2(-flight.dirZ, flight.dirX); // local +x along the climb
  g.applyMatrix4(new THREE.Matrix4().makeRotationY(yaw));
  g.translate(flight.x, flight.y, flight.z);
  g.deleteAttribute("uv");
  return g;
}

/** The triangle of wall under each end of a pitched roof. */
function gableGeometry(island: IslandLayout, index: number): THREE.BufferGeometry[] {
  const plan = island.buildings[index]!;
  const style = BUILDING_STYLES[plan.style];
  if (style.roof !== "pitched") return [];
  const run = plan.depth / 2;
  const rise = run * Math.tan(BUILDING.roofPitch);
  const roofY = plan.y + plan.floors * style.floorHeight;
  const shape = new THREE.Shape();
  shape.moveTo(-run, 0);
  shape.lineTo(run, 0);
  shape.lineTo(0, rise);
  shape.closePath();
  const out: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const g = new THREE.ExtrudeGeometry(shape, { depth: BUILDING.wallThickness, bevelEnabled: false }).toNonIndexed();
    // Shape x runs along the building's depth (v), extruded along its width (u).
    g.translate(0, 0, -BUILDING.wallThickness / 2);
    g.applyMatrix4(new THREE.Matrix4().makeRotationY(Math.PI / 2));
    g.translate(side * (plan.width / 2 - BUILDING.wallThickness / 2), roofY, 0);
    g.applyMatrix4(new THREE.Matrix4().makeRotationY(plan.angle));
    g.translate(plan.x, 0, plan.z);
    g.deleteAttribute("uv");
    out.push(g);
  }
  return out;
}

export class BuildingView {
  readonly group = new THREE.Group();
  private readonly materials = new Map<string, THREE.MeshStandardMaterial>();

  constructor(island: IslandLayout, surfaces: ReadonlyMap<string, Surface>, windowGlow: number, castShadows: boolean) {
    // Buckets: one per town (or "open" for boxes outside towns) and finish.
    const buckets = new Map<string, { look: string; parts: THREE.BufferGeometry[] }>();
    const townOf = (x: number, z: number): number => island.towns.findIndex((t) => Math.hypot(x - t.def.x, z - t.def.z) < t.def.radius + 10);
    const add = (town: number, look: string, geometry: THREE.BufferGeometry, colour: number): void => {
      const surface = surfaces.get(look) ?? surfaces.get("concrete")!;
      worldUvs(geometry, surface);
      paint(geometry, colour);
      const key = `${town}:${look}`;
      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = { look, parts: [] };
        buckets.set(key, bucket);
      }
      bucket.parts.push(geometry);
    };

    for (const box of island.boxes) {
      if (box.building === undefined || box.kind === "ramp") continue; // ramps are drawn as steps
      const { look, colour } = finishOf(box, island);
      add(townOf(box.x, box.z), look, boxGeometry(box), colour);
    }
    for (const flight of island.stairs) {
      const g = stairGeometry(flight);
      g.computeVertexNormals();
      add(townOf(flight.x, flight.z), "floor", g, 0xb8b2a8);
    }
    island.buildings.forEach((plan, index) => {
      const tints = BUILDING_STYLES[plan.style].tints;
      for (const g of gableGeometry(island, index)) {
        g.computeVertexNormals();
        add(townOf(plan.x, plan.z), BUILDING_STYLES[plan.style].wall, g, tints[plan.tint % tints.length]!);
      }
    });

    for (const bucket of buckets.values()) {
      const geometry = mergeGeometries(bucket.parts);
      for (const part of bucket.parts) part.dispose();
      if (!geometry) continue;
      const mesh = new THREE.Mesh(geometry, this.material(bucket.look, surfaces, windowGlow));
      mesh.castShadow = castShadows;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
  }

  private material(look: string, surfaces: ReadonlyMap<string, Surface>, windowGlow: number): THREE.MeshStandardMaterial {
    let material = this.materials.get(look);
    if (material) return material;
    const surface = surfaces.get(look) ?? surfaces.get("concrete")!;
    material = new THREE.MeshStandardMaterial({
      map: surface.map, vertexColors: true, roughness: surface.roughness, metalness: surface.metalness,
    });
    if (surface.glow && windowGlow > 0) {
      material.emissiveMap = surface.glow;
      material.emissive = new THREE.Color(0xffc890);
      material.emissiveIntensity = windowGlow * 1.6;
    }
    this.materials.set(look, material);
    return material;
  }
}
