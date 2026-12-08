import { beforeAll, describe, expect, it } from "vitest";
import { characterById } from "../src/characters";
import * as C from "../src/config";
import { MAPS, type MapDef } from "../src/maps";
import { uprightBox } from "../src/sim/boxes";
import type { Fighter } from "../src/sim/fighter";
import { BotBrain } from "../src/bots/bot";
import { Game } from "../src/sim/game";
import { groundHeight, islandFor } from "../src/sim/island";
import { initPhysics, RapierPhysics } from "../src/sim/physics";
import { createRng } from "../src/sim/rng";
import type { Vehicle } from "../src/sim/vehicle";
import { weaponById } from "../src/weapons";

beforeAll(async () => {
  await initPhysics();
});

/** A flat, empty island: no hills, towns or cover, and so no cars but the ones a test adds. */
const FLAT: MapDef = {
  ...MAPS[1]!,
  island: { radius: 200, coastWander: 0, beachHeight: 0, hillHeight: 0, hillScale: 100, terrace: 0, peaks: [] },
  towns: [],
  cover: { crates: 0, walls: 0, cars: 0, containers: 0 },
};

/**
 * The player at (0, 0), one other fighter at (0, 5), everyone else out of the match, and a
 * car 3 m to the player's side pointing along +z (within reach of its door).
 */
function setup(): { game: Game; player: Fighter; target: Fighter; car: Vehicle } {
  const def = characterById("kael");
  const rifle = weaponById("talon");
  if (!def || !rifle) throw new Error("Missing test fighter or gun");
  const game = new Game(def, 1, new RapierPhysics(), islandFor(FLAT), { drop: false, loadout: { weapon: rifle, power: def.power } });
  const [player, target, ...rest] = game.fighters;
  if (!player || !target) throw new Error("Match without fighters");
  for (const other of rest) other.alive = false;
  place(game, player, 0, 0);
  place(game, target, 0, 5);
  const car = game.vehicles.spawn(3, 0, 0);
  return { game, player, target, car };
}

function place(game: Game, fighter: Fighter, x: number, z: number): void {
  fighter.position.set(x, 0, z);
  fighter.previousPosition.copy(fighter.position);
  game.physics.teleportFighter(fighter.body, fighter.position);
}

function interact(game: Game, fighter: Fighter): void {
  fighter.controls.interact = true;
  game.step(C.SIM_STEP);
}

function run(game: Game, seconds: number): void {
  for (let i = 0; i < seconds / C.SIM_STEP; i++) game.step(C.SIM_STEP);
}

describe("cars", () => {
  it("a fighter beside a car gets in, rides in the seat, and gets out beside it", () => {
    const { game, player, car } = setup();
    expect(game.vehicles.enterable(player)).toBe(car);
    interact(game, player);
    expect(player.vehicle).toBe(car);
    expect(car.driver).toBe(player);
    expect(Math.hypot(player.position.x - car.position.x, player.position.z - car.position.z)).toBeLessThan(1);
    // Only the head shows above the doors.
    expect(player.position.y + C.HITBOX.headBottom).toBeGreaterThan(car.position.y + C.VEHICLE.bodyTop);
    expect(player.position.y + C.HITBOX.torsoBottom).toBeLessThan(car.position.y + C.VEHICLE.bodyTop);

    interact(game, player);
    expect(player.vehicle).toBeNull();
    expect(car.driver).toBeNull();
    expect(car.distanceTo(player.position.x, player.position.z)).toBeGreaterThan(C.VEHICLE.exitGap - 0.05);
    expect(player.position.y).toBeGreaterThan(-0.05);
    game.dispose();
  });

  it("can't be entered from too far away, from the air, or while someone drives it", () => {
    const { game, player, target, car } = setup();
    place(game, player, -5, 0);
    interact(game, player);
    expect(player.vehicle).toBeNull();

    place(game, player, 0, 0);
    player.controls.jump = true;
    for (let i = 0; i < 10; i++) game.step(C.SIM_STEP);
    expect(player.grounded).toBe(false);
    interact(game, player);
    expect(player.vehicle).toBeNull();

    run(game, 1); // land again
    place(game, target, 6, 0);
    interact(game, target);
    expect(car.driver).toBe(target);
    interact(game, player);
    expect(player.vehicle).toBeNull();
    game.dispose();
  });

  it("driving moves the car and its driver; pointing behind reverses", () => {
    const { game, player, car } = setup();
    interact(game, player);
    player.controls.move.set(0, 1);
    run(game, 2);
    expect(car.position.z).toBeGreaterThan(10);
    expect(car.speed).toBeGreaterThan(10);
    expect(Math.abs(car.position.x - 3)).toBeLessThan(0.5);
    expect(Math.hypot(player.position.x - car.position.x, player.position.z - car.position.z)).toBeLessThan(1);

    // Ask for the way back: it brakes, then reverses, without turning round.
    player.controls.move.set(0, -1);
    run(game, 4);
    expect(car.speed).toBeLessThan(0);
    expect(Math.cos(car.yaw)).toBeGreaterThan(0.95);

    // Sideways input steers: the car turns toward +x (yaw toward +π/2).
    player.controls.move.set(1, 0);
    run(game, 3);
    expect(Math.sin(car.yaw)).toBeGreaterThan(0.5);
    game.dispose();
  });

  it("the driver can't shoot or use a power", () => {
    const { game, player } = setup();
    interact(game, player);
    player.controls.aimPoint.set(0, 1, 10);
    player.controls.shoot = true;
    player.controls.power = true;
    run(game, 0.5);
    expect(game.bullets.length).toBe(0);
    expect(player.powerCooldown).toBe(0);
    game.dispose();
  });

  it("a wall stops the car", () => {
    const { game, player, car } = setup();
    game.physics.addBox(uprightBox("stone", 3, 0, 30, 6, 0.5, 3));
    interact(game, player);
    player.controls.move.set(0, 1);
    run(game, 6);
    expect(car.position.z + C.VEHICLE.length / 2).toBeLessThan(30 - 0.5 + 0.1);
    expect(car.position.z).toBeGreaterThan(20);
    game.dispose();
  });

  it("fighters can't walk through a parked car", () => {
    const { game, player } = setup();
    player.controls.move.set(1, 0);
    player.controls.aimPoint.set(20, 1, 0);
    run(game, 2);
    expect(player.position.x).toBeLessThan(3 - C.VEHICLE.width / 2 - C.FIGHTER_RADIUS + 0.1);
    game.dispose();
  });

  it("a car at speed hurts a fighter in its way, throws them clear, and the driver gets the kill", () => {
    const { game, player, target, car } = setup();
    place(game, target, 3, 40);
    interact(game, player);
    player.controls.move.set(0, 1);
    run(game, 3);
    expect(target.health).toBeLessThan(target.def.maxHealth);
    expect(car.distanceTo(target.position.x, target.position.z)).toBeGreaterThan(C.FIGHTER_RADIUS - 0.05);

    // Again, with too little health left to survive it.
    const second = game.vehicles.spawn(20, 0, 0);
    place(game, target, 20, 40);
    target.health = 5;
    interact(game, player); // out of the first car
    place(game, player, 17.5, 0);
    interact(game, player);
    expect(player.vehicle).toBe(second);
    player.controls.move.set(0, 1);
    run(game, 3);
    expect(target.alive).toBe(false);
    expect(player.kills).toBe(1);
    expect(game.kills.at(-1)?.cause).toBe("a car");
    game.dispose();
  });

  it("a car left rolling still credits its last driver with the hit", () => {
    const { game, player, target, car } = setup();
    // Out of the way while driving; in the path of the car rolling on (about 38 m from 16 m/s).
    place(game, target, 3, 30);
    target.health = 5;
    interact(game, player);
    player.controls.move.set(0, 1);
    run(game, 1.5);
    player.controls.move.set(0, 0);
    interact(game, player); // out at speed: the empty car rolls on
    expect(player.vehicle).toBeNull();
    expect(car.speed).toBeGreaterThan(C.VEHICLE.hitSpeed);
    run(game, 6);
    expect(target.alive).toBe(false);
    expect(game.kills.at(-1)?.killer).toBe(player);
    expect(player.kills).toBe(1);
    game.dispose();
  });

  it("a slow car stops at a fighter instead of driving through them", () => {
    const { game, player, target, car } = setup();
    place(game, target, 3, 4);
    interact(game, player);
    player.controls.move.set(0, 0.3); // a gentle push: well under the hit speed
    run(game, 3);
    expect(target.health).toBe(target.def.maxHealth);
    expect(car.distanceTo(target.position.x, target.position.z)).toBeGreaterThan(C.FIGHTER_RADIUS - 0.05);
    game.dispose();
  });

  it("the driver can be shot in the head, but the doors stop a body shot", () => {
    const { game, player, target, car } = setup();
    place(game, target, 0, 5);
    const near = game.vehicles.spawn(3, 5, 0);
    place(game, player, 0, -6);
    interact(game, target);
    expect(target.vehicle).toBe(near);
    expect(car.driver).toBeNull();

    const shoot = (height: number): void => {
      player.controls.aimPoint.set(target.position.x, target.position.y + height, target.position.z);
      player.controls.shoot = true;
      game.step(C.SIM_STEP);
      player.controls.shoot = false;
      for (let i = 0; i < 120 && game.bullets.length > 0; i++) game.step(C.SIM_STEP);
      run(game, 1); // let the gun cool down
    };
    shoot(1.15); // the chest: behind the car's side
    expect(target.health).toBe(target.def.maxHealth);
    shoot(1.75); // the head, above the doors
    expect(target.health).toBeLessThan(target.def.maxHealth);
    game.dispose();
  });

  it("a bot can hit a driver: it aims at the head, above the doors", () => {
    const { game, player, target } = setup();
    place(game, target, 0, 5);
    const near = game.vehicles.spawn(3, 5, 0);
    interact(game, target);
    expect(target.vehicle).toBe(near);
    // The player's fighter is played by a bot here, 12 m from the parked car.
    place(game, player, 0, -7);
    const brain = new BotBrain(player, createRng(3));
    let aimed = 0;
    let aimHeight = 0;
    for (let i = 0; i < 6 / C.SIM_STEP && target.health === target.def.maxHealth; i++) {
      brain.think(game, C.SIM_STEP);
      if (player.controls.shoot) {
        aimed++;
        aimHeight += player.controls.aimPoint.y - target.position.y;
      }
      game.step(C.SIM_STEP);
    }
    expect(aimed).toBeGreaterThan(0);
    // On average at the head, not at the chest behind the door.
    expect(aimHeight / aimed).toBeGreaterThan(C.HITBOX.headBottom);
    expect(target.health).toBeLessThan(target.def.maxHealth);
    game.dispose();
  });

  it("a bot far from the zone takes a nearby car, drives in, and gets out inside", () => {
    const { game, player, target } = setup();
    target.alive = false;
    game.zone.radius = 40; // a small zone round the middle, 170 m away
    place(game, player, 0, -170);
    const car = game.vehicles.spawn(3, -170, 0);
    const brain = new BotBrain(player, createRng(5));
    let drove = false;
    for (let i = 0; i < 25 / C.SIM_STEP; i++) {
      brain.think(game, C.SIM_STEP);
      game.step(C.SIM_STEP);
      if (player.vehicle === car) drove = true;
      if (drove && !player.vehicle) break;
    }
    expect(drove).toBe(true);
    expect(player.vehicle).toBeNull();
    expect(player.alive).toBe(true);
    expect(Math.hypot(player.position.x, player.position.z)).toBeLessThan(game.zone.radius);
    game.dispose();
  });

  it("a bot near the zone's middle doesn't bother with a car", () => {
    const { game, player, target } = setup();
    target.alive = false;
    game.zone.radius = 40;
    place(game, player, 0, -60); // 20 m out: a short run
    game.vehicles.spawn(3, -60, 0);
    const brain = new BotBrain(player, createRng(5));
    for (let i = 0; i < 3 / C.SIM_STEP; i++) {
      brain.think(game, C.SIM_STEP);
      game.step(C.SIM_STEP);
      expect(player.vehicle).toBeNull();
    }
    game.dispose();
  });

  it("a driver who dies falls out, and the car rolls to a stop", () => {
    const { game, player, car } = setup();
    interact(game, player);
    player.controls.move.set(0, 1);
    run(game, 1.5);
    game.damage(player, player.health, null, "a test");
    run(game, 0.1);
    expect(car.driver).toBeNull();
    expect(player.vehicle).toBeNull();
    run(game, 10);
    expect(car.speed).toBe(0);
    game.dispose();
  });
});

describe("cars on the islands", () => {
  it("every island parks drivable cars on dry land, clear of each other", () => {
    for (const map of MAPS) {
      const island = islandFor(map);
      expect(island.vehicles.length, map.id).toBeGreaterThanOrEqual(4);
      expect(island.vehicles.length, map.id).toBeLessThanOrEqual(C.VEHICLE.perIsland);
      for (const [i, a] of island.vehicles.entries()) {
        expect(groundHeight(island.ground, a.x, a.z), map.id).toBeGreaterThan(C.ISLAND.waterLevel);
        for (const b of island.vehicles.slice(i + 1)) {
          expect(Math.hypot(a.x - b.x, a.z - b.z), map.id).toBeGreaterThan(C.VEHICLE.width);
        }
      }
    }
  });
});
