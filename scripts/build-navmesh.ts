/**
 * Builds the bots' navigation mesh for every island and saves it with the game:
 *
 *   npm run build-navmesh                    # every island that changed
 *   npm run build-navmesh -- verge           # one island
 *   npm run build-navmesh -- --force         # rebuild even if up to date
 *
 * writes public/assets/navmesh/<island>.bin and the fingerprints in index.json. They are
 * generated files, kept out of git; `npm run build` and CI run this first.
 *
 * Building one takes several seconds (far too long to do while a match loads), and an island
 * never changes between matches, so it's done here once. The fingerprint is of the island's
 * triangles: an island whose saved mesh still matches is skipped. If a map changes and this
 * isn't re-run, a test fails and the game warns.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { exportNavMesh, init } from "@recast-navigation/core";
import { generateTiledNavMesh } from "@recast-navigation/generators";
import { FIGHTER_HEIGHT, FIGHTER_RADIUS, NAVMESH } from "../src/config";
import { MAPS } from "../src/maps";
import { islandTriangles, soupFingerprint } from "../src/nav/nav-geometry";
import { islandFor } from "../src/sim/island";

const OUT = join("public", "assets", "navmesh");

async function main(): Promise<void> {
  await init();
  mkdirSync(OUT, { recursive: true });
  const args = process.argv.slice(2);
  const force = args.includes("--force");
  const wanted = args.filter((a) => !a.startsWith("--"));
  const indexPath = join(OUT, "index.json");
  let index: Record<string, string> = {};
  try {
    index = JSON.parse(new TextDecoder().decode(readFileSync(indexPath))) as Record<string, string>;
  } catch {
    // No index yet: this is the first build.
  }
  for (const def of MAPS) {
    if (wanted.length > 0 && !wanted.includes(def.id)) continue;
    const started = performance.now();
    const soup = islandTriangles(islandFor(def));
    const fingerprint = soupFingerprint(soup);
    const file = join(OUT, `${def.id}.bin`);
    if (!force && index[def.id] === fingerprint && existsSync(file)) {
      console.log(`${def.name.padEnd(16)} up to date`);
      continue;
    }
    const result = generateTiledNavMesh(soup.positions, soup.indices, {
      cs: NAVMESH.cellSize,
      ch: NAVMESH.cellHeight,
      tileSize: NAVMESH.tileSize,
      walkableRadius: Math.ceil(FIGHTER_RADIUS / NAVMESH.cellSize),
      walkableHeight: Math.ceil(FIGHTER_HEIGHT / NAVMESH.cellHeight),
      walkableClimb: Math.floor(NAVMESH.maxClimb / NAVMESH.cellHeight),
      walkableSlopeAngle: NAVMESH.maxSlope,
      maxSimplificationError: NAVMESH.maxSimplificationError,
      detailSampleDist: NAVMESH.detailSampleDist,
      detailSampleMaxError: NAVMESH.detailSampleMaxError,
    });
    if (!result.success) throw new Error(`Navigation mesh for ${def.name} failed: ${result.error}`);
    const bytes = exportNavMesh(result.navMesh);
    writeFileSync(file, bytes);
    index[def.id] = fingerprint;
    result.navMesh.destroy();
    const seconds = ((performance.now() - started) / 1000).toFixed(1);
    console.log(`${def.name.padEnd(16)} ${(soup.indices.length / 3).toFixed(0).padStart(7)} triangles  ${(bytes.byteLength / 1e6).toFixed(2)} MB  ${seconds} s`);
  }
  writeFileSync(indexPath, new TextEncoder().encode(`${JSON.stringify(index, null, 2)}\n`));
}

await main();
