# Ember Arena

A browser battle royale where every fighter has one elemental power. Drop into the arena with seven
bots, stay inside the shrinking zone, and be the last one standing.

Built with [three.js](https://threejs.org/) and TypeScript. Every model is made in code, so there
are no assets to download.

## Play

```bash
npm install
npm run dev
```

Other commands: `npm test` (unit tests), `npm run sim -- 300` (300 bot matches),
`npm run build` (production build), `npm run build-character -- kael` (prepares
`assets-src/characters/kael.glb` for the game; needs `ffmpeg`).

Open the address it prints (usually http://localhost:5173), pick a fighter and click **Drop in**.

| Key | Action |
| --- | --- |
| W A S D | Move |
| Mouse | Aim (click the game first to capture the mouse) |
| Left click | Shoot |
| Q | Use your power |
| Space | Jump |
| Esc | Free the mouse |

## Fighters

| Fighter | Element | Power | Cooldown |
| --- | --- | --- | --- |
| Kael | Wind | **Gale Step**: dash 10 m; bullets pass through you mid-dash | 6 s |
| Nyra | Stone | **Stone Ward**: raise a 6 m wall that blocks every bullet for 6 s | 9 s |
| Vex | Fire (shoots fireballs) | **Ember Nova**: a 6.5 m ring of fire, up to 40 damage, throws enemies back | 7 s |
| Mira | Tide | **Tidemend**: heal 25 health over 3 s; taking damage breaks it | 20 s |

## Watch the bots play

- `/?demo=vex` starts a match with a bot playing your fighter.
- `&seed=5` makes it the same map and match every time.
- `&skip=30` jumps 30 seconds in.

## Balance

`npm run sim -- 300` plays 300 matches with no graphics, every fighter controlled by the bot AI,
and prints each fighter's win rate. With 8 fighters, a fair one wins about 12.5% of matches.

## How the code is laid out

| Path | Job |
| --- | --- |
| `src/config.ts` | Every tuning number: damage, speeds, zone timings, bots, camera, quality presets |
| `src/characters.ts` | The fighters and their powers |
| `src/sim/` | **The rules**, no rendering: `game.ts` (match, shooting, powers, damage), `physics.ts` (collision, via Rapier), `arena.ts` (map layout), `zone.ts`, `fighter.ts`, `hitboxes.ts`, `rng.ts` |
| `src/bots/` | The bot AI |
| `src/view/` | Everything drawn with three.js: arena, fighters, zone, effects, quality presets, debug overlay |
| `src/ui/`, `src/input/`, `src/main.ts` | HUD and menus, keyboard and mouse, and the game loop that ties it together |
| `scripts/simulate.ts` | Headless matches for testing and balancing, one worker per CPU core |
| `tests/` | Unit tests on the rules |

The rules run at a fixed 60 steps per second and the view draws smoothly in between, so the
game plays the same on a 30 Hz laptop and a 144 Hz monitor. Add `?debug=1` to the address to
see fps, draw calls and triangles, and `?quality=low|medium|high` to pick the graphics preset
(also in the menu).

## What's next

The plan to grow this into a full third-person battle royale (an alien dropship lobby and drop,
human characters with weapons, a skyscraper island, modern movement) lives in [`docs/`](docs/00-vision.md):

| Doc | About |
| --- | --- |
| [00-vision](docs/00-vision.md) | Where the game is going and the quality bar |
| [01-roadmap](docs/01-roadmap.md) | Phases P0 to P8 and how each is checked |
| [02-art-direction](docs/02-art-direction.md) | Characters, world, lighting, performance budgets |
| [03-movement-and-controls](docs/03-movement-and-controls.md) | Controls, speeds, camera, shooting feel |
| [04-architecture](docs/04-architecture.md) | How the code changes to support it |
| [05-asset-pipeline](docs/05-asset-pipeline.md) | Where assets come from and licence rules |
| [06-decisions](docs/06-decisions.md) | Open choices waiting for approval |
| [07-match-flow](docs/07-match-flow.md) | The dropship lobby, the flight, the drop and the parachute |
| [08-the-island](docs/08-the-island.md) | Solenne: the island, its districts and skyscrapers |

Every third-party asset is listed in [`ASSETS.md`](ASSETS.md).
