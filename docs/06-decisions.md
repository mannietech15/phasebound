# 06 · Decisions

Choices that need the owner's approval before the work that depends on them starts. `AGENTS.md`
requires asking before new dependencies and big decisions, so they live here. Each one has a
recommendation; change the **Status** line to record the answer.

| # | Decision | Needed by | Status |
| --- | --- | --- | --- |
| D1 | Physics engine | P0 | Open |
| D2 | Character and animation source | P2 | Open |
| D3 | Map size and player count | P3 | Open |
| D4 | Large source files | P2 | Open |
| D5 | CI and unit tests | P0 | Open |
| D6 | Bot navigation | P3 | Open |
| D7 | Weapons and loot | P5 | Open |
| D8 | Mobile | P6 (or earlier) | Open |

---

## D1 · Physics engine

**Question:** what handles 3D collision, stairs, slopes and raycasts?

| Option | For | Against |
| --- | --- | --- |
| **Rapier** (`@dimforge/rapier3d-compat`) | Character controller built in, fast, runs in browser and Node, three.js has an example integration | New dependency (~2 MB WebAssembly), an async start-up step |
| Write our own | No dependency, full control | Character controller on triangle meshes is weeks of tricky work |
| Keep 2D circles and boxes | Nothing to do | No floors, stairs, jumping or terrain: blocks the whole plan |

**Recommendation:** Rapier, used only through our `Physics` interface.
**Status:** Open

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
**Status:** Open

## D3 · Map size and player count

| Option | Fighters | Match length | For | Against |
| --- | --- | --- | --- | --- |
| 250 m × 250 m | 12 | 5 to 7 min | Fast to build, light to run | Feels small |
| **400 m × 400 m** | 16 to 20 | 8 to 12 min | Room for town, farm, quarry, hill | More art, more bots to simulate |
| 1 km × 1 km | 40+ | 15+ min | Big BR feel | Too much art and too heavy for a browser now |

**Recommendation:** 400 m × 400 m with 16 fighters, raised later if performance allows.
**Status:** Open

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
**Status:** Open

## D6 · Bot navigation

**Question:** how do bots find paths through buildings and terrain?

| Option | For | Against |
| --- | --- | --- |
| A navigation mesh library (Recast family, for example the `recast-navigation` JS port) | Industry-standard approach | New dependency; **exact package to be verified before proposing** |
| Our own grid + A* on the collision data | No dependency, easy to understand | Weak indoors and on stairs; more work to get right |

**Recommendation:** evaluate a Recast port in P3 and fall back to grid A* if it doesn't run in
the Node sim.
**Status:** Open

## D7 · Weapons and loot

**Question:** keep one gun for everyone, or add looting and weapon types?
**Recommendation:** add them in P5 (original weapon types, no real-world brand names). It is
what makes a battle royale replayable.
**Status:** Open

## D8 · Mobile

**Question:** is phone play a priority?
**Recommendation:** keep P6 after P5, but test the Low preset on a phone at every phase exit
so it never becomes impossible.
**Status:** Open
