import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { COVER } from "../config";
import type { BoxSpec } from "../sim/boxes";
import type { Rng } from "../sim/rng";
import type { Surface } from "./surfaces";
import { crateTexture, scaleBoxUvs, stoneTexture } from "./textures";

/**
 * Loose cover drawn instanced, one draw call per kind: cars, shipping containers, crates.
 * Low stone walls are merged into one mesh. Each piece sits exactly on its physics box.
 */

const CAR_PAINT = [0xb8312c, 0x2c4f8a, 0xd8d4cc, 0x2a2b2e, 0x6b7a3a, 0xc4a030];
const CONTAINER_PAINT = [0xb8432c, 0x2f6b8a, 0x3a7a4a, 0xc9a030, 0x7a7f86];
const CRATE_TINTS = ["#8a6640", "#7a5a38", "#96744a"];

function colourGeometry(g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const geometry = g.index ? g.toNonIndexed() : g;
  const c = new THREE.Color(hex);
  const count = geometry.getAttribute("position").count;
  const colours = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colours.set([c.r, c.g, c.b], i * 3);
  geometry.setAttribute("color", new THREE.BufferAttribute(colours, 3));
  geometry.deleteAttribute("uv");
  return geometry;
}

/**
 * An abandoned car, 1 m × 1 m × 1 m before scaling to its box: body, glass cabin, wheels.
 * White parts take the instance colour (paint); dark parts stay dark.
 */
function carGeometry(): THREE.BufferGeometry {
  const parts = [
    colourGeometry(new THREE.BoxGeometry(1, 0.42, 0.98).translate(0, 0.38, 0), 0xffffff),
    colourGeometry(new THREE.BoxGeometry(0.55, 0.32, 0.86).translate(-0.04, 0.74, 0), 0x1c242c),
    colourGeometry(new THREE.BoxGeometry(0.98, 0.08, 0.9).translate(0, 0.18, 0), 0x202020),
  ];
  for (const [x, z] of [[-0.32, -0.45], [0.32, -0.45], [-0.32, 0.45], [0.32, 0.45]] as const) {
    parts.push(colourGeometry(new THREE.CylinderGeometry(0.2, 0.2, 0.12, 12).rotateX(Math.PI / 2).translate(x, 0.2, z), 0x151515));
  }
  const merged = mergeGeometries(parts);
  if (!merged) throw new Error("Car parts don't match");
  merged.computeVertexNormals();
  return merged;
}

const m = new THREE.Matrix4();
const q = new THREE.Quaternion();
const p = new THREE.Vector3();
const s = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class PropsView {
  readonly group = new THREE.Group();

  constructor(boxes: readonly BoxSpec[], surfaces: ReadonlyMap<string, Surface>, rng: Rng) {
    const cars = boxes.filter((b) => b.kind === "car");
    const containers = boxes.filter((b) => b.kind === "container");
    const crates = boxes.filter((b) => b.kind === "crate");
    const walls = boxes.filter((b) => b.kind === "stone");

    if (cars.length > 0) {
      const mesh = new THREE.InstancedMesh(carGeometry(), new THREE.MeshStandardMaterial({
        vertexColors: true, roughness: 0.35, metalness: 0.5,
      }), cars.length);
      cars.forEach((box, i) => {
        // The car model is 1 m in each direction: stretched to the box (length along x).
        mesh.setMatrixAt(i, this.placement(box, box.halfWidth * 2, COVER.car.height, box.halfDepth * 2));
        mesh.setColorAt(i, new THREE.Color(CAR_PAINT[box.variant % CAR_PAINT.length]!));
      });
      this.add(mesh);
    }

    if (containers.length > 0) {
      const surface = surfaces.get("container");
      const geometry = new THREE.BoxGeometry(1, 1, 1);
      scaleBoxUvs(geometry, COVER.container.length, COVER.container.height, COVER.container.width, 3);
      const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial({
        map: surface?.map ?? null, roughness: 0.6, metalness: 0.35,
      }), containers.length);
      containers.forEach((box, i) => {
        mesh.setMatrixAt(i, this.placement(box, box.halfWidth * 2, box.height, box.halfDepth * 2));
        mesh.setColorAt(i, new THREE.Color(CONTAINER_PAINT[box.variant % CONTAINER_PAINT.length]!));
      });
      this.add(mesh);
    }

    for (let variant = 0; variant < COVER.crateVariants; variant++) {
      const these = crates.filter((b) => b.variant === variant);
      if (these.length === 0) continue;
      const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({
        map: crateTexture(rng, CRATE_TINTS[variant % CRATE_TINTS.length]!), roughness: 0.85,
      }), these.length);
      these.forEach((box, i) => mesh.setMatrixAt(i, this.placement(box, box.halfWidth * 2, box.height, box.halfDepth * 2)));
      this.add(mesh);
    }

    if (walls.length > 0) {
      const parts = walls.map((box) => {
        const g = new THREE.BoxGeometry(box.halfWidth * 2, box.height, box.halfDepth * 2);
        scaleBoxUvs(g, box.halfWidth * 2, box.height, box.halfDepth * 2, 2);
        g.applyMatrix4(this.placement(box, 1, 1, 1));
        return g;
      });
      const merged = mergeGeometries(parts);
      if (merged) {
        this.add(new THREE.Mesh(merged, new THREE.MeshStandardMaterial({ map: stoneTexture(rng), roughness: 0.95 })));
      }
    }
  }

  private placement(box: BoxSpec, sx: number, sy: number, sz: number): THREE.Matrix4 {
    q.setFromAxisAngle(UP, box.angle);
    // Cars are modelled from their base; boxes from their centre.
    const y = box.kind === "car" ? box.y + 0.15 : box.y + box.height / 2;
    return m.compose(p.set(box.x, y, box.z), q, s.set(sx, sy, sz)).clone();
  }

  private add(mesh: THREE.Mesh): void {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }
}
