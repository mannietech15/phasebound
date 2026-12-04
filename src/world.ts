import * as THREE from "three";
import { ARENA_HALF_SIZE } from "./config";
import { between, pick, type Rng } from "./rng";

/**
 * A solid box on the ground, possibly rotated. Collisions are done in 2D (x and z) because
 * nobody jumps: a fighter is a circle, a box is a rotated rectangle.
 */
export interface Box {
  x: number;
  z: number;
  halfWidth: number;
  halfDepth: number;
  angle: number;
  height: number;
  mesh: THREE.Mesh;
}

const PALETTE = {
  ground: 0xc9b48a,
  crate: [0x7a5a3a, 0x6b4f33, 0x8c6844],
  stone: 0x8d8a82,
  fence: 0x5b4a3a,
  trunk: 0x5a4030,
  leaves: [0x4f6b3a, 0x5d7a42, 0x46603a],
};

export class World {
  readonly boxes: Box[] = [];
  /** Meshes a bullet or the aim ray can hit (ground and boxes). */
  readonly solidMeshes: THREE.Object3D[] = [];

  constructor(private readonly scene: THREE.Scene, rng: Rng) {
    this.addLightsAndSky();
    this.addGround();
    this.addCover(rng);
    this.addBorder(rng);
  }

  addBox(
    x: number, z: number, halfWidth: number, halfDepth: number,
    angle: number, height: number, material: THREE.Material,
  ): Box {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(halfWidth * 2, height, halfDepth * 2), material);
    mesh.position.set(x, height / 2, z);
    mesh.rotation.y = angle;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    const box: Box = { x, z, halfWidth, halfDepth, angle, height, mesh };
    this.boxes.push(box);
    this.solidMeshes.push(mesh);
    return box;
  }

  removeBox(box: Box): void {
    this.boxes.splice(this.boxes.indexOf(box), 1);
    this.solidMeshes.splice(this.solidMeshes.indexOf(box.mesh), 1);
    this.scene.remove(box.mesh);
    box.mesh.geometry.dispose();
  }

  /** Moves a circle of `radius` at `pos` out of every box and back inside the arena. */
  pushOut(pos: THREE.Vector3, radius: number): void {
    for (const box of this.boxes) {
      const cos = Math.cos(box.angle);
      const sin = Math.sin(box.angle);
      const dx = pos.x - box.x;
      const dz = pos.z - box.z;
      // Into the box's own frame, where it is an axis-aligned rectangle.
      let lx = cos * dx - sin * dz;
      let lz = sin * dx + cos * dz;
      const cx = THREE.MathUtils.clamp(lx, -box.halfWidth, box.halfWidth);
      const cz = THREE.MathUtils.clamp(lz, -box.halfDepth, box.halfDepth);
      const ox = lx - cx;
      const oz = lz - cz;
      const distSq = ox * ox + oz * oz;
      if (distSq >= radius * radius) continue;
      if (distSq > 1e-8) {
        const dist = Math.sqrt(distSq);
        lx += (ox / dist) * (radius - dist);
        lz += (oz / dist) * (radius - dist);
      } else {
        // The centre is inside the box: leave by the nearest side.
        const pushX = box.halfWidth - Math.abs(lx) + radius;
        const pushZ = box.halfDepth - Math.abs(lz) + radius;
        if (pushX < pushZ) lx += Math.sign(lx || 1) * pushX;
        else lz += Math.sign(lz || 1) * pushZ;
      }
      pos.x = box.x + cos * lx + sin * lz;
      pos.z = box.z - sin * lx + cos * lz;
    }
    const limit = ARENA_HALF_SIZE - radius;
    pos.x = THREE.MathUtils.clamp(pos.x, -limit, limit);
    pos.z = THREE.MathUtils.clamp(pos.z, -limit, limit);
  }

  /** True if the point is inside a box (below its top). */
  isSolid(point: THREE.Vector3): boolean {
    for (const box of this.boxes) {
      if (point.y > box.height) continue;
      const dx = point.x - box.x;
      const dz = point.z - box.z;
      const cos = Math.cos(box.angle);
      const sin = Math.sin(box.angle);
      if (Math.abs(cos * dx - sin * dz) <= box.halfWidth
        && Math.abs(sin * dx + cos * dz) <= box.halfDepth) return true;
    }
    return false;
  }

  /** Samples the segment every half metre: cheap, and boxes are at least 0.8 m thick. */
  lineOfSight(from: THREE.Vector3, to: THREE.Vector3): boolean {
    const steps = Math.ceil(from.distanceTo(to) / 0.5);
    const point = new THREE.Vector3();
    for (let i = 1; i < steps; i++) {
      point.lerpVectors(from, to, i / steps);
      if (this.isSolid(point)) return false;
    }
    return true;
  }

  /** A random spot inside `maxRadius` of the centre that isn't inside cover. */
  openPoint(rng: Rng, maxRadius: number, centerX = 0, centerZ = 0): THREE.Vector3 {
    for (let attempt = 0; attempt < 50; attempt++) {
      const angle = rng() * Math.PI * 2;
      const dist = Math.sqrt(rng()) * maxRadius;
      const point = new THREE.Vector3(centerX + Math.cos(angle) * dist, 1, centerZ + Math.sin(angle) * dist);
      if (Math.abs(point.x) > ARENA_HALF_SIZE - 2 || Math.abs(point.z) > ARENA_HALF_SIZE - 2) continue;
      if (!this.isSolid(point)) return point.setY(0);
    }
    return new THREE.Vector3(centerX, 0, centerZ);
  }

  private addLightsAndSky(): void {
    this.scene.background = new THREE.Color(0xd9c9a8);
    this.scene.fog = new THREE.Fog(0xd9c9a8, 45, 140);
    this.scene.add(new THREE.HemisphereLight(0xfff1dc, 0x6b5a40, 1.4));
    const sun = new THREE.DirectionalLight(0xffe2b8, 2.2);
    sun.position.set(40, 70, 25);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const area = ARENA_HALF_SIZE + 5;
    Object.assign(sun.shadow.camera, { left: -area, right: area, top: area, bottom: -area, far: 200 });
    this.scene.add(sun);
  }

  private addGround(): void {
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(ARENA_HALF_SIZE * 6, ARENA_HALF_SIZE * 6),
      new THREE.MeshStandardMaterial({ color: PALETTE.ground, roughness: 1 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);
    this.solidMeshes.push(ground);
  }

  private addCover(rng: Rng): void {
    const crates = PALETTE.crate.map((color) => new THREE.MeshStandardMaterial({ color, roughness: 0.9 }));
    const stone = new THREE.MeshStandardMaterial({ color: PALETTE.stone, roughness: 1 });
    for (let i = 0; i < 46; i++) {
      const x = between(rng, -55, 55);
      const z = between(rng, -55, 55);
      if (Math.hypot(x, z) < 6) continue; // keep the very centre open for the final fight
      if (rng() < 0.65) {
        const size = between(rng, 0.9, 1.7);
        this.addBox(x, z, size, size, rng() * Math.PI, between(rng, 1.6, 2.8), pick(rng, crates));
      } else {
        // Ruined stone walls: long and low, good cover to crouch-fight around.
        this.addBox(x, z, between(rng, 3, 6), 0.5, rng() * Math.PI, between(rng, 1.8, 3.2), stone);
      }
    }
  }

  private addBorder(rng: Rng): void {
    const fence = new THREE.MeshStandardMaterial({ color: PALETTE.fence });
    for (const [x, z, w, d] of [
      [0, ARENA_HALF_SIZE, ARENA_HALF_SIZE, 0.3], [0, -ARENA_HALF_SIZE, ARENA_HALF_SIZE, 0.3],
      [ARENA_HALF_SIZE, 0, 0.3, ARENA_HALF_SIZE], [-ARENA_HALF_SIZE, 0, 0.3, ARENA_HALF_SIZE],
    ] as const) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w * 2, 1, d * 2), fence);
      mesh.position.set(x, 0.5, z);
      this.scene.add(mesh);
    }
    // Trees outside the fence: scenery only, so they aren't collision boxes.
    const trunk = new THREE.MeshStandardMaterial({ color: PALETTE.trunk });
    const leaves = PALETTE.leaves.map((color) => new THREE.MeshStandardMaterial({ color, flatShading: true }));
    for (let i = 0; i < 90; i++) {
      const angle = rng() * Math.PI * 2;
      const dist = between(rng, ARENA_HALF_SIZE + 4, ARENA_HALF_SIZE + 40);
      const tree = new THREE.Group();
      const height = between(rng, 4, 8);
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.35, height * 0.4), trunk);
      stem.position.y = height * 0.2;
      const crown = new THREE.Mesh(new THREE.ConeGeometry(height * 0.3, height * 0.75, 7), pick(rng, leaves));
      crown.position.y = height * 0.65;
      crown.castShadow = true;
      tree.add(stem, crown);
      tree.position.set(Math.cos(angle) * dist, 0, Math.sin(angle) * dist);
      this.scene.add(tree);
    }
  }
}
