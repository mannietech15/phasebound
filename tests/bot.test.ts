import { beforeAll, describe, expect, it } from "vitest";
import { BotBrain } from "../src/bots/bot";
import { characterById } from "../src/characters";
import { SIM_STEP } from "../src/config";
import { MAPS, type MapDef } from "../src/maps";
import type { Fighter } from "../src/sim/fighter";
import { Game } from "../src/sim/game";
import { islandFor } from "../src/sim/island";
import { initPhysics, RapierPhysics } from "../src/sim/physics";
import { createRng } from "../src/sim/rng";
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

function place(game: Game, fighter: Fighter, x: number, y: number, z: number): void {
  fighter.position.set(x, y, z);
  fighter.previousPosition.copy(fighter.position);
  game.physics.teleportFighter(fighter.body, fighter.position);
}

/** A bot at the origin and one other fighter; everyone else gone. */
function setUp(): { game: Game; bot: Fighter; other: Fighter } {
  const def = characterById("kael");
  const rifle = weaponById("talon");
  if (!def || !rifle) throw new Error("Missing test data");
  const game = new Game(def, 1, new RapierPhysics(), islandFor(FLAT), { drop: false, loadout: { weapon: rifle, power: def.power } });
  const [, bot, other, ...rest] = game.fighters;
  if (!bot || !other) throw new Error("Match without fighters");
  for (const f of rest) f.alive = false;
  game.player.alive = false;
  place(game, bot, 0, 0, 0);
  return { game, bot, other };
}

/** Lets the brain think for `seconds`, long enough to spot someone and react. */
function think(game: Game, brain: BotBrain, seconds: number): void {
  for (let t = 0; t < seconds; t += SIM_STEP) brain.think(game, SIM_STEP);
}

describe("bot targeting", () => {
  it("shoots at a fighter on the ground in plain sight", () => {
    const { game, bot, other } = setUp();
    place(game, other, 0, 0, 12);
    const brain = new BotBrain(bot, createRng(1));
    think(game, brain, 1.5);
    expect(bot.controls.shoot).toBe(true);
    game.dispose();
  });

  it("ignores a fighter still in the sky, whom bullets can't hurt", () => {
    const { game, bot, other } = setUp();
    place(game, other, 0, 20, 12);
    other.sky = "chute";
    const brain = new BotBrain(bot, createRng(1));
    think(game, brain, 1.5);
    expect(bot.controls.shoot).toBe(false);
    game.dispose();
  });
});
