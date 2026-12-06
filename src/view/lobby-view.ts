import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { LOBBY } from "../config";
import type { CharacterDef } from "../characters";
import { createRng } from "../sim/rng";
import { Body, type BodyModel } from "./body-model";
import { verticalFadeTexture } from "./surfaces";
import type { QualityPreset } from "./quality";
import type { WeaponId } from "../weapons";

/**
 * The lobby: the fighters stand on lit platforms in a hangar, on a turntable. The chosen one
 * stands at the front under a spotlight, holding the gun you picked; the turntable swings round
 * when you pick another. Glowing edges get a bloom pass on Medium and High.
 *
 * Lighting is a photographer's set-up: a soft environment for reflections and fill (three.js's
 * RoomEnvironment, built in code), a warm key light from the front, and red rim lights from
 * behind. The rims are directional lights, not point lights: a point light near a glossy floor
 * paints a bright hotspot on it, which was the pink glow on the old floor.
 */

interface Stand {
  readonly def: CharacterDef;
  /** The gun in their hands now. */
  weapon: WeaponId;
  readonly group: THREE.Group;
  readonly body: Body | null;
  readonly ring: THREE.MeshBasicMaterial;
  /** What a click can land on to pick this fighter. */
  readonly hitArea: THREE.Mesh;
}

const RED = 0xe0243a;
const still = new THREE.Vector3();

export class LobbyView {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(LOBBY.fov, 1, 0.1, 200);
  private readonly stands: Stand[];
  private readonly composer: EffectComposer | null;
  private readonly bloom: UnrealBloomPass | null;
  private readonly sparks: THREE.Points;
  private readonly spot: THREE.SpotLight;
  private readonly environment: THREE.Texture;
  private readonly raycaster = new THREE.Raycaster();
  /** The turntable's angle now, and where it is heading. */
  private turn = 0;
  private turnTarget = 0;
  private selected = 0;
  private time = 0;
  /** How far the front fighter turns side-on to show off the gun (0 facing you, 1 side-on). */
  private profile = 0;
  private profileTarget = 0;
  private portrait = false;

  constructor(private readonly renderer: THREE.WebGLRenderer, fighters: readonly CharacterDef[],
    bodies: ReadonlyMap<string, BodyModel>, quality: QualityPreset) {
    const { scene } = this;
    scene.background = new THREE.Color(LOBBY.background);
    scene.fog = new THREE.Fog(LOBBY.background, LOBBY.fogNear, LOBBY.fogFar);
    // Soft studio light from every side, and something for metal and glass to reflect.
    const pmrem = new THREE.PMREMGenerator(renderer);
    this.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    scene.environment = this.environment;
    scene.environmentIntensity = LOBBY.environment;
    scene.add(new THREE.HemisphereLight(0xffe6ea, 0x2a0c12, LOBBY.ambient));
    const key = new THREE.DirectionalLight(0xfff0e6, LOBBY.keyLight);
    key.position.set(3, 6, 6);
    scene.add(key);
    for (const side of [-1, 1]) {
      // Red rim lights from behind, so every fighter has a red edge.
      const rim = new THREE.DirectionalLight(RED, LOBBY.rimLight);
      rim.position.set(side * 4, 3, -6);
      scene.add(rim);
    }
    this.spot = new THREE.SpotLight(0xfff2ea, LOBBY.spotLight, 20, 0.45, 0.6, 1.2);
    this.spot.position.set(0, 7.5, 2.5);
    this.spot.target.position.set(0, 0.8, 0);
    if (quality.shadowMapSize > 0) {
      this.spot.castShadow = true;
      this.spot.shadow.mapSize.set(1024, 1024);
      this.spot.shadow.bias = -0.0005;
    }
    scene.add(this.spot, this.spot.target);

    this.addFloor();
    this.addBackdrop();
    this.stands = fighters.map((def) => this.addStand(def, bodies.get(def.model) ?? null));
    this.sparks = this.addSparks();

    if (quality.shadowMapSize > 0) {
      this.composer = new EffectComposer(renderer);
      this.composer.addPass(new RenderPass(scene, this.camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), LOBBY.bloomStrength, LOBBY.bloomRadius, LOBBY.bloomThreshold);
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
    } else {
      this.composer = null;
      this.bloom = null;
    }
    this.resize();
    this.select(0, true);
  }

  /** Swings the turntable so fighter `index` is at the front. */
  select(index: number, instantly = false): void {
    const count = this.stands.length;
    // Turn the short way round from where the turntable is heading now.
    const step = (Math.PI * 2) / count;
    const want = -index * step;
    const diff = Math.atan2(Math.sin(want - this.turnTarget), Math.cos(want - this.turnTarget));
    this.turnTarget += diff;
    if (instantly) this.turn = this.turnTarget;
    this.selected = index;
  }

  /** Turns the front fighter side-on (while you choose a gun), or back to face you. */
  showGun(on: boolean): void {
    this.profileTarget = on ? 1 : 0;
  }

  /** Puts a gun in fighter `index`'s hands. */
  arm(index: number, weapon: WeaponId): void {
    const stand = this.stands[index];
    if (stand && stand.weapon !== weapon) {
      stand.body?.setWeapon(weapon);
      stand.weapon = weapon;
    }
  }

  /** The fighter under a point on the screen (-1 to 1 each way), or -1. */
  pick(x: number, y: number): number {
    this.raycaster.setFromCamera(new THREE.Vector2(x, y), this.camera);
    const hit = this.raycaster.intersectObjects(this.stands.map((s) => s.hitArea), false)[0];
    return hit ? this.stands.findIndex((s) => s.hitArea === hit.object) : -1;
  }

  resize(): void {
    const size = this.renderer.getSize(new THREE.Vector2());
    this.camera.aspect = size.x / Math.max(size.y, 1);
    // Upright phone: the fighter stands centred in the gap between the panels. Otherwise
    // step back on narrow screens so the fighter still fits beside the info panel.
    this.portrait = this.camera.aspect < 1;
    if (this.portrait) this.camera.position.set(0, LOBBY.cameraHeight, LOBBY.portraitDistance);
    else this.camera.position.set(LOBBY.cameraX, LOBBY.cameraHeight, LOBBY.cameraDistance / Math.min(1, this.camera.aspect / 1.2));
    this.camera.updateProjectionMatrix();
    const pixels = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.composer?.setSize(size.x, size.y);
    this.composer?.setPixelRatio(this.renderer.getPixelRatio());
    this.bloom?.resolution.set(pixels.x / 2, pixels.y / 2);
  }

  render(frameTime: number): void {
    this.time += frameTime;
    this.turn += (this.turnTarget - this.turn) * Math.min(1, frameTime * LOBBY.turnSpeed);
    const count = this.stands.length;
    this.profile += (this.profileTarget - this.profile) * Math.min(1, frameTime * 4);
    this.stands.forEach((stand, i) => {
      const angle = this.turn + (i * Math.PI * 2) / count;
      stand.group.position.set(Math.sin(angle) * LOBBY.ringRadius, 0, Math.cos(angle) * LOBBY.ringRadius - LOBBY.ringRadius);
      const front = i === this.selected;
      // Face the camera, with a slow sway for the one in front.
      const toCamera = Math.atan2(this.camera.position.x - stand.group.position.x, this.camera.position.z - stand.group.position.z);
      const sway = Math.sin(this.time * 0.6) * 0.35 * (1 - this.profile * 0.7);
      stand.group.rotation.y = toCamera + (front ? sway - 0.25 + this.profile * LOBBY.gunProfileTurn : 0);
      stand.ring.opacity += ((front ? 1 : 0.35) - stand.ring.opacity) * Math.min(1, frameTime * 6);
      stand.body?.pose({ moved: still, frameTime, maxSpeed: stand.def.speed, airborne: false, verticalSpeed: 0, aimPitch: -0.25, sky: null });
    });
    // Sparks drift up and start again at the floor.
    const position = this.sparks.geometry.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < position.count; i++) {
      const y = position.getY(i) + frameTime * (0.25 + (i % 7) * 0.06);
      position.setY(i, y > LOBBY.sparkHeight ? 0 : y);
    }
    position.needsUpdate = true;
    // A slow drift of the camera, so the room feels alive.
    this.camera.lookAt(Math.sin(this.time * 0.15) * 0.15, this.portrait ? LOBBY.portraitLookHeight : LOBBY.lookHeight, 0);
    if (this.composer) this.composer.render(frameTime);
    else this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.scene.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.Points) {
        object.geometry.dispose();
        const materials: THREE.Material[] = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of materials) material.dispose();
      }
    });
    this.composer?.dispose();
    this.environment.dispose();
  }

  /** A dark polished floor with a red grid etched into it. */
  private addFloor(): void {
    const size = 512;
    const element = document.createElement("canvas");
    element.width = element.height = size;
    const ctx = element.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D isn't available");
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = "#ff2a40";
    ctx.lineWidth = 3;
    ctx.strokeRect(0, 0, size, size);
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.45;
    for (const at of [size / 4, size / 2, (size * 3) / 4]) {
      ctx.beginPath();
      ctx.moveTo(at, 0);
      ctx.lineTo(at, size);
      ctx.moveTo(0, at);
      ctx.lineTo(size, at);
      ctx.stroke();
    }
    const grid = new THREE.CanvasTexture(element);
    grid.wrapS = grid.wrapT = THREE.RepeatWrapping;
    grid.repeat.set(LOBBY.floorSize / LOBBY.gridCell, LOBBY.floorSize / LOBBY.gridCell);
    grid.anisotropy = 8;
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(LOBBY.floorSize, LOBBY.floorSize).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({
        color: LOBBY.floor, roughness: 0.78, metalness: 0.15, emissive: RED, emissiveMap: grid, emissiveIntensity: LOBBY.gridGlow,
      }),
    );
    floor.receiveShadow = true;
    this.scene.add(floor);
  }

  /** The hangar behind the stage: tall panels with red light strips, and a hexagonal gate. */
  private addBackdrop(): void {
    const panel = new THREE.MeshStandardMaterial({ color: LOBBY.panel, roughness: 0.5, metalness: 0.45 });
    const strip = new THREE.MeshBasicMaterial({ color: RED });
    const back = -LOBBY.ringRadius * 2 - 6;
    // A wall of red light behind the panels, brightest at the floor, so the room glows warm.
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(60, 18), new THREE.MeshBasicMaterial({
      color: LOBBY.backGlow, alphaMap: verticalFadeTexture(0.0), transparent: true, depthWrite: false, fog: false,
    }));
    glow.position.set(0, 9, back - 1.2);
    this.scene.add(glow);
    for (let i = -6; i <= 6; i++) {
      const x = i * 3.4;
      const z = back + Math.abs(i) * 0.9;
      const wall = new THREE.Mesh(new THREE.BoxGeometry(3.2, 14, 0.4), panel);
      wall.position.set(x, 7, z);
      wall.rotation.y = -i * 0.08;
      const light = new THREE.Mesh(new THREE.BoxGeometry(0.08, 9 - (Math.abs(i) % 3) * 2, 0.05), strip);
      light.position.set(x + 1.45, 6, z + 0.23);
      light.rotation.y = wall.rotation.y;
      this.scene.add(wall, light);
    }
    const gate = new THREE.Mesh(new THREE.TorusGeometry(5.4, 0.07, 6, 6), strip);
    gate.position.set(0, 5.6, back + 0.6);
    gate.rotation.z = Math.PI / 6;
    const inner = new THREE.Mesh(new THREE.TorusGeometry(4.9, 0.025, 6, 6), strip);
    inner.position.copy(gate.position);
    inner.rotation.z = Math.PI / 6;
    this.scene.add(gate, inner);
    // A light rail along the floor's edge in front of the panels.
    const rail = new THREE.Mesh(new THREE.BoxGeometry(46, 0.05, 0.08), strip);
    rail.position.set(0, 0.03, back + 2);
    this.scene.add(rail);
  }

  private addStand(def: CharacterDef, model: BodyModel | null): Stand {
    const group = new THREE.Group();
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(LOBBY.platformRadius, LOBBY.platformRadius * 1.08, 0.3, 6),
      new THREE.MeshStandardMaterial({ color: 0x1a1517, roughness: 0.35, metalness: 0.85 }),
    );
    base.position.y = 0.15;
    base.receiveShadow = true;
    base.castShadow = true;
    const ringMaterial = new THREE.MeshBasicMaterial({ color: RED, transparent: true, opacity: 0.35 });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(LOBBY.platformRadius * 0.98, 0.035, 4, 6), ringMaterial);
    ring.rotation.x = Math.PI / 2;
    ring.rotation.z = Math.PI / 6;
    ring.position.y = 0.31;
    const hitArea = new THREE.Mesh(new THREE.CylinderGeometry(LOBBY.platformRadius, LOBBY.platformRadius, 2.4, 8),
      new THREE.MeshBasicMaterial({ visible: false }));
    hitArea.position.y = 1.2;
    group.add(base, ring, hitArea);

    let body: Body | null = null;
    if (model) {
      body = new Body(model, def, def.weapon);
      body.mesh.position.y = 0.3;
      body.mesh.castShadow = true;
      group.add(body.mesh);
    } else {
      // Simple shapes when the body model isn't there (it is not in the public repository).
      const suit = new THREE.MeshStandardMaterial({ color: def.color, roughness: 0.6 });
      const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 0.8, 4, 12), suit);
      torso.position.y = 1.2;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.28, 16, 12), new THREE.MeshStandardMaterial({ color: def.accent }));
      head.position.y = 1.95;
      torso.castShadow = head.castShadow = true;
      group.add(torso, head);
    }
    this.scene.add(group);
    return { def, weapon: def.weapon, group, body, ring: ringMaterial, hitArea };
  }

  private addSparks(): THREE.Points {
    const rng = createRng(0x10bb);
    const count = LOBBY.sparks;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (rng() - 0.5) * 24;
      positions[i * 3 + 1] = rng() * LOBBY.sparkHeight;
      positions[i * 3 + 2] = -rng() * LOBBY.ringRadius * 2.5 + 2;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const sparks = new THREE.Points(geometry, new THREE.PointsMaterial({
      color: 0xff4050, size: 0.05, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    sparks.frustumCulled = false;
    this.scene.add(sparks);
    return sparks;
  }
}

