# PhaseBound

A browser battle royale where every fighter has one elemental power. Pick a fighter, a gun, a power
and one of six islands, ride the dropship over it, skydive in with nineteen bots, stay inside the
shrinking zone, and be the last one standing.

Built with [three.js](https://threejs.org/) and TypeScript. The islands, buildings and props are
all made in code; the only image files are the PhaseBound logo (see [`ASSETS.md`](ASSETS.md)).

## Play

```bash
npm install
npm run dev
```

Before the first `npm run dev`, run `npm run build-navmesh` once: it builds the bots'
navigation meshes (about a minute; `npm run build` does it for you).

Other commands: `npm test` (unit tests), `npm run sim -- 300` (300 bot matches),
`npm run build` (production build), `npm run build-character -- kael` (prepares
`assets-src/characters/kael.glb` for the game; needs `ffmpeg`).

Open the address it prints (usually http://localhost:5173). After the intro you're in the lobby.
Its four tabs pick your **fighter** (turn them with the arrows, click one, or press ← →), your
**gun**, your **power** and the **island**; the card on the right shows your loadout. Press
**Deploy**: the dropship *Cindral* flies in from the sea and crosses the whole island. The doors
open after 3 s; press Space to dive out over the spot you want (anyone still aboard is dropped
before the far coast). In freefall, Space opens your parachute, or it opens itself 75 m above
the ground.

When the crosshair is already close to an enemy (within about a metre of their body, in range
and in sight), it locks on: the crosshair turns red, brackets frame them, and your shots go to
them. Far from everyone it does nothing, so it never pulls your aim onto someone you weren't
aiming at. Walk up to one of the island's cars and a **Drive** prompt appears.

| Key | Action |
| --- | --- |
| W A S D | Move |
| Mouse | Aim (click the game first to capture the mouse) |
| Left click or F | Shoot |
| Q | Use your power |
| Space | Jump; aboard the dropship, dive out; in freefall, open the parachute |
| E | Get into a car nearby (Drive), or out of it (Exit) |
| Esc | Free the mouse |

Driving: W A S D steer the car towards where you push (push behind you to reverse). A driver
can't shoot, but can be shot in the head through the glass; a fast car knocks people over.

### On a phone

Open the game on a phone (or add `?touch=1` on a laptop to try it): a joystick appears under
your left thumb, drag on the right to look, and use the round buttons to fire (hold and drag to
aim while firing), jump and use your power. **Auto** fires for you when the crosshair is on an
enemy, and the camera eases onto an enemy you're locked onto. Aboard the dropship the jump
button dives out; in freefall it opens the parachute. Near a car a **Drive** button appears. Play sideways; Deploy goes
full screen.

### Install it as an app

PhaseBound is a progressive web app. In Chrome or Edge, press **Install app** in the lobby (or
the install icon in the address bar); on Android, *Add to Home screen*; on iPhone, Safari's
Share menu then *Add to Home Screen*. Once visited, it starts even offline (`npm run build`
output only; the dev server doesn't register the service worker).

A laptop touchpad may ignore clicks while a key is held ("disable touchpad while typing"),
so you can't shoot while running. Turn that setting off, or shoot with **F**.

## Islands

| Island | What it is |
| --- | --- |
| Neon Verge | A skyscraper city at dusk: glass towers, avenues, a harbour |
| Greenhollow | Meadows, pine woods, farm villages and a ruined fort |
| Saltglass | Desert mesas and a sandstone town, blowing dust |
| Frostmere | A frozen lake, polar stations and cabins, falling snow |
| Cinder Isle | A volcano in a sea of lava, falling ash |
| Tidebreak Atoll | A ring of beach and palms round a shallow lagoon |

## Fighters

Each fighter has a signature gun and power, but any fighter can take any gun and any power.

| Fighter | Element | Role | Signature gun | Signature power |
| --- | --- | --- | --- | --- |
| Kael | Wind | Skirmisher | Hornet | Gale Step |
| Nyra | Stone | Anchor | Talon | Stone Ward |
| Vex | Fire (shoots fireballs) | Brawler | Breaker | Ember Nova |
| Mira | Tide | Medic | Longwatch | Tidemend |

## Guns

| Gun | Kind | Good at |
| --- | --- | --- |
| Talon | Assault rifle | Steady and accurate at any range |
| Hornet | SMG | Fast spray up close; you run 7% faster |
| Breaker | Shotgun | One heavy slug that ends fights inside 20 m; you run 5% faster |
| Longwatch | Marksman rifle | 25 damage a shot, flies 115 m; slow between shots |
| Lynx | Sidearm | A heavy pistol; you run 10% faster |

## Powers (Q)

| Power | What it does | Recharge |
| --- | --- | --- |
| Gale Step | Dash 10 m; bullets pass through you mid-dash | 5 s |
| Stone Ward | Raise a 6 m wall that blocks every bullet for 6 s | 7 s |
| Ember Nova | A 6.5 m ring of fire, up to 34 damage, throws enemies back | 7 s |
| Tidemend | Heal 16 health over 3 s; taking damage breaks it | 30 s |

## Watch the bots play

- `/?demo=vex` starts a match with a bot playing your fighter.
- `&map=verge` picks the island (`verge`, `greenhollow`, `saltglass`, `frostmere`, `cinder`, `tidebreak`).
- `&seed=5` makes it the same match every time.
- `&skip=30` jumps 30 seconds in (`&skip=0` to watch the flight, `&skip=5` the freefall).
- `&gun=longwatch&power=heal` picks the demo fighter's loadout.

## Balance

`npm run sim -- 300` plays 300 matches with no graphics, every fighter controlled by the bot AI,
and prints the win rate of each fighter, gun and power, and how long the drop takes. With 20
fighters, a fair pick wins about 5% of matches.

## How the code is laid out

| Path | Job |
| --- | --- |
| `src/config.ts` | Every tuning number: damage, speeds, zone timings, bots, camera, quality presets |
| `src/characters.ts` | The fighters and the powers |
| `src/weapons.ts` | The five guns |
| `src/maps.ts` | The six islands: shape, towns, building styles, colours, sky and weather |
| `src/sim/` | **The rules**, no rendering: `game.ts` (match, shooting, powers, damage), `physics.ts` (collision, via Rapier), `island.ts` and `buildings.ts` (island layouts), `zone.ts`, `fighter.ts`, `hitboxes.ts`, `rng.ts` |
| `src/nav/` | Bot path finding on Recast navigation meshes |
| `src/bots/` | The bot AI |
| `src/view/` | Everything drawn with three.js: islands, buildings, scenery, weather, fighters and their guns, the parachute, the dropship, clouds, zone, effects, the lobby stage |
| `src/ui/`, `src/input/`, `src/main.ts` | Lobby, HUD and install button; keyboard, mouse and touch controls; and the game loop that ties it together |
| `public/manifest.webmanifest`, `public/sw.js` | The installable app: its name, icons and offline cache |
| `scripts/build-navmesh.ts` | Builds each island's navigation mesh into `public/assets/navmesh/` |
| `scripts/simulate.ts` | Headless matches for testing and balancing, one worker per CPU core |
| `tests/` | Unit tests on the rules |

The rules run at a fixed 60 steps per second and the view draws smoothly in between, so the
game plays the same on a 30 Hz laptop and a 144 Hz monitor. Add `?debug=1` to the address to
see fps, draw calls and triangles, and `?quality=low|medium|high` to pick the graphics preset
(also in the lobby).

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
