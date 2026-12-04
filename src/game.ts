import * as THREE from "three";
import { CHARACTERS, type CharacterDef } from "./characters";
import * as C from "./config";
import { dashGhost, hitSpark, novaRing, type Effect } from "./effects";
import { Fighter } from "./fighter";
import { createRng, pick, type Rng } from "./rng";
import { World, type Box } from "./world";
import { Zone } from "./zone";

interface Bullet {
  readonly position: THREE.Vector3;
  readonly velocity: THREE.Vector3;
  readonly owner: Fighter;
  life: number;
  readonly mesh: THREE.Mesh;
}

interface TimedWall {
  readonly box: Box;
  life: number;
}

export interface KillEvent {
  killer: Fighter | null;
  victim: Fighter;
  cause: string;
}

const BOT_NAMES = ["Orrin", "Tamsin", "Juno", "Bram", "Ilka", "Dax", "Mireille", "Ostap", "Wren", "Sefa"];

/** The match: every rule of the game lives here, with no input or rendering code. */
export class Game {
  readonly scene = new THREE.Scene();
  readonly world: World;
  readonly zone: Zone;
  readonly fighters: Fighter[] = [];
  readonly player: Fighter;
  readonly kills: KillEvent[] = [];
  time = 0;

  private readonly rng: Rng;
  private readonly bullets: Bullet[] = [];
  private readonly effects: Effect[] = [];
  private readonly walls: TimedWall[] = [];
  private readonly bulletGeometry = new THREE.SphereGeometry(0.09, 6, 4);
  private readonly bulletMaterials = new Map<Fighter, THREE.MeshBasicMaterial>();
  private readonly wallMaterial = new THREE.MeshStandardMaterial({ color: 0x9c8466, roughness: 1, flatShading: true });

  constructor(playerDef: CharacterDef, seed: number) {
    this.rng = createRng(seed);
    this.world = new World(this.scene, this.rng);
    this.zone = new Zone(this.scene, this.rng);

    this.player = new Fighter(playerDef, "You", true);
    const names = [...BOT_NAMES];
    const roster = [this.player];
    for (let i = 0; i < C.BOT_COUNT; i++) {
      const name = names.splice(Math.floor(this.rng() * names.length), 1)[0] ?? `Bot ${i + 1}`;
      roster.push(new Fighter(pick(this.rng, CHARACTERS), name, false));
    }
    roster.forEach((fighter, index) => {
      // Spread everyone around a circle, so nobody spawns next to an enemy.
      const angle = (index / roster.length) * Math.PI * 2 + this.rng() * 0.3;
      const spot = this.world.openPoint(this.rng, 6, Math.cos(angle) * C.SPAWN_RING, Math.sin(angle) * C.SPAWN_RING);
      fighter.position.copy(spot);
      fighter.yaw = Math.atan2(-spot.x, -spot.z); // face the centre
      this.fighters.push(fighter);
      this.scene.add(fighter.group);
      this.bulletMaterials.set(fighter, new THREE.MeshBasicMaterial({ color: fighter.def.accent }));
    });
  }

  get aliveCount(): number {
    return this.fighters.filter((f) => f.alive).length;
  }

  /** The match ends when the player dies or is the last one standing. */
  get isOver(): boolean {
    return !this.player.alive || this.aliveCount <= 1;
  }

  /** Placement: 1 for the winner. A dead player places at the number alive when they fell, plus 1. */
  placementOf(fighter: Fighter): number {
    if (fighter.alive) return this.aliveCount;
    const after = this.kills.findIndex((k) => k.victim === fighter);
    return this.fighters.length - after;
  }

  step(dt: number): void {
    this.time += dt;
    this.zone.update(dt);
    for (const fighter of this.fighters) fighter.tick(dt);
    for (const fighter of this.fighters) if (fighter.alive) this.updateFighter(fighter, dt);
    this.updateBullets(dt);
    this.updateWalls(dt);
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const effect = this.effects[i]!;
      if (!effect.update(dt)) {
        this.scene.remove(effect.object);
        this.effects.splice(i, 1);
      }
    }
  }

  private updateFighter(fighter: Fighter, dt: number): void {
    const { controls } = fighter;
    fighter.fireCooldown = Math.max(0, fighter.fireCooldown - dt);
    fighter.powerCooldown = Math.max(0, fighter.powerCooldown - dt);

    // Face the aim point.
    const aimX = controls.aimPoint.x - fighter.position.x;
    const aimZ = controls.aimPoint.z - fighter.position.z;
    if (aimX * aimX + aimZ * aimZ > 0.01) fighter.yaw = Math.atan2(aimX, aimZ);

    if (fighter.isDashing) {
      fighter.dashTimeLeft -= dt;
      const speed = C.DASH_DISTANCE / C.DASH_DURATION;
      fighter.position.x += fighter.dashDirection.x * speed * dt;
      fighter.position.z += fighter.dashDirection.y * speed * dt;
    } else {
      const move = controls.move.lengthSq() > 1 ? controls.move.clone().normalize() : controls.move;
      fighter.position.x += move.x * fighter.def.speed * dt;
      fighter.position.z += move.y * fighter.def.speed * dt;
    }
    this.world.pushOut(fighter.position, C.FIGHTER_RADIUS);
    this.separate(fighter);

    if (controls.power && fighter.powerCooldown === 0) this.usePower(fighter);
    if (controls.shoot && fighter.fireCooldown === 0 && !fighter.isDashing) this.shoot(fighter);

    if (!this.zone.contains(fighter.position.x, fighter.position.z)) {
      this.damage(fighter, this.zone.damagePerSecond * dt, null, "the zone");
    }
  }

  /** Fighters are solid to each other: push overlapping pairs apart. */
  private separate(fighter: Fighter): void {
    for (const other of this.fighters) {
      if (other === fighter || !other.alive) continue;
      const dx = fighter.position.x - other.position.x;
      const dz = fighter.position.z - other.position.z;
      const dist = Math.hypot(dx, dz);
      const min = C.FIGHTER_RADIUS * 2;
      if (dist >= min || dist < 1e-6) continue;
      fighter.position.x += (dx / dist) * (min - dist);
      fighter.position.z += (dz / dist) * (min - dist);
    }
  }

  private shoot(fighter: Fighter): void {
    fighter.fireCooldown = fighter.controlledByBot ? C.BOT_FIRE_INTERVAL : C.PLAYER_FIRE_INTERVAL;
    const start = fighter.muzzle(new THREE.Vector3());
    const direction = fighter.controls.aimPoint.clone().sub(start);
    if (direction.lengthSq() < 0.01) return;
    const mesh = new THREE.Mesh(this.bulletGeometry, this.bulletMaterials.get(fighter));
    mesh.position.copy(start);
    this.scene.add(mesh);
    this.bullets.push({
      position: start,
      velocity: direction.normalize().multiplyScalar(C.BULLET_SPEED),
      owner: fighter,
      life: C.BULLET_LIFETIME,
      mesh,
    });
  }

  private updateBullets(dt: number): void {
    const previous = new THREE.Vector3();
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const bullet = this.bullets[i]!;
      previous.copy(bullet.position);
      bullet.position.addScaledVector(bullet.velocity, dt);
      bullet.life -= dt;
      const target = this.firstFighterOnSegment(previous, bullet.position, bullet.owner);
      let done = bullet.life <= 0 || bullet.position.y <= 0;
      if (target) {
        this.damage(target, C.BULLET_DAMAGE, bullet.owner, "a shot");
        this.addEffect(hitSpark(bullet.position, 0xffffff));
        done = true;
      } else if (this.world.isSolid(bullet.position) || !this.world.lineOfSight(previous, bullet.position)) {
        this.addEffect(hitSpark(bullet.position, 0xd8c7a6));
        done = true;
      }
      bullet.mesh.position.copy(bullet.position);
      if (done) {
        this.scene.remove(bullet.mesh);
        this.bullets.splice(i, 1);
      }
    }
  }

  /** The closest fighter this frame's bullet path passes through, ignoring the shooter. */
  private firstFighterOnSegment(from: THREE.Vector3, to: THREE.Vector3, owner: Fighter): Fighter | null {
    let best: Fighter | null = null;
    let bestT = Infinity;
    const segX = to.x - from.x;
    const segZ = to.z - from.z;
    const lengthSq = segX * segX + segZ * segZ || 1e-9;
    for (const fighter of this.fighters) {
      if (fighter === owner || !fighter.alive || fighter.isDashing) continue;
      // Closest point of the segment to the fighter's vertical axis, in 2D.
      const t = THREE.MathUtils.clamp(
        ((fighter.position.x - from.x) * segX + (fighter.position.z - from.z) * segZ) / lengthSq, 0, 1);
      const x = from.x + segX * t - fighter.position.x;
      const z = from.z + segZ * t - fighter.position.z;
      const y = from.y + (to.y - from.y) * t;
      if (x * x + z * z <= C.FIGHTER_RADIUS ** 2 && y >= 0 && y <= C.FIGHTER_HEIGHT && t < bestT) {
        best = fighter;
        bestT = t;
      }
    }
    return best;
  }

  private usePower(fighter: Fighter): void {
    fighter.powerCooldown = fighter.def.power.cooldown;
    const forward = new THREE.Vector2(Math.sin(fighter.yaw), Math.cos(fighter.yaw));
    switch (fighter.def.power.kind) {
      case "dash": {
        const direction = fighter.controls.move.lengthSq() > 0.01 ? fighter.controls.move : forward;
        fighter.dashDirection.copy(direction).normalize();
        fighter.dashTimeLeft = C.DASH_DURATION;
        this.addEffect(dashGhost(fighter.position, fighter.def.color));
        break;
      }
      case "wall": {
        const x = fighter.position.x + forward.x * 2.6;
        const z = fighter.position.z + forward.y * 2.6;
        // The wall's long side runs across the aim direction (see World.addBox's angle).
        const box = this.world.addBox(x, z, C.WALL_HALF_LENGTH, 0.45, fighter.yaw, 2.6, this.wallMaterial);
        box.mesh.scale.y = 0.05;
        this.walls.push({ box, life: C.WALL_LIFETIME });
        for (const other of this.fighters) this.world.pushOut(other.position, C.FIGHTER_RADIUS);
        break;
      }
      case "nova": {
        this.addEffect(novaRing(fighter.position, C.NOVA_RADIUS));
        for (const other of this.fighters) {
          if (other === fighter || !other.alive) continue;
          const dx = other.position.x - fighter.position.x;
          const dz = other.position.z - fighter.position.z;
          const dist = Math.hypot(dx, dz);
          if (dist > C.NOVA_RADIUS) continue;
          // Full damage up close, 60% at the edge of the ring.
          const amount = C.NOVA_DAMAGE * (1 - 0.4 * (dist / C.NOVA_RADIUS));
          this.damage(other, amount, fighter, fighter.def.power.name);
          const push = C.NOVA_KNOCKBACK / Math.max(dist, 0.5);
          other.position.x += dx * push;
          other.position.z += dz * push;
          this.world.pushOut(other.position, C.FIGHTER_RADIUS);
        }
        break;
      }
    }
  }

  private updateWalls(dt: number): void {
    for (let i = this.walls.length - 1; i >= 0; i--) {
      const wall = this.walls[i]!;
      wall.life -= dt;
      const age = C.WALL_LIFETIME - wall.life;
      // Rise out of the ground in 0.15 s, and sink back in the last 0.3 s.
      wall.box.mesh.scale.y = Math.max(0.05, Math.min(1, age / 0.15, wall.life / 0.3));
      wall.box.mesh.position.y = (wall.box.height * wall.box.mesh.scale.y) / 2;
      if (wall.life <= 0) {
        this.world.removeBox(wall.box);
        this.walls.splice(i, 1);
      }
    }
  }

  damage(target: Fighter, amount: number, source: Fighter | null, cause: string): void {
    if (!target.alive || target.isDashing) return;
    target.health -= amount;
    if (source) target.flash();
    if (target.health > 0) return;
    target.health = 0;
    target.alive = false;
    if (source && source !== target) source.kills++;
    this.kills.push({ killer: source, victim: target, cause });
  }

  private addEffect(effect: Effect): void {
    this.scene.add(effect.object);
    this.effects.push(effect);
  }
}
