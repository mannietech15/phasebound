import { Vector3 } from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { characterById } from "../src/characters";
import { AIM_ASSIST } from "../src/config";
import { AimAssist } from "../src/input/aim-assist";
import { MAPS, type MapDef } from "../src/maps";
import { uprightBox } from "../src/sim/boxes";
import type { Fighter } from "../src/sim/fighter";
import { Game } from "../src/sim/game";
import { islandFor } from "../src/sim/island";
import { initPhysics, RapierPhysics } from "../src/sim/physics";
import { weaponById } from "../src/weapons";

beforeAll(async () => {
  await initPhysics();
});

const FLAT: MapDef = {
  ...MAPS[1]!,
  island: { radius: 200, coastWander: 0, beachHeight: 0, hillHeight: 0, hillScale: 100, terrace: 0, peaks: [] },
  towns: [],
  cover: { crates: 0, walls: 0, cars: 0, containers: 0 },
};

function place(game: Game, fighter: Fighter, x: number, z: number): void {
  fighter.position.set(x, 0, z);
  fighter.previousPosition.copy(fighter.position);
  game.physics.teleportFighter(fighter.body, fighter.position);
}

/** The player at the origin and one enemy `distance` metres ahead (+z); everyone else gone. */
function setUp(distance: number): { game: Game; enemy: Fighter } {
  const def = characterById("kael");
  const rifle = weaponById("talon");
  if (!def || !rifle) throw new Error("Missing test data");
  const game = new Game(def, 1, new RapierPhysics(), islandFor(FLAT), { drop: false, loadout: { weapon: rifle, power: def.power } });
  const [player, enemy, ...rest] = game.fighters;
  if (!player || !enemy) throw new Error("Match without fighters");
  for (const other of rest) other.alive = false;
  place(game, player, 0, 0);
  place(game, enemy, 0, distance);
  return { game, enemy };
}

/** A crosshair ray from behind the player towards a point. */
function rayTo(x: number, y: number, z: number): { origin: Vector3; direction: Vector3 } {
  const origin = new Vector3(0, 1.7, -5);
  return { origin, direction: new Vector3(x, y, z).sub(origin).normalize() };
}

describe("lock-on aim assist", () => {
  it("locks onto an enemy when the crosshair is just off them, and aims the shot at them", () => {
    const { game, enemy } = setUp(20);
    const { origin, direction } = rayTo(0.6, 1.15, 20); // 0.6 m to the side of the chest
    const lock = new AimAssist().find(game, origin, direction, false);
    expect(lock?.enemy).toBe(enemy);
    expect(lock?.aim.x).toBeCloseTo(0, 5);
    expect(lock?.aim.y).toBeCloseTo(AIM_ASSIST.chestHeight, 5);
    game.dispose();
  });

  it("does nothing when the crosshair is well away from every enemy", () => {
    const { game } = setUp(20);
    const { origin, direction } = rayTo(6, 1.15, 20); // 6 m off
    expect(new AimAssist().find(game, origin, direction, false)).toBeNull();
    game.dispose();
  });

  it("does not lock at long range from a small angle that is a wide miss in metres", () => {
    const { game } = setUp(60);
    // Under the angle limit, but 2.5 m wide of the enemy at that range.
    const { origin, direction } = rayTo(2.5, 1.15, 60);
    expect(new AimAssist().find(game, origin, direction, false)).toBeNull();
    game.dispose();
  });

  it("aims at the head when the crosshair is nearer the head", () => {
    const { game } = setUp(15);
    const { origin, direction } = rayTo(0.3, 1.75, 15);
    const lock = new AimAssist().find(game, origin, direction, false);
    expect(lock?.aim.y).toBeCloseTo(AIM_ASSIST.headHeight, 5);
    game.dispose();
  });

  it("never locks through a wall", () => {
    const { game } = setUp(20);
    game.physics.addBox(uprightBox("stone", 0, 0, 10, 3, 0.3, 3));
    const { origin, direction } = rayTo(0.3, 1.15, 20);
    expect(new AimAssist().find(game, origin, direction, false)).toBeNull();
    game.dispose();
  });

  it("never locks while the player is driving (a driver can't shoot)", () => {
    const { game, enemy } = setUp(20);
    const car = game.vehicles.spawn(4, 0, 0);
    expect(game.vehicles.board(game.player, car)).toBe(true);
    // Aim straight at the enemy's chest, from behind the car.
    const { origin, direction } = rayTo(enemy.position.x, 1.15, enemy.position.z);
    expect(new AimAssist().find(game, origin, direction, false)).toBeNull();
    game.dispose();
  });

  it("keeps a locked target inside a wider cone, so the lock doesn't flicker", () => {
    const { game, enemy } = setUp(20);
    const assist = new AimAssist();
    const first = rayTo(0.5, 1.15, 20);
    expect(assist.find(game, first.origin, first.direction, false)?.enemy).toBe(enemy);
    // Drifted past the first-lock limit but inside the keep cone: still locked.
    const off = AIM_ASSIST.mouseMiss * 1.3;
    const { origin, direction } = rayTo(off, 1.15, 20);
    expect(assist.find(game, origin, direction, false)?.enemy).toBe(enemy);
    expect(new AimAssist().find(game, origin, direction, false)).toBeNull();
    game.dispose();
  });
});
