import * as THREE from "three";
import { NOVA_RADIUS } from "../config";
import type { Game, GameEvent } from "../sim/game";
import { ArenaView } from "./arena-view";
import { dashGhost, hitSpark, novaRing, type Effect } from "./effects";
import type { BodyModel } from "./body-model";
import { FighterView } from "./fighter-view";
import type { QualityPreset } from "./quality";
import { ZoneView } from "./zone-view";

/**
 * Everything drawn for one match. It reads the rules' state and never changes it: the
 * rules would play out exactly the same with no view at all (that's what `npm run sim` does).
 */
export class GameView {
  readonly scene = new THREE.Scene();
  private readonly arena: ArenaView;
  private readonly zone: ZoneView;
  private readonly fighters: FighterView[];
  private readonly effects: Effect[] = [];
  private readonly bullets = new Map<number, THREE.Mesh>();
  private readonly bulletGeometry = new THREE.SphereGeometry(0.09, 6, 4);
  private readonly bulletMaterials = new Map<number, THREE.MeshBasicMaterial>();

  constructor(private readonly game: Game, quality: QualityPreset, bodies: ReadonlyMap<string, BodyModel>,
    renderer: THREE.WebGLRenderer) {
    this.arena = new ArenaView(this.scene, game.arena, game.seed, quality, renderer);
    this.zone = new ZoneView(this.scene, game.zone);
    this.fighters = game.fighters.map((fighter) => {
      const view = new FighterView(fighter, bodies.get(fighter.def.model) ?? null);
      this.scene.add(view.group);
      this.bulletMaterials.set(fighter.id, new THREE.MeshBasicMaterial({ color: fighter.def.accent }));
      return view;
    });
    game.onEvent = (event) => this.onEvent(event);
  }

  /** What the player's crosshair ray can land on: cover, the ground, and living enemies. */
  aimTargets(): THREE.Object3D[] {
    const enemies = this.fighters.filter((v) => !v.fighter.isPlayer && v.fighter.alive).map((v) => v.aimProxy);
    return [...this.arena.solidMeshes, ...enemies];
  }

  /**
   * Brings every mesh up to date. `alpha` (0 to 1) is how far real time is between the last
   * two simulation steps; `frameTime` is the real seconds since the last frame.
   */
  sync(alpha: number, frameTime: number, camera: THREE.Camera): void {
    for (const view of this.fighters) view.sync(alpha, frameTime, camera);
    this.zone.sync();
    this.arena.syncWards(this.game.wards);
    this.arena.animate(frameTime);
    this.syncBullets(alpha);
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const effect = this.effects[i]!;
      if (!effect.update(frameTime)) {
        this.scene.remove(effect.object);
        disposeObject(effect.object);
        this.effects.splice(i, 1);
      }
    }
  }

  /** Frees GPU memory held by this match's meshes and materials. */
  dispose(): void {
    this.game.onEvent = null;
    disposeObject(this.scene);
    this.bulletGeometry.dispose();
    for (const material of this.bulletMaterials.values()) material.dispose();
  }

  private syncBullets(alpha: number): void {
    const alive = new Set<number>();
    for (const bullet of this.game.bullets) {
      alive.add(bullet.id);
      let mesh = this.bullets.get(bullet.id);
      if (!mesh) {
        mesh = new THREE.Mesh(this.bulletGeometry, this.bulletMaterials.get(bullet.owner.id));
        this.bullets.set(bullet.id, mesh);
        this.scene.add(mesh);
      }
      mesh.position.lerpVectors(bullet.previousPosition, bullet.position, alpha);
    }
    for (const [id, mesh] of this.bullets) {
      if (alive.has(id)) continue;
      this.scene.remove(mesh);
      this.bullets.delete(id);
    }
  }

  private onEvent(event: GameEvent): void {
    switch (event.kind) {
      case "hit":
        this.addEffect(hitSpark(event.at, event.zone === "head" ? 0xf2c14e : 0xffffff));
        break;
      case "impact":
        this.addEffect(hitSpark(event.at, 0xd8c7a6));
        break;
      case "hurt":
        this.fighters[event.target.id]?.flash();
        break;
      case "dash":
        this.addEffect(dashGhost(event.from, event.fighter.def.color));
        break;
      case "nova":
        this.addEffect(novaRing(event.at, NOVA_RADIUS));
        break;
    }
  }

  private addEffect(effect: Effect): void {
    this.scene.add(effect.object);
    this.effects.push(effect);
  }
}

/** Frees the geometry and materials of an object and everything inside it. */
function disposeObject(root: THREE.Object3D): void {
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    if (object.userData.sharedGeometry !== true) object.geometry.dispose();
    const materials: THREE.Material[] = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) material.dispose();
  });
}
