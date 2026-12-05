import { beforeAll, describe, expect, it } from "vitest";
import { characterById, type CharacterDef } from "../src/characters";
import * as C from "../src/config";
import type { Fighter } from "../src/sim/fighter";
import { Game } from "../src/sim/game";
import { initPhysics, RapierPhysics } from "../src/sim/physics";
import { playMatch } from "../scripts/play-match";

beforeAll(async () => {
  await initPhysics();
});

function fighterDef(id: string): CharacterDef {
  const def = characterById(id);
  if (!def) throw new Error(`No fighter ${id}`);
  return def;
}

/**
 * A match on seed 1 where only the player and the first bot are left, placed by hand in the
 * open centre of the arena (cover is never placed within COVER_CLEAR_CENTRE of the middle).
 */
function duel(playerId: string): { game: Game; player: Fighter; target: Fighter } {
  const game = new Game(fighterDef(playerId), 1, new RapierPhysics());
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
    expect(target.health).toBeCloseTo(target.def.maxHealth - C.BULLET_DAMAGE, 5);
    game.dispose();
  });

  it("a headshot deals extra damage", () => {
    const { game, player, target } = duel("kael");
    shootAt(game, player, target.position.x, 1.7, target.position.z);
    expect(target.health).toBeCloseTo(target.def.maxHealth - C.BULLET_DAMAGE * C.HEADSHOT_MULTIPLIER, 5);
    game.dispose();
  });

  it("bullets pass through a dashing fighter", () => {
    const { game, player, target } = duel("kael");
    target.dashTimeLeft = 10; // dashing in place (no direction) for the whole test
    shootAt(game, player, target.position.x, 1.1, target.position.z);
    expect(target.health).toBe(target.def.maxHealth);
    game.dispose();
  });

  it("walls stop bullets", () => {
    const { game, player, target } = duel("kael");
    game.physics.addBox({ x: 0, z: 2.5, halfWidth: 2, halfDepth: 0.3, height: 3, angle: 0, kind: "stone", variant: 0 });
    shootAt(game, player, target.position.x, 1.1, target.position.z);
    expect(target.health).toBe(target.def.maxHealth);
    game.dispose();
  });
});

describe("movement", () => {
  it("Gale Step can't pass through a wall, even with a long frame", () => {
    const { game, player } = duel("kael");
    // A 1 m thick wall across the path, 3 m ahead along +x.
    game.physics.addBox({ x: 3, z: 0, halfWidth: 0.5, halfDepth: 4, height: 3, angle: 0, kind: "stone", variant: 0 });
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

  it("fighters stay on the ground while pushing into a wall", () => {
    const { game, player } = duel("kael");
    game.physics.addBox({ x: 2, z: 0, halfWidth: 0.5, halfDepth: 3, height: 2.4, angle: 0.4, kind: "stone", variant: 0 });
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

  it("the fence is too high to jump over", () => {
    expect(C.FENCE_HEIGHT).toBeGreaterThan(C.JUMP_HEIGHT + 0.5);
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
