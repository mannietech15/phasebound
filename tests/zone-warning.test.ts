import { beforeAll, describe, expect, it } from "vitest";
import { characterById } from "../src/characters";
import { MAPS } from "../src/maps";
import { Game } from "../src/sim/game";
import { islandFor } from "../src/sim/island";
import { initPhysics, RapierPhysics } from "../src/sim/physics";
import { outsideZoneWarning } from "../src/ui/hud";

beforeAll(async () => {
  await initPhysics();
});

function match(drop: boolean): Game {
  const def = characterById("kael");
  if (!def) throw new Error("Missing test data");
  return new Game(def, 3, new RapierPhysics(), islandFor(MAPS[0]!), { drop });
}

describe("outside-the-zone warning", () => {
  it("stays hidden aboard the ship, even while it is still out over the sea", () => {
    const game = match(true);
    const { player } = game;
    expect(player.sky).toBe("ship");
    // The ship starts beyond the zone's edge.
    expect(game.zone.contains(player.position.x, player.position.z)).toBe(false);
    expect(outsideZoneWarning(game)).toBe(false);
    game.dispose();
  });

  it("shows for a fighter on the ground outside the zone", () => {
    const game = match(false);
    const { player } = game;
    const far = game.zone.radius + 20;
    player.position.set(game.zone.center.x + far, 0, game.zone.center.y);
    expect(outsideZoneWarning(game)).toBe(true);
    player.alive = false;
    expect(outsideZoneWarning(game)).toBe(false);
    game.dispose();
  });
});
