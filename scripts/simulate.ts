/**
 * Plays whole matches with no rendering, every fighter (yours too) driven by the bot AI.
 * Use it to check the game works end to end and to balance the characters:
 *
 *   npm run sim            # 200 matches
 *   npm run sim -- 1000    # more matches
 */
/** Node's global, declared here so the game itself needs no Node types. */
declare const process: { argv: string[] };

import { BotBrain } from "../src/bot";
import { CHARACTERS } from "../src/characters";
import { Game } from "../src/game";
import { createRng } from "../src/rng";

const matches = Number(process.argv[2]) || 200;
const STEP = 1 / 60;
const TIME_LIMIT = 300;

const wins = new Map<string, number>();
const picks = new Map<string, number>();
const causes = new Map<string, number>();
let totalTime = 0;
let draws = 0;

for (let seed = 1; seed <= matches; seed++) {
  const playerDef = CHARACTERS[seed % CHARACTERS.length]!;
  const game = new Game(playerDef, seed);
  const rng = createRng(seed ^ 0x5eed);
  const brains = game.fighters.map((f) => new BotBrain(f, rng));
  // A match "ends" here only when one fighter is left: the player dying doesn't stop the sim.
  while (game.aliveCount > 1 && game.time < TIME_LIMIT) {
    brains.forEach((brain, i) => {
      if (game.fighters[i]!.alive) brain.think(game, STEP);
    });
    game.step(STEP);
  }
  for (const f of game.fighters) picks.set(f.def.name, (picks.get(f.def.name) ?? 0) + 1);
  for (const k of game.kills) causes.set(k.cause, (causes.get(k.cause) ?? 0) + 1);
  const winner = game.fighters.find((f) => f.alive);
  if (game.aliveCount === 1 && winner) wins.set(winner.def.name, (wins.get(winner.def.name) ?? 0) + 1);
  else draws++; // the last fighters fell in the same frame
  totalTime += game.time;
}

console.log(`${matches} matches, average length ${(totalTime / matches).toFixed(0)} s, draws ${draws}`);
console.log("\nWin rate per fighter (wins / times picked):");
for (const def of CHARACTERS) {
  const w = wins.get(def.name) ?? 0;
  const p = picks.get(def.name) ?? 0;
  console.log(`  ${def.name.padEnd(5)} ${String(w).padStart(4)} / ${String(p).padStart(4)}  ${((100 * w) / p).toFixed(1)}%`);
}
console.log("\nEliminations by cause:");
for (const [cause, count] of [...causes].sort((a, b) => b[1] - a[1])) console.log(`  ${cause.padEnd(12)} ${count}`);
