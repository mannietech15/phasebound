# 04 · Architecture

How the code grows from a flat arena to a full map with animated people, without losing the
property that makes the project testable: **the rules run without any rendering**.

## The one rule that shapes everything

```
            ┌───────────────── rules (no DOM, no rendering) ─────────────────┐
 inputs ──▶ │ Game ─ Physics ─ Zone ─ Combat ─ Bots ─ MapData                │ ──▶ state
            └────────────────────────────────────────────────────────────────┘
                                                                     │ read-only
            ┌──────────────── presentation (browser only) ──────────────────┐
            │ Renderer ─ CharacterView ─ WorldView ─ Effects ─ Audio ─ HUD  │
            └───────────────────────────────────────────────────────────────┘
```

- Rules never import from presentation. Presentation reads rule state and draws it.
- Today the rules create three.js meshes directly (`Game`, `World`, `Zone`, `Fighter`). That
  works in Node because three.js runs without a GPU, but it mixes the two halves. **P0 moves all
  mesh creation into view classes.** Rules keep using three.js maths types (`Vector3`, `Quaternion`),
  which is fine.
- This is also the shape an online server needs (P7): the server runs the rules and the clients
  run presentation.

## Target folder layout

```
src/
  config/        tuning numbers, split by topic (movement.ts, combat.ts, zone.ts, quality.ts)
  characters.ts  fighter definitions
  sim/           RULES: game.ts, physics.ts, movement.ts, combat.ts, zone.ts, hitboxes.ts
  bots/          bot brain, navigation
  map/           map data loading (shared by sim and view)
  view/          renderer, character-view.ts, world-view.ts, effects, post-processing, quality
  audio/         sound
  ui/            HUD, menus, settings
  input/         keyboard/mouse now, touch later
  assets/        manifest and loader
  main.ts        wires it all together
scripts/         simulate.ts, bench and screenshot scripts
public/assets/   models (.glb), textures (.ktx2), sounds; every file listed in ASSETS.md
```

## Fixed timestep

Today `game.step(dt)` gets whatever the frame took (up to 1/20 s). That makes fast motion
depend on frame rate. That's how Kael's dash can pass through walls on slow machines.

New loop:

```ts
const STEP = 1 / 60;
accumulator += frameTime;                 // real time since the last frame, capped
while (accumulator >= STEP) {
  bots.think(game, STEP);
  game.step(STEP);                        // rules always see exactly 1/60 s
  accumulator -= STEP;
}
view.render(game, accumulator / STEP);    // draw between the last two states (smooth)
```

The view keeps each fighter's previous and current position and interpolates between them,
so rendering stays smooth at any refresh rate. Same seed + same inputs = same match, which the
sim and a future server both depend on.

## Physics

- **What we need:** fighters as capsules that walk on terrain, climb stairs, slide along walls
  and stand on floors. Raycasts for bullets and line of sight. Many static shapes (buildings,
  rocks, trees).
- **Proposal:** Rapier (`@dimforge/rapier3d-compat`, latest 0.21.0) behind our own `Physics`
  interface. It has a kinematic character controller (steps, slopes, sliding), fast raycasts,
  and the `-compat` build loads its WebAssembly without extra bundler setup, so it also runs in
  the Node sim. three.js ships an example integration (`examples/jsm/physics/RapierPhysics.js`)
  we can learn from. That example downloads Rapier from a CDN at runtime. We would install it
  from npm instead, so the sim works offline and the version is pinned in the lockfile. **Needs approval: [D1](06-decisions.md#d1-physics-engine).**
- **Why an interface:** if Rapier turns out wrong, only one file changes. Tests can also use a
  tiny flat-ground version.
- Visual meshes are never used for collision. Each building has a simple collision version
  (boxes and a few convex shapes) authored with it.

## Hitboxes

Hitboxes are part of the rules and are computed from **stance and facing**, not from the
animated skeleton. Since P0 the game has head, torso and leg hitboxes stacked as upright
cylinders matching the old fighter shape (`src/sim/hitboxes.ts`). The table below is the P2
target, with human proportions:

| Stance | Head | Torso | Legs |
| --- | --- | --- | --- |
| Standing | sphere r 0.13 at 1.65 m | capsule 0.95 to 1.50 m | capsule 0 to 0.95 m |
| Crouching | sphere at 1.08 m | capsule 0.55 to 0.95 m | capsule 0 to 0.55 m |
| Prone | sphere 0.7 m ahead at 0.3 m | box along the body | box behind |

Why not use the animated bones: animation runs only in the browser, so the sim and a future
server couldn't use them, and players would get different results from what the server sees.
The animations are made to match these boxes closely.

## Characters in the view

- Load each fighter's `.glb` once and clone it with `SkeletonUtils.clone` (three.js utility) for
  each fighter in the match.
- One `AnimationMixer` per fighter. A small state machine maps rule state (stance, speed,
  direction, airborne, firing, reloading, power) to animation clips, with crossfades.
- **Locomotion blending:** the movement direction relative to facing picks a blend of the
  8-direction clips, weighted by speed.
- **Aim offset:** after the mixer runs, the spine and neck bones are rotated by the aim pitch so
  the upper body points where the fighter aims.
- Far-away fighters update animation less often and use a lower-detail mesh (LOD).

## Match phases

The flow in [07-match-flow.md](07-match-flow.md) is a state machine **inside the rules**, so the
sim and a future server run it too:

```ts
type MatchPhase =
  | { kind: "lobby"; countdown: number }
  | { kind: "flight"; elapsed: number; path: FlightPath }
  | { kind: "battle" }          // starts at the drop; fighters may still be in the air
  | { kind: "over" };

type AirState = "aboard" | "parachute" | "airborne" | "grounded";   // per fighter
```

- `Game.damage()` checks one function, `canBeHurt(fighter)`: true only in `battle` and only
  when the fighter's `AirState` is `grounded`. One rule in one place means the "nobody is hurt in
  the air" promise can't break in one corner of the code.
- In the lobby and flight, fighters stand in the ship's own small physics space, which moves
  with the ship. At the drop each fighter is moved into the island's physics world at the
  ship's current position, with its speed.
- Parachute and airborne (falling off a roof, jumping) are movement modes in `sim/movement.ts`, with the same `Controls` as on
  the ground.

## The map

- Authored in Blender and exported as glTF. The map is split into:
  - **terrain** (heightmap image + splat map)
  - **far view**: one light mesh of the whole island with tower impostors, always loaded.
    That's what you see from the dropship.
  - **visual chunks**: one `.glb` per 100 m × 100 m cell, loaded and shown by distance
  - **interiors**: separate files per building (or tower floor), loaded only when you're
    near or inside that building
  - **instances**: JSON lists of tree, rock and prop placements
  - **collision**: simple shapes for the whole island, one file
- The sim loads only `collision`, spawn and loot data, and the navigation mesh. It never
  touches textures or meshes.
- **Streaming during the drop:** while you glide, the game predicts where you'll land from your
  position, speed and descent rate, and loads that area's chunks and interiors first. The
  glide (about 28 s) is effectively a loading screen you play through.
- **Interiors aren't drawn from outside:** each building's interior is only drawn when the
  camera is inside it or can see in through an open door or window nearby. Simple portal
  checks handle this, so a downtown street doesn't pay for every room in every tower.
- Bot navigation uses a navigation mesh baked from the collision data
  ([D6](06-decisions.md#d6-bot-navigation)), with extra links for elevators, ziplines and ladders.

## Rendering

- Stay on `WebGLRenderer` for now: it works on every browser and phone. three.js's WebGPU
  renderer can be revisited after P4 if its browser support suits our players.
- Post-processing through `EffectComposer` with passes chosen by the quality preset (see 02).
- `renderer.info` feeds the debug overlay, so budgets are measured, not guessed.

## Testing strategy

| Test | What it proves | When |
| --- | --- | --- |
| `npm run typecheck`, `npm run build` | Code compiles | Every commit |
| `npm run sim -- 300` | Matches end, balance is fair | Every commit |
| Unit tests on rules ([D5](06-decisions.md#d5-ci-and-unit-tests)) | Movement distances, hitboxes, zone, damage | From P0 |
| Determinism test | Same seed twice = identical result | From P0 |
| Navigation test in sim | Bots reach every area of the map | From P3 |
| Drop tests | Nobody is hurt before landing; landings spread across districts | From P4 |
| Screenshot script (headless Chrome) | Scenes still render, for review | Every visual change |
| Benchmark path (`?bench=1`) | Budgets in 02 are met | Every phase exit |
