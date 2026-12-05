import { BotBrain } from "../src/bots/bot";
import type { CharacterDef } from "../src/characters";
import { SIM_STEP } from "../src/config";
import { Game } from "../src/sim/game";
import { RapierPhysics } from "../src/sim/physics";
import { createRng } from "../src/sim/rng";

/** Safety net: a match that hasn't ended by then is reported as a draw. */
export const TIME_LIMIT = 300;

export interface MatchResult {
  readonly game: Game;
  readonly hits: number;
  readonly headshots: number;
}

/**
 * Plays one match with bots driving every fighter, until one is left. Shared by the sim and
 * the tests. `initPhysics()` must have been awaited first. The caller disposes the game.
 */
export function playMatch(playerDef: CharacterDef, seed: number, maxTime = TIME_LIMIT): MatchResult {
  const game = new Game(playerDef, seed, new RapierPhysics());
  const rng = createRng(seed ^ 0x5eed);
  const brains = game.fighters.map((f) => new BotBrain(f, rng));
  let hits = 0;
  let headshots = 0;
  game.onEvent = (event) => {
    if (event.kind !== "hit") return;
    hits++;
    if (event.zone === "head") headshots++;
  };
  // The match ends here only when one fighter is left: the player dying doesn't stop it.
  while (game.phase === "battle" && game.time < maxTime) {
    brains.forEach((brain, i) => {
      if (game.fighters[i]!.alive) brain.think(game, SIM_STEP);
    });
    game.step(SIM_STEP);
  }
  return { game, hits, headshots };
}
