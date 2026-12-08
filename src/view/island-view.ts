import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Sky } from "three/examples/jsm/objects/Sky.js";
import * as C from "../config";
import { CAMERA, ISLAND, SCENERY, SKY_SHADER } from "../config";
import type { MapDef } from "../maps";
import type { BoxSpec } from "../sim/boxes";
import type { Ward } from "../sim/game";
import type { IslandLayout, RoadSegment } from "../sim/island";
import { createRng, type Rng } from "../sim/rng";
import { BuildingView } from "./building-view";
import { PropsView } from "./props-view";
import type { QualityPreset } from "./quality";
import { Scenery } from "./scenery";
import { buildingSurfaces, lavaTexture, pavingTexture, roadTexture, waterNormalTexture } from "./surfaces";
import { Terrain } from "./terrain";
import { terrainDetailTexture } from "./textures";
import { Weather } from "./weather";

/** Nyra's walls rise out of the ground, so they take the colour of earth and stone. */
const WARD_COLOUR = 0x9c8466;
/** Scenery uses its own random sequence, so it never changes the match itself. */
const SCENERY_SALT = 0x7ee5;

/**
 * Draws one island: sky and sun, terrain, sea (or lava), town paving and roads, buildings,
 * cover, trees, grass, weather, and Nyra's walls. It only reads the island's layout; the
 * rules would play exactly the same without it.
 */
export class IslandView {
  private readonly wardMeshes = new Map<number, THREE.Mesh>();
  private readonly wardMaterial = new THREE.MeshStandardMaterial({ color: WARD_COLOUR, roughness: 1, flatShading: true });
  private readonly scenery: Scenery;
  private readonly weather: Weather | null;
  private readonly sun: THREE.DirectionalLight;
  private readonly sky: THREE.Object3D;
  private readonly haze: THREE.Object3D;
  private readonly sunDirection: THREE.Vector3;
  private readonly waterMaps: THREE.Texture[] = [];
  private readonly shadowTexel: number;
  /** The sky drawn into a light map for reflections: a render target, freed with the match. */
  private readonly environment: THREE.WebGLRenderTarget;

  constructor(private readonly scene: THREE.Scene, island: IslandLayout, quality: QualityPreset, renderer: THREE.WebGLRenderer) {
    const def = island.def;
    const rng = createRng(def.layoutSeed ^ SCENERY_SALT);
    this.sunDirection = new THREE.Vector3().setFromSphericalCoords(
      1, THREE.MathUtils.degToRad(90 - def.sky.sunElevation), THREE.MathUtils.degToRad(def.sky.sunAzimuth));
    const sky = addSky(scene, renderer, def, this.sunDirection, quality);
    this.sun = sky.sun;
    this.sky = sky.sky;
    this.haze = sky.haze;
    this.environment = sky.environment;
    this.shadowTexel = quality.shadowMapSize > 0 ? (quality.shadowArea * 2) / quality.shadowMapSize : 1;

    const terrain = new Terrain(island);
    scene.add(terrain.mesh(quality.terrainStride, terrainDetailTexture(rng)));
    this.addSea(def, rng);
    this.addPaving(island, rng);
    this.addRoads(island.roads, terrain, def, rng);

    const surfaces = buildingSurfaces(rng);
    scene.add(new BuildingView(island, surfaces, def.windowGlow, quality.buildingShadows).group);
    scene.add(new PropsView(island.boxes, surfaces, rng).group);

    this.scenery = new Scenery(terrain, island, rng);
    this.scenery.addTrees(quality.trees);
    this.scenery.addRocks(quality.rocks);
    this.scenery.addGrass(quality.grass);
    scene.add(this.scenery.group);

    this.weather = def.weather === "none" ? null : new Weather(def.weather, quality.weather, rng);
    if (this.weather) scene.add(this.weather.points);
  }

  /**
   * Frees what the scene walk can't reach: the sky map's render target (the scene only holds
   * its texture) and the ward material when no ward is standing.
   */
  dispose(): void {
    this.environment.dispose();
    this.wardMaterial.dispose();
  }

  /** Moves what moves on its own (wind, water, weather) and keeps the sun's shadows near you. */
  animate(frameTime: number, camera: THREE.Vector3, focus: THREE.Vector3): void {
    this.sky.position.copy(camera);
    this.haze.position.copy(camera);
    this.scenery.animate(frameTime, camera);
    this.weather?.animate(frameTime, camera);
    for (const map of this.waterMaps) map.offset.x += SCENERY.waterFlow * frameTime;
    // The shadow box follows the player, snapped to whole shadow-map texels so the edges
    // of shadows don't shimmer as you walk.
    const snap = this.shadowTexel;
    const x = Math.round(focus.x / snap) * snap;
    const z = Math.round(focus.z / snap) * snap;
    this.sun.target.position.set(x, focus.y, z);
    this.sun.position.copy(this.sunDirection).multiplyScalar(SKY_SHADER.sunDistance).add(this.sun.target.position);
    this.sun.target.updateMatrixWorld();
  }

  /** Matches the wall meshes to the rules' walls, rising and sinking with their life. */
  syncWards(wards: readonly Ward[]): void {
    const alive = new Set<number>();
    for (const ward of wards) {
      alive.add(ward.id);
      let mesh = this.wardMeshes.get(ward.id);
      if (!mesh) {
        mesh = this.wardMesh(ward.spec);
        this.wardMeshes.set(ward.id, mesh);
      }
      const age = C.WALL_LIFETIME - ward.life;
      mesh.scale.y = Math.max(0.05, Math.min(1, age / C.WALL_RISE_TIME, ward.life / C.WALL_SINK_TIME));
      mesh.position.y = ward.spec.y + (ward.spec.height * mesh.scale.y) / 2;
    }
    for (const [id, mesh] of this.wardMeshes) {
      if (alive.has(id)) continue;
      this.scene.remove(mesh);
      mesh.geometry.dispose();
      this.wardMeshes.delete(id);
    }
  }

  private wardMesh(box: BoxSpec): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(box.halfWidth * 2, box.height, box.halfDepth * 2), this.wardMaterial);
    mesh.position.set(box.x, box.y + box.height / 2, box.z);
    mesh.rotation.y = box.angle;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    return mesh;
  }

  /** The sea all round, with drifting ripples; on a volcanic island, a sea of lava. */
  private addSea(def: MapDef, rng: Rng): void {
    const size = SCENERY.seaSize;
    const geometry = new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2);
    const repeat = size / SCENERY.waterTile;
    let material: THREE.MeshStandardMaterial;
    if (def.water.glow > 0) {
      const lava = lavaTexture(rng);
      lava.repeat.set(repeat / 2, repeat / 2);
      material = new THREE.MeshStandardMaterial({
        map: lava, emissiveMap: lava, emissive: 0xffffff, emissiveIntensity: def.water.glow, roughness: 0.8,
      });
      this.waterMaps.push(lava);
    } else {
      const normals = waterNormalTexture(rng);
      normals.repeat.set(repeat, repeat);
      material = new THREE.MeshStandardMaterial({
        color: def.water.colour, roughness: 0.12, metalness: 0.15, normalMap: normals,
        normalScale: new THREE.Vector2(0.35, 0.35), transparent: def.water.opacity < 1, opacity: def.water.opacity,
      });
      this.waterMaps.push(normals);
    }
    const water = new THREE.Mesh(geometry, material);
    water.position.y = ISLAND.waterLevel;
    water.receiveShadow = true;
    this.scene.add(water);
  }

  /** Each town's flat ground, paved: a disc whose edge fades into the land around it. */
  private addPaving(island: IslandLayout, rng: Rng): void {
    const fade = edgeFadeTexture();
    for (const town of island.towns) {
      const radius = town.def.radius * (town.def.layout === "grid" ? 1 : 0.85);
      const map = pavingTexture(rng, town.def.paving);
      map.repeat.set((radius * 2) / SCENERY.pavingTile, (radius * 2) / SCENERY.pavingTile);
      const disc = new THREE.Mesh(
        new THREE.CircleGeometry(radius, 64).rotateX(-Math.PI / 2),
        new THREE.MeshStandardMaterial({
          map, alphaMap: fade, transparent: true, roughness: 0.9, depthWrite: false,
          polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
        }),
      );
      disc.position.set(town.def.x, town.height + SCENERY.pavingLift, town.def.z);
      disc.receiveShadow = true;
      disc.renderOrder = -1;
      this.scene.add(disc);
    }
  }

  /** Streets and country roads as ribbons laid over the ground. */
  private addRoads(roads: readonly RoadSegment[], terrain: Terrain, def: MapDef, rng: Rng): void {
    // Modern islands have tarmac between towns; the rest have dirt tracks.
    const tarmacCountry = def.id === "verge" || def.id === "frostmere";
    const groups = { tarmac: [] as THREE.BufferGeometry[], dirt: [] as THREE.BufferGeometry[] };
    for (const road of roads) {
      const dirt = !road.street && !tarmacCountry;
      (dirt ? groups.dirt : groups.tarmac).push(roadRibbon(road, terrain));
    }
    for (const [kind, parts] of Object.entries(groups)) {
      if (parts.length === 0) continue;
      const geometry = mergeGeometries(parts);
      if (!geometry) continue;
      const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
        map: roadTexture(rng, kind === "dirt"), roughness: 0.95,
        polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
      }));
      mesh.receiveShadow = true;
      this.scene.add(mesh);
    }
  }
}

/** One road as a strip of quads following the ground, with v running along it. */
function roadRibbon(road: RoadSegment, terrain: Terrain): THREE.BufferGeometry {
  const dx = road.x1 - road.x0;
  const dz = road.z1 - road.z0;
  const length = Math.hypot(dx, dz);
  const steps = Math.max(1, Math.ceil(length / SCENERY.roadStep));
  // Across the road: perpendicular to its direction.
  const ax = (-dz / length) * (road.width / 2);
  const az = (dx / length) * (road.width / 2);
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const cx = road.x0 + dx * t;
    const cz = road.z0 + dz * t;
    for (const side of [-1, 1]) {
      const x = cx + ax * side;
      const z = cz + az * side;
      positions.push(x, terrain.height(x, z) + SCENERY.roadLift, z);
      uvs.push(side < 0 ? 0 : 1, (length * t) / (road.width * 2));
    }
    if (i > 0) {
      const a = (i - 1) * 2;
      // Wound so the top faces up: (across) × (along) points up.
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** White in the middle fading to black at the rim: an alpha map for soft-edged discs. */
function edgeFadeTexture(): THREE.CanvasTexture {
  const size = 256;
  const element = document.createElement("canvas");
  element.width = element.height = size;
  const ctx = element.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D isn't available");
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, "#fff");
  g.addColorStop(0.86, "#fff");
  g.addColorStop(1, "#000");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(element);
}

/**
 * Sky, sun and image-based light. The sky shader is also rendered once into an environment
 * map, so every surface picks up the sky's colour in its reflections and shading.
 */
function addSky(scene: THREE.Scene, renderer: THREE.WebGLRenderer, def: MapDef, sunDirection: THREE.Vector3,
  quality: QualityPreset): { sun: THREE.DirectionalLight; sky: THREE.Object3D; haze: THREE.Object3D;
  environment: THREE.WebGLRenderTarget; } {
  // The sky and the haze below the horizon follow the camera and are drawn first, without
  // writing depth, so they sit behind everything. From the dropship, high up, you see far
  // below the horizon: there the haze, in the fog's colour, meets the fully fogged sea, so
  // there is no hard line where the sea ends.
  const sky = new Sky();
  sky.scale.setScalar(CAMERA.far * 0.9);
  sky.renderOrder = -2;
  const haze = new THREE.Mesh(
    new THREE.SphereGeometry(CAMERA.far * 0.5, 32, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: def.sky.fogColour, side: THREE.BackSide, depthWrite: false, fog: false }),
  );
  haze.renderOrder = -1;
  scene.add(haze);
  const uniforms = sky.material.uniforms;
  uniforms.turbidity!.value = def.sky.turbidity;
  uniforms.rayleigh!.value = def.sky.rayleigh;
  uniforms.mieCoefficient!.value = SKY_SHADER.mieCoefficient;
  uniforms.mieDirectionalG!.value = SKY_SHADER.mieDirectionalG;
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
  scene.environmentIntensity = def.sky.environmentIntensity;
  pmrem.dispose();
  skyCopy.material.dispose();
  skyCopy.geometry.dispose();

  scene.fog = new THREE.FogExp2(def.sky.fogColour, def.sky.fogDensity);
  scene.add(new THREE.HemisphereLight(def.sky.hemisphereSky, def.sky.hemisphereGround, def.sky.hemisphereIntensity));
  const sun = new THREE.DirectionalLight(def.sky.sunColour, def.sky.sunIntensity);
  if (quality.shadowMapSize > 0) {
    sun.castShadow = true;
    sun.shadow.mapSize.set(quality.shadowMapSize, quality.shadowMapSize);
    const area = quality.shadowArea;
    Object.assign(sun.shadow.camera, {
      left: -area, right: area, top: area, bottom: -area, near: 1, far: SKY_SHADER.sunDistance * 2,
    });
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.04;
  }
  scene.add(sun, sun.target);
  return { sun, sky, haze, environment };
}
