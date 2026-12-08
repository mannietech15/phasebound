/**
 * Plays whole matches with no rendering, every fighter (yours too) driven by the bot AI.
 * Use it to check the game works end to end and to balance the characters:
 *
 *   npm run sim            # 200 matches
 *   npm run sim -- 1000    # more matches
 *
 * Matches don't depend on each other, so they run in parallel, one worker per CPU core.
 * Results are combined in seed order, so the output is the same however the work is split.
 */
import { availableParallelism } from "node:os";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { CHARACTERS, POWER_LIST } from "../src/characters";
import { WEAPONS } from "../src/weapons";
import { MAPS } from "../src/maps";
import { initNavigation } from "../src/nav/navigator";
import { initPhysics } from "../src/sim/physics";
import { mapForSeed, playMatch, TIME_LIMIT } from "./play-match";

/** What one match reports back. Plain data, so it can cross between threads. */
interface MatchSummary {
  seed: number;
  map: string;
  /** The winner's fighter, gun and power, or null for a draw. */
  winner: string | null;
  winnerWeapon: string | null;
  winnerPower: string | null;
  weaponPicks: string[];
  powerPicks: string[];
  fallTimes: number[];
  jumpTimes: number[];
  /** True if the match was still going at the time limit: a bug, since the zone closes fully. */
  timedOut: boolean;
  picks: string[];
  causes: string[];
  time: number;
  hits: number;
  headshots: number;
  carTrips: number;
}

interface Range {
  from: number;
  to: number;
}

function isRange(value: unknown): value is Range {
  return typeof value === "object" && value !== null
    && "from" in value && typeof value.from === "number"
    && "to" in value && typeof value.to === "number";
}

function isSummaries(value: unknown): value is MatchSummary[] {
  return Array.isArray(value) && value.every((v) => typeof v === "object" && v !== null && "seed" in v);
}

async function runRange({ from, to }: Range): Promise<MatchSummary[]> {
  await initPhysics();
  await initNavigation();
  const summaries: MatchSummary[] = [];
  for (let seed = from; seed <= to; seed++) {
    // The player's slot takes every gun and power in turn, like the bots' random picks.
    const loadout = { weapon: WEAPONS[(seed * 7) % WEAPONS.length]!, power: POWER_LIST[(seed * 3) % POWER_LIST.length]! };
    const { game, hits, headshots, carTrips, fallTimes, jumpTimes } = playMatch(CHARACTERS[seed % CHARACTERS.length]!, seed, undefined, undefined, loadout);
    const champion = game.aliveCount === 1 ? game.fighters.find((f) => f.alive) ?? null : null;
    summaries.push({
      seed, map: mapForSeed(seed).name, hits, headshots, carTrips, time: game.time, fallTimes, jumpTimes,
      winner: champion?.def.name ?? null,
      winnerWeapon: champion?.weapon.name ?? null,
      winnerPower: champion?.power.name ?? null,
      weaponPicks: game.fighters.map((f) => f.weapon.name),
      powerPicks: game.fighters.map((f) => f.power.name),
      timedOut: game.aliveCount > 1 && game.time >= TIME_LIMIT,
      picks: game.fighters.map((f) => f.def.name),
      causes: game.kills.map((k) => k.cause),
    });
    game.dispose();
  }
  return summaries;
}

function report(matches: number, summaries: MatchSummary[], seconds: number): void {
  const wins = new Map<string, number>();
  const picks = new Map<string, number>();
  const causes = new Map<string, number>();
  let totalTime = 0;
  let draws = 0;
  let hits = 0;
  let headshots = 0;
  let carTrips = 0;
  for (const s of summaries.sort((a, b) => a.seed - b.seed)) {
    for (const name of s.picks) picks.set(name, (picks.get(name) ?? 0) + 1);
    for (const cause of s.causes) causes.set(cause, (causes.get(cause) ?? 0) + 1);
    if (s.winner) wins.set(s.winner, (wins.get(s.winner) ?? 0) + 1);
    else draws++; // the last fighters fell in the same step
    totalTime += s.time;
    hits += s.hits;
    headshots += s.headshots;
    carTrips += s.carTrips;
  }
  console.log(`${matches} matches, average length ${(totalTime / matches).toFixed(0)} s, draws ${draws}`);
  console.log(`Simulated in ${seconds.toFixed(1)} s (${(totalTime / seconds).toFixed(0)}x real time)`);
  const rates = (title: string, names: readonly string[], winnerOf: (s: MatchSummary) => string | null,
    picksOf: (s: MatchSummary) => readonly string[]): void => {
    console.log(`\nWin rate per ${title} (wins / times picked):`);
    for (const name of names) {
      const w = summaries.filter((s) => winnerOf(s) === name).length;
      const p = summaries.reduce((sum, s) => sum + picksOf(s).filter((n) => n === name).length, 0);
      console.log(`  ${name.padEnd(11)} ${String(w).padStart(4)} / ${String(p).padStart(4)}  ${((100 * w) / Math.max(p, 1)).toFixed(1)}%`);
    }
  };
  rates("fighter", CHARACTERS.map((c) => c.name), (s) => s.winner, (s) => s.picks);
  rates("gun", WEAPONS.map((w) => w.name), (s) => s.winnerWeapon, (s) => s.weaponPicks);
  rates("power", POWER_LIST.map((p) => p.name), (s) => s.winnerPower, (s) => s.powerPicks);
  const falls = summaries.flatMap((s) => s.fallTimes);
  if (falls.length > 0) {
    const average = falls.reduce((a, b) => a + b, 0) / falls.length;
    console.log(`\nThe drop: ${falls.length} landings, average ${average.toFixed(1)} s from the jump, longest ${Math.max(...falls).toFixed(1)} s`);
  }
  const jumps = summaries.flatMap((s) => s.jumpTimes);
  if (jumps.length > 0) {
    const average = jumps.reduce((a, b) => a + b, 0) / jumps.length;
    console.log(`Jumps from the dropship: average ${average.toFixed(1)} s into the match, from ${Math.min(...jumps).toFixed(1)} to ${Math.max(...jumps).toFixed(1)} s`);
  }
  console.log("\nAverage match length per island:");
  for (const def of MAPS) {
    const on = summaries.filter((s) => s.map === def.name);
    if (on.length === 0) continue;
    const average = on.reduce((sum, s) => sum + s.time, 0) / on.length;
    console.log(`  ${def.name.padEnd(16)} ${average.toFixed(0)} s over ${on.length} matches`);
  }
  console.log("\nEliminations by cause:");
  for (const [cause, count] of [...causes].sort((a, b) => b[1] - a[1])) console.log(`  ${cause.padEnd(12)} ${count}`);
  console.log(`\nShots that hit: ${hits}, headshots: ${headshots} (${((100 * headshots) / Math.max(hits, 1)).toFixed(1)}%)`);
  console.log(`Bots took a car ${carTrips} times (${(carTrips / matches).toFixed(1)} per match)`);
  const stuck = summaries.filter((s) => s.timedOut).map((s) => s.seed);
  if (stuck.length > 0) {
    console.log(`\nFAILED: ${stuck.length} matches never ended (seeds ${stuck.join(", ")})`);
    process.exitCode = 1;
  }
}

async function main(): Promise<void> {
  const matches = Number(process.argv[2]) || 200;
  const workers = Math.max(1, Math.min(availableParallelism(), matches));
  const started = performance.now();
  const per = Math.ceil(matches / workers);
  const jobs: Promise<MatchSummary[]>[] = [];
  for (let from = 1; from <= matches; from += per) {
    const range: Range = { from, to: Math.min(matches, from + per - 1) };
    jobs.push(new Promise((resolve, reject) => {
      const worker = new Worker(new URL(import.meta.url), { workerData: range });
      worker.on("message", (value) => (isSummaries(value) ? resolve(value) : reject(new Error("Bad worker reply"))));
      worker.on("error", reject);
      worker.on("exit", (code) => {
        if (code !== 0) reject(new Error(`Sim worker stopped with code ${code}`));
      });
    }));
  }
  const summaries = (await Promise.all(jobs)).flat();
  report(matches, summaries, (performance.now() - started) / 1000);
}

if (isMainThread) {
  await main();
} else {
  if (!isRange(workerData)) throw new Error("Sim worker started without a seed range");
  parentPort?.postMessage(await runRange(workerData));
}
