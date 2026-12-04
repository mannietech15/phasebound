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

Open the address it prints (usually http://localhost:5173), pick a fighter and click **Drop in**.

| Key | Action |
| --- | --- |
| W A S D | Move |
| Mouse | Aim (click the game first to capture the mouse) |
| Left click | Shoot |
| Q | Use your power |
| Esc | Free the mouse |

## Fighters

| Fighter | Element | Power | Cooldown |
| --- | --- | --- | --- |
| Kael | Wind | **Gale Step**: dash 10 m; bullets pass through you mid-dash | 6 s |
| Nyra | Stone | **Stone Ward**: raise a 6 m wall that blocks every bullet for 6 s | 9 s |
| Vex | Fire | **Ember Nova**: a 6.5 m ring of fire, up to 40 damage, throws enemies back | 7 s |

## Watch the bots play

- `/?demo=vex` starts a match with a bot playing your fighter.
- `&seed=5` makes it the same map and match every time.
- `&skip=30` jumps 30 seconds in.

## Balance

`npm run sim -- 300` plays 300 matches with no graphics, every fighter controlled by the bot AI,
and prints each fighter's win rate. With 8 fighters, a fair one wins about 12.5% of matches.

## How the code is laid out

| File | Job |
| --- | --- |
| `src/config.ts` | Every tuning number: damage, speeds, zone timings |
| `src/characters.ts` | The fighters and their powers |
| `src/game.ts` | The rules: movement, shooting, powers, damage, kills |
| `src/world.ts` | The arena, cover, and collision |
| `src/zone.ts` | The shrinking safe zone |
| `src/bot.ts` | The bot AI |
| `src/fighter.ts` | One fighter's state and 3D model |
| `src/main.ts`, `src/input.ts`, `src/hud.ts` | Camera, controls, and the on-screen HUD |
| `scripts/simulate.ts` | Headless matches for testing and balancing |

## What's next

- A fourth fighter, and a second power for each (on E).
- Sound effects and hit markers.
- Phone controls.
- Online multiplayer: a Node.js server that runs `game.ts` and sends state to players over WebSockets.
