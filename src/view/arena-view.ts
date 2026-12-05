import * as THREE from "three";
import * as C from "../config";
import { CRATE_VARIANTS, type ArenaLayout, type BoxSpec } from "../sim/arena";
import type { Ward } from "../sim/game";
import { between, createRng, pick } from "../sim/rng";
import type { QualityPreset } from "./quality";

const PALETTE = {
  sky: 0xd9c9a8,
  ground: 0xc9b48a,
  crate: [0x7a5a3a, 0x6b4f33, 0x8c6844],
  stone: 0x8d8a82,
  ward: 0x9c8466,
  fence: 0x5b4a3a,
  trunk: 0x5a4030,
  leaves: [0x4f6b3a, 0x5d7a42, 0x46603a],
};

/** Scenery uses its own random sequence, so adding trees never changes the match itself. */
const SCENERY_SALT = 0x7ee5;

/** Draws the arena: sky, light, ground, cover, the fence, trees, and Nyra's walls. */
export class ArenaView {
  /** What the player's aim ray can hit: the ground and every solid box. */
  readonly solidMeshes: THREE.Object3D[] = [];
  private readonly wardMeshes = new Map<number, THREE.Mesh>();
  private readonly materials: Record<"stone" | "ward" | "fence", THREE.Material> & { crates: THREE.Material[] };

  constructor(private readonly scene: THREE.Scene, layout: ArenaLayout, seed: number, quality: QualityPreset) {
    this.materials = {
      crates: PALETTE.crate.slice(0, CRATE_VARIANTS).map((color) => new THREE.MeshStandardMaterial({ color, roughness: 0.9 })),
      stone: new THREE.MeshStandardMaterial({ color: PALETTE.stone, roughness: 1 }),
      ward: new THREE.MeshStandardMaterial({ color: PALETTE.ward, roughness: 1, flatShading: true }),
      fence: new THREE.MeshStandardMaterial({ color: PALETTE.fence }),
    };
    this.addLightsAndSky(layout.halfSize, quality);
    this.addGround(layout.halfSize);
    for (const box of layout.boxes) this.solidMeshes.push(this.addBoxMesh(box));
    this.addTrees(layout.halfSize, seed, quality.trees);
  }

  /** Matches the wall meshes to the rules' walls, rising and sinking with their life. */
  syncWards(wards: readonly Ward[]): void {
    const alive = new Set<number>();
    for (const ward of wards) {
      alive.add(ward.id);
      let mesh = this.wardMeshes.get(ward.id);
      if (!mesh) {
        mesh = this.addBoxMesh(ward.spec);
        this.wardMeshes.set(ward.id, mesh);
        this.solidMeshes.push(mesh);
      }
      const age = C.WALL_LIFETIME - ward.life;
      mesh.scale.y = Math.max(0.05, Math.min(1, age / C.WALL_RISE_TIME, ward.life / C.WALL_SINK_TIME));
      mesh.position.y = (ward.spec.height * mesh.scale.y) / 2;
    }
    for (const [id, mesh] of this.wardMeshes) {
      if (alive.has(id)) continue;
      this.scene.remove(mesh);
      mesh.geometry.dispose();
      this.solidMeshes.splice(this.solidMeshes.indexOf(mesh), 1);
      this.wardMeshes.delete(id);
    }
  }

  private addBoxMesh(box: BoxSpec): THREE.Mesh {
    const material = box.kind === "crate" ? this.materials.crates[box.variant] ?? this.materials.stone : this.materials[box.kind];
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(box.halfWidth * 2, box.height, box.halfDepth * 2), material);
    mesh.position.set(box.x, box.height / 2, box.z);
    mesh.rotation.y = box.angle;
    mesh.castShadow = box.kind !== "fence";
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    return mesh;
  }

  private addLightsAndSky(halfSize: number, quality: QualityPreset): void {
    this.scene.background = new THREE.Color(PALETTE.sky);
    this.scene.fog = new THREE.Fog(PALETTE.sky, 45, 140);
    this.scene.add(new THREE.HemisphereLight(0xfff1dc, 0x6b5a40, 1.4));
    const sun = new THREE.DirectionalLight(0xffe2b8, 2.2);
    sun.position.set(40, 70, 25);
    if (quality.shadowMapSize > 0) {
      sun.castShadow = true;
      sun.shadow.mapSize.set(quality.shadowMapSize, quality.shadowMapSize);
      const area = halfSize + 5;
      Object.assign(sun.shadow.camera, { left: -area, right: area, top: area, bottom: -area, far: 200 });
    }
    this.scene.add(sun);
  }

  private addGround(halfSize: number): void {
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(halfSize * 6, halfSize * 6),
      new THREE.MeshStandardMaterial({ color: PALETTE.ground, roughness: 1 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);
    this.solidMeshes.push(ground);
  }

  /** Trees outside the fence: scenery only, so the rules never see them. */
  private addTrees(halfSize: number, seed: number, count: number): void {
    const rng = createRng(seed ^ SCENERY_SALT);
    const trunk = new THREE.MeshStandardMaterial({ color: PALETTE.trunk });
    const leaves = PALETTE.leaves.map((color) => new THREE.MeshStandardMaterial({ color, flatShading: true }));
    for (let i = 0; i < count; i++) {
      const angle = rng() * Math.PI * 2;
      const dist = between(rng, halfSize + 4, halfSize + 40);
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
