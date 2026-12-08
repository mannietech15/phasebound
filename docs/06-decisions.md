# 06 · Decisions

Choices that need the owner's approval before the work that depends on them starts. `AGENTS.md`
requires asking before new dependencies and big decisions, so they live here. Each one has a
recommendation; change the **Status** line to record the answer.

| # | Decision | Needed by | Status |
| --- | --- | --- | --- |
| D1 | Physics engine | P0 | Approved: Rapier |
| D2 | Character and animation source | P2 | Open |
| D3 | Island size and player count | P3 | Decided: 750 m, 20 fighters |
| D4 | Large source files | P2 | Open |
| D5 | CI and unit tests | P0 | Approved: CI + Vitest |
| D6 | Bot navigation | P3 | Approved: Recast navigation meshes |
| D7 | Weapons and loot | P2 (weapons), P6 (loot) | Weapons decided (picked in the lobby); loot open |
| D8 | Mobile | P7 (or earlier) | Decided: phones are a target now, plus an installable PWA |
| D9 | Parachute timing | P1 | Changed by the owner: freefall, optional parachute, auto-open |
| D10 | Fighter roster size | P2 | Decided: 4 now, grow to 6+ |

---

## D1 · Physics engine

**Question:** what handles 3D collision, stairs, slopes and raycasts?

| Option | For | Against |
| --- | --- | --- |
| **Rapier** (`@dimforge/rapier3d-compat`) | Character controller built in, fast, runs in browser and Node, three.js has an example integration | New dependency (~2 MB WebAssembly), an async start-up step |
| Write our own | No dependency, full control | Character controller on triangle meshes is weeks of tricky work |
| Keep 2D circles and boxes | Nothing to do | No floors, stairs, jumping or terrain: blocks the whole plan |

**Recommendation:** Rapier, used only through our `Physics` interface.
**Status:** Approved by the owner

## D2 · Character and animation source

**Question:** where do the human models and animations come from?

| Option | For | Against |
| --- | --- | --- |
| **CC0 base + our own outfits in Blender** | Legally clean, we own the result, distinct fighters | Needs Blender learning time |
| CC0 characters as they are | Fastest | Other games use the same packs, so ours look generic |
| Commission an artist | Best quality and uniqueness | Costs money; needs a written rights agreement |

Animations: CC0 animation packs first, retargeted onto our one skeleton. Mixamo only if its
terms are confirmed to allow shipping the files in a web game.

**Recommendation:** a CC0 base body with our own outfits, plus CC0 animations. Commission
later if the game takes off.
**Status:** In progress. The owner generated Kael with Autodesk Flow Studio (Wonder 3D, free
plan). Whether its terms allow shipping the model in a public repo and a public game is not
confirmed yet, so the model stays out of git until it is. Animations: still open (CC0 packs
are the plan).

## D3 · Island size and player count

The island design in [08-the-island.md](08-the-island.md) assumes about 500 m × 500 m.

| Option | Fighters | Match length | For | Against |
| --- | --- | --- | --- | --- |
| 350 m × 350 m (fewer districts) | 12 | 6 to 8 min | Faster to build, lighter to run | Drops crowd together; loses districts |
| **500 m × 500 m** | 20 | 10 to 14 min | Room for every district, the drop spreads people out | More art; 20 animated bots to simulate |
| 1 km × 1 km | 40+ | 15+ min | Big BR feel | Too much art and too heavy for a browser now |

**Recommendation:** 500 m × 500 m with 20 fighters. Measure in P3 and drop to 16 if the
Medium preset can't hold 60 fps.
**Status:** Decided by the owner (December 2026): **750 m × 750 m with 20 fighters**, with
buildings players can enter. Larger than recommended, so streaming and the Low preset need
extra care; measure in P3 and cut detail (not size) if Medium can't hold 60 fps.

**Six islands (December 2026):** the owner asked for six islands to choose from in the lobby
instead of the single island Solenne: a skyscraper city, an improved version of the green
landscape, and four more. They live in `src/maps.ts`: Neon Verge (city at dusk), Greenhollow
(meadows, farms, a ruined fort), Saltglass (desert mesas), Frostmere (frozen lake, polar
stations), Cinder Isle (a volcano in a sea of lava) and Tidebreak Atoll (a lagoon ring). Each
is about 750 m across with 20 fighters. Each layout is fixed, so its navigation mesh can be
built ahead of time; the match seed only changes spawns, the zone and the bots.

## D4 · Large source files

| Option | For | Against |
| --- | --- | --- |
| **Git LFS for `assets-src/`** | Everything in one repo | GitHub's free LFS storage and bandwidth are limited |
| Keep sources outside git (cloud drive) | No repo bloat | Easy to lose, not versioned |

**Recommendation:** Git LFS, and watch the quota.
**Status:** Open

## D5 · CI and unit tests

**Question:** add GitHub Actions CI (typecheck, build, sim) and a unit test runner?
**Recommendation:** Yes to CI (no new dependency). For unit tests, Vitest, which shares Vite's
config. That's a new dev dependency; its version will be checked when it's added.
**Status:** Approved by the owner

## D6 · Bot navigation

**Question:** how do bots find paths through buildings and terrain?

| Option | For | Against |
| --- | --- | --- |
| A navigation mesh library (Recast family, for example the `recast-navigation` JS port) | Industry-standard approach | New dependency; **exact package to be verified before proposing** |
| Our own grid + A* on the collision data | No dependency, easy to understand | Weak indoors and on stairs; more work to get right |

**Recommendation:** evaluate a Recast port in P3 and fall back to grid A* if it doesn't run in
the Node sim.

**Decision (December 2026):** the owner approved Recast. We use `@recast-navigation/core` (runtime)
and `@recast-navigation/generators` (build time only), version 0.44.0, MIT, pinned exactly. Its
WebAssembly is embedded in the package, so it runs in the browser and in the Node sim alike.
`npm run build-navmesh` builds one tiled navigation mesh per island from the same triangles the
physics uses (0.2 m cells, so doors and stair lanes stay open) and saves it to
`public/assets/navmesh/`. The files are generated and git-ignored; CI and `npm run build` make them,
and skip islands whose fingerprint hasn't changed. Bots path through doors, up stairs and onto
roofs; without a mesh they fall back to walking straight.
**Status:** Approved

## D7 · Weapons and loot

**Weapons: decided by the owner (yes).** Five original weapon families held by realistic
characters, arriving in P2 (see [02](02-art-direction.md#weapons)).
**Still open: loot.** Recommendation: ground loot in buildings in P6, with better loot in
riskier places.

**Changed by the owner (December 2026):** the lobby has an Arsenal tab, so you pick your gun
(and your power) before the match. Any fighter carries any of the five guns (Talon assault
rifle, Hornet SMG, Breaker shotgun, Longwatch marksman rifle, Lynx sidearm, in
`src/weapons.ts`) and any of the four powers; each fighter has a signature pair that is the
default. Bots pick at random. When loot arrives in P6, the lobby pick becomes your starting gun.

**Changed again by the owner (December 2026):** every gun fires **one bullet** per shot (the
Breaker is now a heavy slug, not a spray of pellets), and aiming gets a lock-on assist that
only acts when the crosshair is already close to an enemy (`AIM_ASSIST` in `src/config.ts`).
**Status:** Weapons decided (picked in the lobby); loot open

## D8 · Mobile

**Question:** is phone play a priority?
**Recommendation:** keep P7 after P6, but test the Low preset on a phone at every phase exit
so it never becomes impossible.

**Decided by the owner (December 2026):** PhaseBound is a phone game at heart, developed in a
laptop browser. Touch controls and an installable app (PWA) come in now, ahead of P7's other
items. Built: a floating joystick, drag-to-look, round fire (two), jump, power with a recharge
ring, auto-fire, light aim assist and vibration, the Low preset by default on phones, layouts
for a phone held either way, full screen and landscape on Deploy, a web app manifest, a
hand-written service worker (no new dependency) and app icons drawn from the logo.
**Status:** Decided

## D9 · Parachute timing

**The brief:** "instant deploy of parachute … after 3 sec".
**First decision:** the parachute opens the moment you leave the ship.

**Changed by the owner (December 2026):** "after 3 sec, everyone falls out from the moving
aircraft automatically and they fall out like divers … they can launch their parachute if they
want to … if they haven't, it should launch by itself" close to the ground. So: the doors open
3 s after take-off, everyone dives head first, Space (or the parachute button on a phone)
opens the canopy, and it opens by itself 75 m above whatever is below
([07](07-match-flow.md#3--drop)).

**Changed again by the owner (December 2026):** the aircraft "should start from the end to the
other end", and jumping is the player's choice ("Jump any time"). So: the route now starts out
at sea and crosses the whole island, the doors open at 3 s, each fighter dives whenever they
press jump, and at the last call (70% of the way across past the middle) anyone still aboard
is dropped. Bots choose a landing spot along the route and jump when the ship nears it.
**Status:** Decided

## D10 · Fighter roster size

**Question:** a 20-fighter match with only 3 fighters means each one appears about 7 times.
**Recommendation:** keep 3 for P2 to prove the pipeline, then grow to 6 (three new elements,
designed from scratch) before P5. One shared skeleton keeps each new fighter cheap.
**Status:** Decided (December 2026). The owner asked for a fourth fighter now: Mira (Tide,
heals). Keep growing to 6 or more before P5; every new fighter is original.
