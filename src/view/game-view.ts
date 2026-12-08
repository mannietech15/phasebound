import * as THREE from "three";
import { DROP_VIEW, EFFECTS, NOVA_RADIUS } from "../config";
import type { Bullet, Game, GameEvent } from "../sim/game";
import type { BodyModel } from "./body-model";
import { Effects } from "./effects";
import { FighterView } from "./fighter-view";
import { IslandView } from "./island-view";
import type { QualityPreset } from "./quality";
import { SkyView } from "./sky-view";
import { VehicleView } from "./vehicle-view";
import { ZoneView } from "./zone-view";

/** How one bullet is drawn: a glowing tracer streak, or (for fire fighters) a fireball. */
interface BulletLook {
  readonly object: THREE.Object3D;
  /** Where the bullet was first drawn, so the streak never reaches back behind the gun. */
  readonly origin: THREE.Vector3;
  readonly fireball: boolean;
}

const UNIT_Z = new THREE.Vector3(0, 0, 1);
const direction = new THREE.Vector3();
const muzzle = new THREE.Vector3();

/**
 * Everything drawn for one match. It reads the rules' state and never changes it: the
 * rules would play out exactly the same with no view at all (that's what `npm run sim` does).
 */
export class GameView {
  readonly scene = new THREE.Scene();
  private readonly island: IslandView;
  private readonly zone: ZoneView;
  private readonly fighters: FighterView[];
  private readonly effects = new Effects();
  private readonly bullets = new Map<number, BulletLook>();
  /** Tracer geometry: a thin box one metre long, from z = -1 to 0, stretched per bullet. */
  private readonly tracerGeometry = new THREE.BoxGeometry(1, 1, 1).translate(0, 0, -0.5);
  private readonly tracerCore = new THREE.MeshBasicMaterial({
    color: 0xfff6d8, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
  });
  private readonly tracerGlows = new Map<number, THREE.MeshBasicMaterial>();
  private readonly fireballMaterial = new THREE.MeshBasicMaterial({
    color: 0xffb048, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
  });
  private readonly fireballGeometry = new THREE.IcosahedronGeometry(1, 2);
  private readonly sky: SkyView;
  private readonly vehicles: VehicleView;
  /** The island's own fog, which thins as the camera climbs. */
  private readonly fogDensity: number;

  constructor(private readonly game: Game, quality: QualityPreset, bodies: ReadonlyMap<string, BodyModel>,
    renderer: THREE.WebGLRenderer) {
    this.island = new IslandView(this.scene, game.island, quality, renderer);
    this.zone = new ZoneView(this.scene, game.zone);
    this.fighters = game.fighters.map((fighter) => {
      const view = new FighterView(fighter, bodies.get(fighter.def.model) ?? null);
      this.scene.add(view.group);
      this.tracerGlows.set(fighter.id, new THREE.MeshBasicMaterial({
        color: fighter.def.accent, blending: THREE.AdditiveBlending, transparent: true, opacity: 0.35, depthWrite: false,
      }));
      return view;
    });
    this.vehicles = new VehicleView(game.vehicles.list);
    this.scene.add(this.vehicles.group);
    this.scene.add(this.effects.group);
    this.sky = new SkyView(game, quality);
    this.scene.add(this.sky.group);
    this.fogDensity = game.island.def.sky.fogDensity;
    this.setViewport(renderer.domElement.height, 70);
    game.onEvent = (event) => this.onEvent(event);
  }

  /** Keeps particle sizes in metres when the window or field of view changes. */
  setViewport(heightPixels: number, fovDegrees: number): void {
    this.effects.setViewport(heightPixels, fovDegrees);
  }

  /** Where the dropship is drawn this frame, or null when the match has no flight. */
  shipPosition(alpha: number, out: THREE.Vector3): THREE.Vector3 | null {
    return this.sky.shipPosition(alpha, out);
  }

  /** The living enemies' aim boxes: what the crosshair can land on besides the world. */
  enemyAimTargets(): THREE.Object3D[] {
    return this.fighters.filter((v) => !v.fighter.isPlayer && v.fighter.alive).map((v) => v.aimProxy);
  }

  /**
   * Brings every mesh up to date. `alpha` (0 to 1) is how far real time is between the last
   * two simulation steps; `frameTime` is the real seconds since the last frame.
   */
  sync(alpha: number, frameTime: number, camera: THREE.PerspectiveCamera): void {
    for (const view of this.fighters) {
      view.sync(alpha, frameTime, camera);
      const f = view.fighter;
      if (f.alive && f.healTimeLeft > 0) this.effects.healAura(view.group.position, frameTime, f.def.color);
    }
    this.vehicles.sync(alpha);
    this.zone.sync(camera.position.y);
    const player = this.fighters[this.game.player.id]?.group.position ?? camera.position;
    this.sky.update(alpha, frameTime, camera.position, player);
    // Seen from the sky the island is hundreds of metres away, so the fog thins up there.
    if (this.scene.fog instanceof THREE.FogExp2) {
      const low = THREE.MathUtils.smoothstep(camera.position.y, DROP_VIEW.fullFogBelow, DROP_VIEW.clearAbove);
      this.scene.fog.density = this.fogDensity * THREE.MathUtils.lerp(1, DROP_VIEW.highFog, low);
    }
    this.island.syncWards(this.game.wards);
    this.island.animate(frameTime, camera.position, player);
    this.syncBullets(alpha, frameTime);
    this.effects.update(frameTime);
  }

  /** Frees GPU memory held by this match's meshes and materials. */
  dispose(): void {
    this.game.onEvent = null;
    this.sky.dispose();
    this.vehicles.dispose();
    disposeObject(this.scene);
    this.effects.dispose();
    this.tracerGeometry.dispose();
    this.tracerCore.dispose();
    this.fireballMaterial.dispose();
    this.fireballGeometry.dispose();
    for (const material of this.tracerGlows.values()) material.dispose();
  }

  private createBulletLook(bullet: Bullet): BulletLook {
    const fireball = bullet.owner.def.bullets === "fireball";
    let object: THREE.Object3D;
    if (fireball) {
      object = new THREE.Mesh(this.fireballGeometry, this.fireballMaterial);
      object.scale.setScalar(EFFECTS.fireballSize * 0.35);
    } else {
      const tracer = new THREE.Group();
      const core = new THREE.Mesh(this.tracerGeometry, this.tracerCore);
      core.scale.set(EFFECTS.tracerWidth, EFFECTS.tracerWidth, 1);
      const glow = new THREE.Mesh(this.tracerGeometry, this.tracerGlows.get(bullet.owner.id));
      glow.scale.set(EFFECTS.tracerGlowWidth, EFFECTS.tracerGlowWidth, 1);
      tracer.add(glow, core);
      object = tracer;
    }
    object.userData.sharedGeometry = true;
    for (const child of object.children) child.userData.sharedGeometry = true;
    this.scene.add(object);
    return { object, origin: bullet.previousPosition.clone(), fireball };
  }

  private syncBullets(alpha: number, frameTime: number): void {
    const alive = new Set<number>();
    for (const bullet of this.game.bullets) {
      alive.add(bullet.id);
      let look = this.bullets.get(bullet.id);
      if (!look) {
        look = this.createBulletLook(bullet);
        this.bullets.set(bullet.id, look);
      }
      const { object } = look;
      object.position.lerpVectors(bullet.previousPosition, bullet.position, alpha);
      direction.copy(bullet.velocity).normalize();
      if (look.fireball) {
        // A flickering ball of flame with a burning trail.
        object.scale.setScalar(EFFECTS.fireballSize * (0.3 + Math.random() * 0.08));
        this.effects.fireballTrail(object.position, bullet.velocity, frameTime);
      } else {
        object.quaternion.setFromUnitVectors(UNIT_Z, direction);
        const travelled = object.position.distanceTo(look.origin);
        object.scale.z = Math.max(0.01, Math.min(EFFECTS.tracerLength, travelled));
      }
    }
    for (const [id, look] of this.bullets) {
      if (alive.has(id)) continue;
      this.scene.remove(look.object);
      this.bullets.delete(id);
    }
  }

  private onEvent(event: GameEvent): void {
    switch (event.kind) {
      case "shot": {
        const view = this.fighters[event.fighter.id];
        view?.fired();
        const from = view?.muzzle(muzzle) ?? event.from;
        this.effects.muzzleFlash(from, event.direction, event.fighter.def.bullets === "fireball");
        break;
      }
      case "hit":
        this.effects.hit(event.at, event.target.def.color, event.zone === "head");
        break;
      case "impact":
        this.effects.impact(event.at);
        break;
      case "hurt":
        this.fighters[event.target.id]?.flash();
        break;
      case "dash":
        this.effects.dash(event.from, event.fighter.def.color);
        break;
      case "nova":
        this.effects.explosion(event.at, NOVA_RADIUS);
        break;
      case "heal":
        break; // drawn every frame while it lasts, in sync()
      case "carHit":
        this.effects.hit(event.at, event.target.def.color, false);
        this.fighters[event.target.id]?.flash();
        break;
      case "crash":
        this.effects.impact(event.at);
        break;
    }
  }
}

function disposeObject(root: THREE.Object3D): void {
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh || object instanceof THREE.Line)) return;
    if (object.userData.sharedGeometry !== true) object.geometry.dispose();
    const materials: THREE.Material[] = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) material.dispose();
  });
}
