import { Vector3 } from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { BotBrain } from "../src/bots/bot";
import { characterById, POWERS, type CharacterDef, type Loadout } from "../src/characters";
import * as C from "../src/config";
import { MAPS, type MapDef } from "../src/maps";
import { initNavigation } from "../src/nav/navigator";
import { uprightBox } from "../src/sim/boxes";
import type { Fighter } from "../src/sim/fighter";
import { Game } from "../src/sim/game";
import { edgeRadius, islandFor, isPlayable } from "../src/sim/island";
import { initPhysics, RapierPhysics } from "../src/sim/physics";
import { createRng } from "../src/sim/rng";
import { playMatch } from "../scripts/play-match";
import { weaponById, WEAPONS, type WeaponDef } from "../src/weapons";

beforeAll(async () => {
  await initPhysics();
  await initNavigation();
});

/** A flat, empty island for testing the rules: no hills, towns or cover near the middle. */
const FLAT: MapDef = {
  ...MAPS[1]!,
  island: { radius: 200, coastWander: 0, beachHeight: 0, hillHeight: 0, hillScale: 100, terrace: 0, peaks: [] },
  towns: [],
  cover: { crates: 0, walls: 0, cars: 0, containers: 0 },
};

function weapon(id: string): WeaponDef {
  const def = weaponById(id);
  if (!def) throw new Error(`No weapon ${id}`);
  return def;
}

/** The Talon: one bullet, little spread, so a test shot lands where it's aimed. */
const RIFLE = weapon("talon");

function fighterDef(id: string): CharacterDef {
  const def = characterById(id);
  if (!def) throw new Error(`No fighter ${id}`);
  return def;
}

/**
 * A match on seed 1 where only the player and the first bot are left, placed by hand in the
 * middle of the flat test island.
 */
function duel(playerId: string, loadout?: Loadout): { game: Game; player: Fighter; target: Fighter } {
  const def = fighterDef(playerId);
  const game = new Game(def, 1, new RapierPhysics(), islandFor(FLAT), {
    drop: false, loadout: loadout ?? { weapon: RIFLE, power: def.power },
  });
  const [player, target, ...rest] = game.fighters;
  if (!player || !target) throw new Error("Match without fighters");
  for (const other of rest) other.alive = false;
  place(game, player, 0, 0);
  place(game, target, 0, 5);
  return { game, player, target };
}

function place(game: Game, fighter: Fighter, x: number, z: number): void {
  fighter.position.set(x, 0, z);
  fighter.previousPosition.copy(fighter.position);
  game.physics.teleportFighter(fighter.body, fighter.position);
}

/** Fires one shot from the player at a point, then steps until no bullet is left. */
function shootAt(game: Game, player: Fighter, x: number, y: number, z: number): void {
  player.controls.aimPoint.set(x, y, z);
  player.controls.shoot = true;
  game.step(C.SIM_STEP);
  player.controls.shoot = false;
  for (let i = 0; i < 120 && game.bullets.length > 0; i++) game.step(C.SIM_STEP);
}

describe("matches", () => {
  it("are deterministic: the same seed plays out exactly the same", () => {
    const a = playMatch(fighterDef("vex"), 7, 20);
    const b = playMatch(fighterDef("vex"), 7, 20);
    const snapshot = (game: Game): string => JSON.stringify(game.fighters.map((f) => [
      f.position.x.toFixed(6), f.position.z.toFixed(6), f.health.toFixed(6), f.alive,
    ]));
    expect(snapshot(a.game)).toBe(snapshot(b.game));
    expect(a.game.kills.length).toBe(b.game.kills.length);
    a.game.dispose();
    b.game.dispose();
  });

  it("always end with at most one fighter left", () => {
    const { game } = playMatch(fighterDef("nyra"), 3);
    expect(game.aliveCount).toBeLessThanOrEqual(1);
    expect(game.phase).toBe("over");
    game.dispose();
  });
});

describe("shooting", () => {
  it("a body shot deals normal damage", () => {
    const { game, player, target } = duel("kael");
    shootAt(game, player, target.position.x, 1.1, target.position.z);
    expect(target.health).toBeCloseTo(target.def.maxHealth - RIFLE.damage, 5);
    game.dispose();
  });

  it("a headshot deals extra damage", () => {
    const { game, player, target } = duel("kael");
    shootAt(game, player, target.position.x, 1.7, target.position.z);
    expect(target.health).toBeCloseTo(target.def.maxHealth - RIFLE.damage * C.HEADSHOT_MULTIPLIER, 5);
    game.dispose();
  });

  it("bullets pass through a dashing fighter", () => {
    const { game, player, target } = duel("kael");
    target.dashTimeLeft = 10; // dashing in place (no direction) for the whole test
    shootAt(game, player, target.position.x, 1.1, target.position.z);
    expect(target.health).toBe(target.def.maxHealth);
    game.dispose();
  });

  it.each(WEAPONS.map((w) => [w.name, w] as const))("the %s fires exactly one bullet per shot", (_name, gun) => {
    const { game, player, target } = duel("kael", { weapon: gun, power: POWERS.dash });
    place(game, target, 0, 4);
    player.controls.aimPoint.set(target.position.x, 1.1, target.position.z);
    player.controls.shoot = true;
    game.step(C.SIM_STEP);
    player.controls.shoot = false;
    expect(game.bullets.length).toBe(1);
    game.dispose();
  });

  it("the shotgun's slug lands its full damage up close", () => {
    const breaker = weapon("breaker");
    const { game, player, target } = duel("kael", { weapon: breaker, power: POWERS.dash });
    place(game, target, 0, 3);
    shootAt(game, player, target.position.x, 1.1, target.position.z);
    expect(target.health).toBeCloseTo(target.def.maxHealth - breaker.damage, 5);
    game.dispose();
  });

  it("a bullet is spent after its gun's range", () => {
    const hornet = weapon("hornet");
    const { game, player, target } = duel("kael", { weapon: hornet, power: POWERS.dash });
    place(game, target, 0, hornet.range + 6);
    shootAt(game, player, target.position.x, 1.1, target.position.z);
    expect(target.health).toBe(target.def.maxHealth);
    game.dispose();
  });

  it("any fighter can carry any power", () => {
    const { game, player } = duel("kael", { weapon: RIFLE, power: POWERS.heal });
    player.health = 20;
    player.controls.power = true;
    game.step(C.SIM_STEP);
    expect(player.healTimeLeft).toBeGreaterThan(0);
    game.dispose();
  });

  it("walls stop bullets", () => {
    const { game, player, target } = duel("kael");
    game.physics.addBox(uprightBox("stone", 0, 0, 2.5, 2, 0.3, 3));
    shootAt(game, player, target.position.x, 1.1, target.position.z);
    expect(target.health).toBe(target.def.maxHealth);
    game.dispose();
  });
});

describe("movement", () => {
  it("Gale Step can't pass through a wall, even with a long frame", () => {
    const { game, player } = duel("kael");
    // A 1 m thick wall across the path, 3 m ahead along +x.
    game.physics.addBox(uprightBox("stone", 3, 0, 0, 0.5, 4, 3));
    player.controls.move.set(1, 0);
    player.controls.aimPoint.set(10, 1, 0);
    player.controls.power = true;
    for (let i = 0; i < 6; i++) {
      game.step(1 / 20); // the longest step the browser ever takes is far shorter than this
      player.controls.power = false;
    }
    expect(player.position.x).toBeLessThan(3 - 0.5 - C.FIGHTER_RADIUS + 0.05);
    game.dispose();
  });

  it("Stone Ward pushes a fighter it rises under out to the side", () => {
    const { game, player, target } = duel("nyra");
    // The ward rises WALL_DISTANCE in front of Nyra, facing the target: put the target there.
    place(game, target, 0, C.WALL_DISTANCE);
    player.controls.aimPoint.set(0, 1, 10);
    player.controls.power = true;
    game.step(C.SIM_STEP);
    const ward = game.wards[0];
    expect(ward).toBeDefined();
    const distanceFromWall = Math.abs(target.position.z - C.WALL_DISTANCE);
    expect(distanceFromWall).toBeGreaterThanOrEqual(C.WALL_HALF_THICKNESS + C.FIGHTER_RADIUS - 0.01);
    game.dispose();
  });

  it("Stone Ward pushes a fighter to the far side when the near side is inside a wall", () => {
    const { game, player, target } = duel("nyra");
    // The target stands just past the ward's middle, so the near side is the one away from
    // Nyra; a stone block fills that spot.
    place(game, target, 0, C.WALL_DISTANCE + 0.1);
    const blocked = C.WALL_DISTANCE + C.WALL_HALF_THICKNESS + C.FIGHTER_RADIUS;
    game.physics.addBox(uprightBox("stone", 0, 0, blocked + 0.4, 2, 0.6, 3));
    player.controls.aimPoint.set(0, 1, 10);
    player.controls.power = true;
    game.step(C.SIM_STEP);
    expect(game.wards[0]).toBeDefined();
    expect(target.position.z).toBeLessThanOrEqual(C.WALL_DISTANCE - C.WALL_HALF_THICKNESS - C.FIGHTER_RADIUS + 0.01);
    game.dispose();
  });

  it("Stone Ward leaves dead bodies where they fell", () => {
    const { game, player, target } = duel("nyra");
    place(game, target, 0, C.WALL_DISTANCE);
    target.alive = false;
    player.controls.aimPoint.set(0, 1, 10);
    player.controls.power = true;
    game.step(C.SIM_STEP);
    expect(game.wards[0]).toBeDefined();
    expect(target.position.z).toBeCloseTo(C.WALL_DISTANCE, 5);
    game.dispose();
  });

  it("fighters stay on the ground while pushing into a wall", () => {
    const { game, player } = duel("kael");
    game.physics.addBox(uprightBox("stone", 2, 0, 0, 0.5, 3, 2.4, 0.4));
    player.controls.move.set(1, 0.1).normalize();
    player.controls.aimPoint.set(10, 1, 0);
    for (let i = 0; i < 600; i++) game.step(C.SIM_STEP);
    expect(player.position.y).toBeGreaterThan(-0.02);
    game.dispose();
  });
});

describe("jumping", () => {
  /** Steps until the fighter lands again (or 3 s pass), returning the highest point reached. */
  function jumpApex(game: Game, fighter: Fighter): number {
    let apex = fighter.position.y;
    for (let i = 0; i < 180; i++) {
      game.step(C.SIM_STEP);
      apex = Math.max(apex, fighter.position.y);
      if (i > 5 && fighter.grounded) break;
    }
    return apex;
  }

  it("a jump rises about JUMP_HEIGHT and lands back on the ground", () => {
    const { game, player } = duel("vex");
    game.step(C.SIM_STEP); // settle on the ground
    player.controls.jump = true;
    const apex = jumpApex(game, player);
    expect(apex).toBeGreaterThan(C.JUMP_HEIGHT - 0.1);
    expect(apex).toBeLessThan(C.JUMP_HEIGHT + 0.1);
    expect(player.grounded).toBe(true);
    expect(player.position.y).toBeCloseTo(0, 1);
    game.dispose();
  });

  it("there is no second jump in the air", () => {
    const { game, player } = duel("vex");
    game.step(C.SIM_STEP);
    player.controls.jump = true;
    for (let i = 0; i < 15; i++) game.step(C.SIM_STEP); // well past the coyote time
    player.controls.jump = true;
    expect(jumpApex(game, player)).toBeLessThan(C.JUMP_HEIGHT + 0.1);
    game.dispose();
  });

  it("a jump pressed just before landing still happens", () => {
    const { game, player } = duel("vex");
    game.step(C.SIM_STEP);
    player.controls.jump = true;
    // Step until just before touching down, then press again.
    let steps = 0;
    while (!(player.verticalSpeed < 0 && player.position.y < 0.15) && steps++ < 120) game.step(C.SIM_STEP);
    player.controls.jump = true;
    expect(jumpApex(game, player)).toBeGreaterThan(C.JUMP_HEIGHT - 0.15);
    game.dispose();
  });

});

describe("islands", () => {
  it("nobody can walk or jump off the island", () => {
    const { game, player } = duel("kael");
    const edge = edgeRadius(game.island, 0);
    place(game, player, edge - 6, 0);
    player.controls.move.set(1, 0);
    player.controls.aimPoint.set(edge + 50, 1, 0);
    for (let i = 0; i < 300; i++) {
      if (i % 30 === 0) player.controls.jump = true;
      game.step(C.SIM_STEP);
    }
    expect(player.position.x).toBeLessThan(edge);
    expect(player.position.x).toBeGreaterThan(edge - 6);
    game.dispose();
  });

  it(`${C.FIGHTER_COUNT} fighters start apart, on dry land, on every island (no drop)`, () => {
    for (const def of MAPS) {
      const game = new Game(fighterDef("kael"), 11, new RapierPhysics(), islandFor(def), { drop: false });
      expect(game.fighters.length).toBe(C.FIGHTER_COUNT);
      for (const f of game.fighters) {
        expect(isPlayable(game.island, f.position.x, f.position.z), def.name).toBe(true);
        expect(f.position.y, def.name).toBeGreaterThan(C.ISLAND.waterLevel);
        for (const other of game.fighters) {
          if (other !== f) expect(f.position.distanceTo(other.position), def.name).toBeGreaterThan(10);
        }
      }
      game.dispose();
    }
  });

  it("walking up a flight of stairs climbs a whole storey", () => {
    const game = new Game(fighterDef("kael"), 1, new RapierPhysics(), islandFor(MAPS[0]!), { drop: false });
    const [player, ...rest] = game.fighters;
    if (!player) throw new Error("Match without fighters");
    for (const other of rest) other.alive = false;
    const flight = game.island.stairs[0]!;
    // Start a step back from the foot of the flight, then walk straight up it.
    place(game, player, flight.x - flight.dirX, flight.z - flight.dirZ);
    player.position.y = flight.y + 0.05;
    game.physics.teleportFighter(player.body, player.position);
    player.controls.move.set(flight.dirX, flight.dirZ);
    player.controls.aimPoint.set(flight.x + flight.dirX * 20, flight.y + 2, flight.z + flight.dirZ * 20);
    // Twice the flat-ground time: walking up a slope is slower.
    const steps = Math.ceil((2 * (flight.run + 1.2) / player.runSpeed) / C.SIM_STEP);
    for (let i = 0; i < steps; i++) game.step(C.SIM_STEP);
    expect(player.position.y).toBeGreaterThan(flight.y + flight.rise - 0.25);
    expect(player.position.y).toBeLessThan(flight.y + flight.rise + 0.25);
    game.dispose();
  });
});

describe("Tidemend", () => {
  it("heals HEAL_AMOUNT over HEAL_DURATION", () => {
    const { game, player } = duel("mira");
    player.health = 20;
    player.controls.power = true;
    game.step(C.SIM_STEP);
    player.controls.power = false;
    for (let t = 0; t < C.HEAL_DURATION + 0.5; t += C.SIM_STEP) game.step(C.SIM_STEP);
    expect(player.health).toBeCloseTo(20 + C.HEAL_AMOUNT, 0);
    game.dispose();
  });

  it("taking damage breaks the heal", () => {
    const { game, player, target } = duel("mira");
    player.health = 20;
    player.controls.power = true;
    game.step(C.SIM_STEP);
    player.controls.power = false;
    game.damage(player, 1, target, "test");
    const after = player.health;
    for (let t = 0; t < C.HEAL_DURATION; t += C.SIM_STEP) game.step(C.SIM_STEP);
    expect(player.health).toBeCloseTo(after, 5);
    game.dispose();
  });
});

describe("damage rules", () => {
  it("nobody can be hurt once the match is over", () => {
    const { game, player, target } = duel("vex");
    target.alive = false;
    expect(game.phase).toBe("over");
    game.damage(player, 50, null, "test");
    expect(player.health).toBe(player.def.maxHealth);
    game.dispose();
  });

  it("the zone closes completely, so every match ends", () => {
    const { game, player } = duel("vex");
    const total = C.ZONE_PHASES.reduce((sum, p) => sum + p.wait + p.shrink, 0);
    for (let t = 0; t < total + 1; t += C.SIM_STEP) game.zone.update(C.SIM_STEP);
    expect(game.zone.radius).toBe(0);
    expect(game.zone.contains(player.position.x, player.position.z)).toBe(false);
    game.dispose();
  });
});

describe("the drop", () => {
  /** A match on Neon Verge with the drop, nobody steering: everyone falls where the ship let go. */
  function dropMatch(seed = 4): Game {
    return new Game(fighterDef("kael"), seed, new RapierPhysics(), islandFor(MAPS[0]!));
  }

  function stepFor(game: Game, seconds: number): void {
    for (let t = 0; t < seconds; t += C.SIM_STEP) game.step(C.SIM_STEP);
  }

  /** Steps until the doors open, then pushes the player out. */
  function jumpPlayer(game: Game): void {
    stepFor(game, C.DROP.doorsOpenAfter + 0.05);
    game.player.controls.jump = true;
    game.step(C.SIM_STEP);
  }

  it("the ship comes in over the sea and flies across the whole island", () => {
    const game = dropMatch();
    const flight = game.flight!;
    const radius = game.island.zoneRadius;
    // It starts out at sea, beyond the island's edge.
    expect(Math.hypot(flight.start.x, flight.start.z)).toBeGreaterThan(radius);
    expect(isPlayable(game.island, flight.start.x, flight.start.z)).toBe(false);
    // And by the last call it has crossed most of the island.
    const end = game.shipPosition(flight.lastCall, new Vector3());
    expect(Math.hypot(end.x - flight.start.x, end.z - flight.start.z)).toBeGreaterThan(radius * 1.5);
    game.dispose();
  });

  it("riders can't jump before the doors open, then jump whenever they choose", () => {
    const game = dropMatch();
    expect(game.phase).toBe("flight");
    expect(game.fighters.every((f) => f.sky === "ship")).toBe(true);
    game.player.controls.jump = true;
    game.step(C.SIM_STEP);
    expect(game.player.sky).toBe("ship"); // doors still shut
    stepFor(game, C.DROP.doorsOpenAfter + 1);
    expect(game.doorsOpen).toBe(true);
    expect(game.player.sky).toBe("ship"); // nobody is pushed out yet
    game.player.controls.jump = true;
    game.step(C.SIM_STEP);
    expect(game.player.sky).toBe("dive");
    expect(game.fighters.filter((f) => f.sky === "ship").length).toBe(game.fighters.length - 1);
    game.dispose();
  });

  it("at the last call everyone still aboard is dropped, over the island", () => {
    const game = dropMatch();
    stepFor(game, game.flight!.lastCall + 0.1);
    for (const f of game.fighters) {
      expect(f.sky).not.toBe("ship");
      expect(isPlayable(game.island, f.position.x, f.position.z)).toBe(true);
    }
    game.dispose();
  });

  it("bots jump at different points along the route, so they spread over the island", () => {
    const game = dropMatch(7);
    const rng = createRng(3);
    const brains = game.fighters.map((f) => new BotBrain(f, rng));
    const jumps: number[] = [];
    game.onEvent = (event) => {
      if (event.kind === "jump") jumps.push(game.time);
    };
    while (game.time < game.flight!.lastCall + 0.1) {
      for (const brain of brains) brain.think(game, C.SIM_STEP);
      game.step(C.SIM_STEP);
    }
    expect(jumps.length).toBe(game.fighters.length);
    expect(Math.max(...jumps) - Math.min(...jumps)).toBeGreaterThan(4);
    game.dispose();
  });

  it("nobody can be hurt aboard or in the air", () => {
    const game = dropMatch();
    game.damage(game.player, 50, null, "test");
    expect(game.player.health).toBe(game.player.def.maxHealth);
    jumpPlayer(game);
    game.damage(game.player, 50, null, "test");
    expect(game.player.health).toBe(game.player.def.maxHealth);
    game.dispose();
  });

  it("everyone lands on the island, and only then can be hurt", () => {
    const game = dropMatch();
    stepFor(game, game.flight!.lastCall + 60);
    for (const f of game.fighters) {
      expect(f.sky).toBeNull();
      expect(isPlayable(game.island, f.position.x, f.position.z)).toBe(true);
      expect(f.position.y).toBeGreaterThan(C.ISLAND.waterLevel - C.ISLAND.wadeDepth);
    }
    // (The zone may already have nibbled at someone who landed outside it.)
    const before = game.player.health;
    game.damage(game.player, 10, null, "test");
    expect(game.player.health).toBeCloseTo(before - 10);
    game.dispose();
  });

  it("a dive falls fast; the parachute slows it to a glide", () => {
    const game = dropMatch();
    jumpPlayer(game);
    stepFor(game, 2.5);
    expect(game.player.sky).toBe("dive");
    expect(game.player.verticalSpeed).toBeLessThan(-C.DROP.diveFallSpeed * 0.9);
    game.player.controls.jump = true; // open it by choice
    game.step(C.SIM_STEP);
    expect(game.player.sky).toBe("chute");
    stepFor(game, C.DROP.chuteOpenTime * 2);
    expect(game.player.verticalSpeed).toBeCloseTo(-C.DROP.chuteFallSpeed, 0);
    game.dispose();
  });

  it("the parachute opens by itself near the ground", () => {
    const game = dropMatch();
    let openedAt: number | null = null;
    game.onEvent = (event) => {
      if (event.kind === "chute" && event.fighter === game.player) {
        // How far it was to whatever was below at that moment.
        openedAt = game.physics.raycast(game.player.position, { x: 0, y: -1, z: 0 }, 400);
      }
    };
    jumpPlayer(game);
    stepFor(game, 30);
    expect(openedAt).not.toBeNull();
    // Opened within the auto-open height of whatever was below, but not absurdly low.
    expect(openedAt!).toBeLessThanOrEqual(C.DROP.autoOpenHeight + 0.1);
    expect(openedAt!).toBeGreaterThan(C.DROP.autoOpenHeight - C.DROP.diveFallSpeed * C.SIM_STEP * 2);
    game.dispose();
  });

  it("steering can't carry anyone off the island", () => {
    const game = dropMatch();
    stepFor(game, game.flight!.lastCall + 0.1);
    for (const f of game.fighters) f.controls.move.set(1, 0); // everyone heads east, forever
    stepFor(game, 60);
    for (const f of game.fighters) expect(isPlayable(game.island, f.position.x, f.position.z)).toBe(true);
    game.dispose();
  });
});
