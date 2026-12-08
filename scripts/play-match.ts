import { readFileSync } from "node:fs";
import { BotBrain } from "../src/bots/bot";
import type { CharacterDef, Loadout } from "../src/characters";
import { DROP, SIM_STEP, ZONE_PHASES } from "../src/config";
import { MAPS, type MapDef } from "../src/maps";
import { Navigator } from "../src/nav/navigator";
import { Game } from "../src/sim/game";
import { islandFor } from "../src/sim/island";
import { RapierPhysics } from "../src/sim/physics";
import { createRng } from "../src/sim/rng";

/** Safety net: a match still going this long after the zone has closed is reported as stuck. */
export const TIME_LIMIT = DROP.doorsOpenAfter + ZONE_PHASES.reduce((sum, p) => sum + p.wait + p.shrink, 0) + 60;

/** The island a seed plays on, so a run of seeds covers every island. */
export function mapForSeed(seed: number): MapDef {
  return MAPS[seed % MAPS.length]!;
}

const navigators = new Map<string, Navigator>();

/**
 * The island's navigation mesh, read once from what `npm run build-navmesh` saved.
 * `initNavigation()` must have been awaited first.
 */
export function navigatorFor(map: MapDef): Navigator {
  let nav = navigators.get(map.id);
  if (!nav) {
    nav = Navigator.fromBytes(readFileSync(`public/assets/navmesh/${map.id}.bin`));
    navigators.set(map.id, nav);
  }
  return nav;
}

export interface MatchResult {
  readonly game: Game;
  readonly hits: number;
  readonly headshots: number;
  /** How many times a bot got into a car. */
  readonly carTrips: number;
  /** Seconds from the jump until each fighter landed. */
  readonly fallTimes: number[];
  /** Seconds into the match when each fighter jumped out of the dropship. */
  readonly jumpTimes: number[];
}

/**
 * Plays one match with bots driving every fighter, until one is left. Shared by the sim and
 * the tests. `initPhysics()` and `initNavigation()` must have been awaited first. The caller
 * disposes the game.
 */
export function playMatch(playerDef: CharacterDef, seed: number, maxTime = TIME_LIMIT, map = mapForSeed(seed),
  loadout?: Loadout): MatchResult {
  const game = new Game(playerDef, seed, new RapierPhysics(), islandFor(map), loadout ? { loadout } : {});
  const nav = navigatorFor(map);
  const rng = createRng(seed ^ 0x5eed);
  const brains = game.fighters.map((f) => new BotBrain(f, rng, nav));
  let hits = 0;
  let headshots = 0;
  let carTrips = 0;
  const fallTimes: number[] = [];
  const jumpTimes: number[] = [];
  const jumpedAt = new Map<number, number>();
  game.onEvent = (event) => {
    if (event.kind === "jump") {
      jumpedAt.set(event.fighter.id, game.time);
      jumpTimes.push(game.time);
    }
    if (event.kind === "enter") carTrips++;
    if (event.kind === "land") fallTimes.push(game.time - (jumpedAt.get(event.fighter.id) ?? 0));
    if (event.kind !== "hit") return;
    hits++;
    if (event.zone === "head") headshots++;
  };
  // The match ends here only when one fighter is left: the player dying doesn't stop it.
  while (game.phase !== "over" && game.time < maxTime) {
    brains.forEach((brain, i) => {
      if (game.fighters[i]!.alive) brain.think(game, SIM_STEP);
    });
    game.step(SIM_STEP);
  }
  return { game, hits, headshots, carTrips, fallTimes, jumpTimes };
}
