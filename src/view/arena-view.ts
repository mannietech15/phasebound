import * as THREE from "three";
import { Sky } from "three/examples/jsm/objects/Sky.js";
import * as C from "../config";
import { CAMERA, LANDSCAPE, SKY } from "../config";
import { CRATE_VARIANTS, type ArenaLayout, type BoxSpec } from "../sim/arena";
import type { Ward } from "../sim/game";
import { createRng, type Rng } from "../sim/rng";
import type { QualityPreset } from "./quality";
import { Scenery } from "./scenery";
import { Terrain } from "./terrain";
import { arenaGroundTexture, crateTexture, scaleBoxUvs, stoneTexture, terrainDetailTexture } from "./textures";

/** Nyra's walls rise out of the ground, so they take the colour of earth and stone. */
const WARD_COLOUR = 0x9c8466;
/** Crate wood tints, one per crate variant. */
const CRATE_TINTS = ["#8a6640", "#7a5a38", "#96744a"];
/** How many metres of wall one copy of the stone texture covers. */
const STONE_TEXTURE_METRES = 2;

/** Scenery uses its own random sequence, so adding trees never changes the match itself. */
const SCENERY_SALT = 0x7ee5;

/**
 * Draws the arena and the land around it: sky and sun, terrain, sea, the painted floor,
 * cover, the palisade, trees, grass, buildings, and Nyra's walls.
 */
export class ArenaView {
  /** What the player's aim ray can hit: the ground and every solid box. */
  readonly solidMeshes: THREE.Object3D[] = [];
  private readonly wardMeshes = new Map<number, THREE.Mesh>();
  private readonly materials: { crates: THREE.Material[]; stone: THREE.Material; ward: THREE.Material; hidden: THREE.Material };
  private readonly scenery: Scenery;

  constructor(private readonly scene: THREE.Scene, layout: ArenaLayout, seed: number, quality: QualityPreset,
    renderer: THREE.WebGLRenderer) {
    const rng = createRng(seed ^ SCENERY_SALT);
    this.materials = {
      crates: CRATE_TINTS.slice(0, CRATE_VARIANTS).map((tint) =>
        new THREE.MeshStandardMaterial({ map: crateTexture(rng, tint), roughness: 0.85 })),
      stone: new THREE.MeshStandardMaterial({ map: stoneTexture(rng), roughness: 0.95 }),
      ward: new THREE.MeshStandardMaterial({ color: WARD_COLOUR, roughness: 1, flatShading: true }),
      // The fence's boxes still stop aim rays, but the palisade logs are what you see.
      hidden: new THREE.MeshBasicMaterial({ visible: false }),
    };
    addSky(scene, renderer, layout.halfSize, quality);
    const terrain = new Terrain(seed, layout.halfSize);
    scene.add(terrain.mesh(quality.terrainSegments, terrainDetailTexture(rng)));
    this.addSea();
    this.addGround(layout, rng, quality.groundTexture);
    for (const box of layout.boxes) this.solidMeshes.push(this.addBoxMesh(box));
    this.scenery = new Scenery(terrain, layout.halfSize, rng);
    this.scenery.addPalisade(layout.boxes.filter((b) => b.kind === "fence"));
    this.scenery.addTrees(quality.trees);
    this.scenery.addRocks(quality.rocks);
    this.scenery.addGrass(quality.grass, layout.boxes);
    this.scenery.addBuildings();
    scene.add(this.scenery.group);
  }

  /** Moves what moves on its own: the wind in the grass. */
  animate(frameTime: number): void {
    this.scenery.animate(frameTime);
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
    const material = box.kind === "crate" ? this.materials.crates[box.variant] ?? this.materials.stone
      : box.kind === "fence" ? this.materials.hidden : this.materials[box.kind];
    const geometry = new THREE.BoxGeometry(box.halfWidth * 2, box.height, box.halfDepth * 2);
    // Crates show one whole crate face per side; stone repeats by real size instead of stretching.
    if (box.kind === "stone") scaleBoxUvs(geometry, box.halfWidth * 2, box.height, box.halfDepth * 2, STONE_TEXTURE_METRES);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(box.x, box.height / 2, box.z);
    mesh.rotation.y = box.angle;
    mesh.castShadow = box.kind !== "fence";
    mesh.receiveShadow = box.kind !== "fence";
    this.scene.add(mesh);
    return mesh;
  }

  /** The sea to the south. Shallow water near the beach shows the sand through it. */
  private addSea(): void {
    const water = new THREE.Mesh(
      new THREE.PlaneGeometry(LANDSCAPE.size * 1.5, LANDSCAPE.size * 1.5),
      new THREE.MeshStandardMaterial({ color: 0x2f6f80, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.88 }),
    );
    water.rotation.x = -Math.PI / 2;
    water.position.y = LANDSCAPE.waterLevel;
    this.scene.add(water);
  }

  /** The arena floor: one painted texture with paths and worn earth around the cover. */
  private addGround(layout: ArenaLayout, rng: Rng, textureSize: number): void {
    const size = layout.halfSize * 2;
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size),
      new THREE.MeshStandardMaterial({ map: arenaGroundTexture(rng, textureSize, layout.halfSize, layout.boxes), roughness: 1 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);
    this.solidMeshes.push(ground);
  }
}

/**
 * Sky, sun and image-based light. The sky shader is also rendered once into an environment
 * map, so every surface picks up the sky's colour in its reflections and shading.
 */
function addSky(scene: THREE.Scene, renderer: THREE.WebGLRenderer, halfSize: number, quality: QualityPreset): void {
  const sky = new Sky();
  sky.scale.setScalar(CAMERA.far * 0.5);
  const sunDirection = new THREE.Vector3().setFromSphericalCoords(
    1, THREE.MathUtils.degToRad(90 - SKY.sunElevation), THREE.MathUtils.degToRad(SKY.sunAzimuth));
  const uniforms = sky.material.uniforms;
  uniforms.turbidity!.value = SKY.turbidity;
  uniforms.rayleigh!.value = SKY.rayleigh;
  uniforms.mieCoefficient!.value = SKY.mieCoefficient;
  uniforms.mieDirectionalG!.value = SKY.mieDirectionalG;
  uniforms.sunPosition!.value.copy(sunDirection);
  scene.add(sky);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const skyScene = new THREE.Scene();
  const skyCopy = new Sky();
  skyCopy.material.uniforms = THREE.UniformsUtils.clone(uniforms);
  skyCopy.scale.setScalar(100);
  skyScene.add(skyCopy);
  const environment = pmrem.fromScene(skyScene, 0, 0.1, 200);
  scene.environment = environment.texture;
  scene.environmentIntensity = SKY.environmentIntensity;
  pmrem.dispose();
  skyCopy.material.dispose();
  skyCopy.geometry.dispose();

  scene.fog = new THREE.FogExp2(SKY.fogColour, SKY.fogDensity);
  scene.add(new THREE.HemisphereLight(0xdfe8f0, 0x5a5236, SKY.hemisphereIntensity));
  const sun = new THREE.DirectionalLight(SKY.sunColour, SKY.sunIntensity);
  sun.position.copy(sunDirection).multiplyScalar(120);
  if (quality.shadowMapSize > 0) {
    sun.castShadow = true;
    sun.shadow.mapSize.set(quality.shadowMapSize, quality.shadowMapSize);
    // Covers the arena and its fringe of trees, towers and palisade.
    const area = halfSize + 14;
    Object.assign(sun.shadow.camera, { left: -area, right: area, top: area, bottom: -area, near: 1, far: 300 });
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
  }
  scene.add(sun);
}
