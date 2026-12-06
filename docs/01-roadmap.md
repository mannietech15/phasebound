# 01 · Roadmap

Nine phases, in this order. Each phase ships a playable game and ends with a checked exit
list. **Do not start a phase until the one before it meets its exit list**, because each one builds
on the last: animation needs the movement states, the drop needs the island, polish needs
everything.

Every phase also keeps passing the standing checks from `AGENTS.md`: typecheck, build, and
`npm run sim -- 300` (all matches end, win rates near fair).

```
P0 Foundations ─▶ P1 Movement & camera ─▶ P2 Humans & weapons ─▶ P3 Island greybox
                                                                       │
 P8 Online ◀─ P7 Mobile ◀─ P6 Loot & combat ◀─ P5 Island art & light ◀─ P4 Dropship & drop
```

The moment the game starts to feel like the finished thing is the end of **P4**: you stand
in the dropship lobby, fly over the island, fall, glide, and land among real buildings.
It's greybox at that point, but the whole loop works. P5 makes it beautiful.

---

## P0 · Foundations (no visible change) · **done**

Why first: the current code is built for a flat arena with boxes. Towers with floors and
stairs, jumping, falling from 260 m and real hitboxes need a 3D physics world and a steady
simulation clock. Changing those under a game that already looks good would be much harder.

**Delivered**
- [x] Fixed-timestep simulation: rules always step at 60 Hz (`SIM_STEP`) and the view draws
  between the last two steps. ([04-architecture.md](04-architecture.md#fixed-timestep))
- [x] Rules split from rendering: `src/sim/` and `src/bots/` create no meshes; everything drawn
  lives in `src/view/`. The rules tell the view about hits, impacts and powers through events.
- [x] 3D physics behind a `Physics` interface, using Rapier ([D1](06-decisions.md#d1-physics-engine)).
  Moves are swept, so nothing passes through walls at any frame rate.
- [x] Match phase in the rules (`battle`, `over`) and one `canBeHurt()` check for all damage.
- [x] Hitboxes (head, torso, legs) and headshots at 1.75× damage. For now they fill the same
  cylinder the old fighters used, so the game feels the same; P2 gives them human proportions.
- [x] Loading screen while the physics engine downloads (a separate 1.7 MB file, so the page
  appears first), with a clear message if it can't start.
- [x] Quality presets (Low, Medium, High) in the menu and `?quality=`, and `?debug=1` showing
  fps, worst frame, draw calls, triangles and memory.
- [x] Every remaining hard-coded number moved into `src/config.ts`.
- [x] Vitest unit tests on the rules, and GitHub Actions CI running audit, typecheck, tests,
  build and the sim ([D5](06-decisions.md#d5-ci-and-unit-tests)).
- [x] The sim runs one worker per CPU core and fails if any match never ends.

**Moved to P2:** the glTF model loader and asset manifest. There is no model to load until the
human characters arrive, and a loader with nothing to load would be untested code.

**Exit**
- [x] Sim win rates near fair, match length within 10% of before (46 s → 47 s).
- [x] Kael's dash can't pass through walls, even with 1/20 s steps (a test).
- [x] The debug overlay shows real numbers in the browser.
- [x] CI is green on GitHub (first run: audit, typecheck, tests, build and sim all passed).

**Things P0 found and fixed along the way**
- Moving sideways and down in one physics call let fighters sink through the floor while
  pushing into a wall, then get stuck. Moves are now split (a regression test covers it).
- Rapier's snap-to-ground nearly doubles the cost of each move and does nothing on flat
  ground, so it's off until P1 brings stairs and slopes.
- The more accurate wall and bullet physics made Nyra stronger (15.6% over 1,000 matches).
  Retuned: Nyra 130 → 120 health, Kael 85 → 90.

---

## P1 · Movement and camera (grey boxes, no new art)

Why before art: feel is tuned fastest with simple shapes. Animations are then made to match
movement that is already right.

**Deliverables** (full spec in [03-movement-and-controls.md](03-movement-and-controls.md))
- Acceleration and friction, sprint, crouch, prone, jump, slide, vault.
- **Parachute movement** (spec in [07-match-flow.md](07-match-flow.md#3--drop)),
  tested by dropping from a tall test tower.
- Ziplines, elevators, doors (interact with F).
- Over-the-shoulder camera on a spring arm that never goes through walls, shoulder swap,
  aim-down-sights, smooth FOV changes.
- Recoil and spread.

**Done so far:** jump (1.1 m, no double jump, 0.1 s coyote time and input buffering, tested).
The fence became a 2.2 m palisade so a jump can't clear it. Bots don't jump yet.
- Bots use the new moves.
- A test course map (`?map=course`): stairs, a slope, low walls, a window to vault, a
  corridor, a door, a 60 m tower with an elevator and a zipline.

**Exit**
- [ ] Every row of the feel checklist in 03 passes when played by the owner.
- [ ] The camera never shows the inside of a wall on the test course.
- [ ] Sim still fair.

---

## P2 · Human characters and weapons

**Deliverables** ([02-art-direction.md](02-art-direction.md#characters))
- Asset loading: the glTF loader and a manifest of what to load, with real progress on the
  loading screen (moved here from P0).
- One shared humanoid skeleton. Every fighter uses it.
- Kael, Nyra and Vex as distinct, realistic people, built from licensed or self-made parts
  ([D2](06-decisions.md#d2-character-and-animation-source)).
- Animation state machine: everything in the animation list in 02, including parachute
  and landing, and each power's own move.
- The upper body bends toward where the fighter aims.
- **Weapons as real models held in the hands:** sidearm (everyone starts with one), SMG,
  rifle, shotgun, marksman rifle. Each has its own damage, fire rate, range, recoil and sound.
  Original designs and names ([02](02-art-direction.md#weapons)).
- Weapon switching, reloading, ammo. Every fighter gets a sidearm and one random weapon
  until loot arrives in P6.
- Powers keep working, each with its own animation.

**Started early (December 2026):** the first human body is in the game.
- Kael was generated with Autodesk Flow Studio (Wonder 3D, Text to 3D) and is prepared by
  `npm run build-character -- kael`: PNG textures to JPEG, 7.05 MB down to 1.66 MB.
- The model came without a skeleton (rigging costs more credits than the free plan has), so
  `src/view/body-model.ts` rigs it on load: 17 bones at joints measured on the T-pose, skin
  weights by distance to each bone. A procedural rifle hold and run cycle drive it.
- Nyra and Vex share Kael's body with the suit recoloured in the shader, until they have
  their own models.
- Second pass: knees, feet and hips now follow a real walk/run/jump cycle (each leg aligned
  in world space, so neither leg flares sideways), finger bones curl round the rifle, and
  two-bone IK puts both hands on it while the chest turns to the aim.
- The rifle is a real model (`src/view/weapon-model.ts`), with recoil.
- Effects rewritten (`src/view/effects.ts`, `particles.ts`): two particle pools in one draw
  call each, glowing tracers in the shooter's colour, muzzle flashes, impact sparks, and Vex
  shoots fireballs that leave a flame trail. Ember Nova is now a fireball explosion with a
  shock ring, embers, smoke and a scorch mark.
- A fourth fighter, Mira (Tide), heals with Tidemend. She reuses Kael's model with a female
  figure made in code (vertex morph, hair, violet suit) until she has her own model.
- **Still to do here:** a real rig and animation clips (Blender + CC0 animations), the triangle
  budget (the model is 39,925, the budget 15k to 25k, with no Low-preset LOD yet), and
  committing the model, which waits on its licence (see `ASSETS.md`).

**Exit**
- [ ] No foot sliding visible at normal camera distance in any direction.
- [ ] 8 animated, armed fighters on screen at once stay inside the performance budget.
- [ ] Each fighter is recognisable from behind at 30 m.
- [ ] Sim still fair, with weapons.

---

## P3 · Island greybox

**Progress (December 2026): six playable islands replace the flat arena.** The owner asked for
six islands instead of one ([D3](06-decisions.md#d3-island-size-and-player-count)). Built so far:
- `src/sim/island.ts` makes each island from `src/maps.ts`: noise coastline, hills, mesas,
  volcano peaks, lagoons or a frozen lake, flattened towns on a street grid or scattered,
  roads between towns, and cover (cars, containers, crates, stone walls).
- `src/sim/buildings.ts`: enterable buildings in 11 styles, from glass towers to cabins, with
  doors, open windows, floors, two-lane stairs and reachable flat roofs. Physics and the view
  read the same boxes.
- Bot navigation with Recast ([D6](06-decisions.md#d6-bot-navigation)): bots path through doors,
  up stairs and onto roofs, and sometimes climb on purpose.
- 20 fighters, spawned spread out on dry land; the zone shrinks towards points on land.
- The view: per-island sky, light, fog and weather (snow, ash, dust), sea or lava, paved towns,
  road ribbons, merged building meshes, instanced cars, trees, rocks and camera-following
  grass. Medium preset, measured in headless Chrome: 90 to 200 draw calls and 0.9M to 1.6M
  triangles including the shadow pass, depending on the island.
- A 3D lobby (fighters on a turntable, island picker) and the PhaseBound intro.

Still to do for the exit list: the owner playtest, and the benchmark path on a real laptop.

**Deliverables** ([08-the-island.md](08-the-island.md))
- The whole island of Solenne as greybox: terrain, coast, roads, the river, every district,
  every building as plain blocks at true size with real doors, stairs, floors and roofs.
  Towers include their enterable floors, elevators and ziplines.
- Collision for all of it, and bot navigation through buildings and over terrain
  ([D6](06-decisions.md#d6-bot-navigation)).
- Match size raised to fit the island ([D3](06-decisions.md#d3-map-size-and-player-count)), and
  the zone retuned.
- For now, fighters spawn on the ground, spread out.

**Exit**
- [ ] A bot can reach any open spot from any other, including rooftops and upper floors, in the sim.
- [ ] Owner playtest: each district plays differently and none is a dead zone.
- [ ] Medium preset at 60 fps on the benchmark path.

---

## P4 · The dropship and the drop

**Deliverables** ([07-match-flow.md](07-match-flow.md))
- The *Cindral* dropship: exterior and interior (lobby hall, glass floor, drop gates,
  holo-table), first as greybox, then modelled.
- The lobby: walk around safely with bots, practice targets, countdown, Ready button.
- Flight across the island on a random path, a 3 s countdown, the drop (D9).
- A freefall dive, then the parachute (yours to open, or it opens itself at 75 m), gliding,
  landing anywhere including rooftops.
- Bots choose landing spots and spread across districts.
- Streaming: map detail loads around where you're gliding, so you land in a fully detailed
  area.
- The sim plays the whole flow from flight to the last fighter.

**Progress (December 2026)**
- Built: the *Cindral* exterior (seed-pod hull, glowing seams, three spinning rings), the
  flight on a seeded random line, a 3 s countdown (D9), the freefall dive with an optional
  parachute that opens itself at 75 m, the canopy model, the dive and canopy poses, a cloud
  layer the ship flies through, bots choosing landing spots, and the sim playing the whole flow.
- Still to do: the walkable interior lobby, the holo-table, streaming.

**Exit**
- [ ] From pressing Play to landing, no visible pop-in at your landing spot on Medium.
- [ ] Drop to landing takes 25 to 40 s on average in the sim.
- [ ] In the sim, no district gets more than 35% of landings.
- [ ] Nobody takes damage before landing (a test).

---

## P5 · Island art, light, effects and sound

The island gets built for real, in the slices set out in [08](08-the-island.md#build-order-so-its-playable-at-every-step).

- Modular building kit, skyscrapers with interior-mapped windows, terrain materials,
  instanced vegetation and props, the alien wreck.
- HDR sky lighting, cascaded shadows, ambient occlusion, bloom for powers and alien tech,
  tone mapping, three time-of-day presets.
- Effects for each power, muzzle flashes, tracers, impacts per surface, parachute trails.
- Positional sound: footsteps by surface, weapons with distance falloff, powers, the
  dropship's hum, wind while gliding, zone hum, the city's ambient sound.
- HUD redesign: minimap with the zone, compass, hit markers, damage numbers.

**Exit (per slice)**
- [ ] Inside the performance and download budgets in 02.
- [ ] Owner screenshot review: "it looks like a real place".

---

## P6 · Loot and combat depth (scope set by [D7](06-decisions.md#d7-weapons-and-loot))

- Ground loot in buildings: weapons, ammo, armour, medkits, a simple inventory.
- Better loot in riskier places (tower tops, the wreck, the cargo ship).
- Bots loot, heal and choose weapons by range.
- A full balance pass in the sim: fighters, weapons, loot spread.

## P7 · Mobile controls (priority set by [D8](06-decisions.md#d8-mobile))

- Virtual joystick, look by dragging, on-screen buttons you can move, an auto-fire option,
  gyro aim. Low preset tuned for phones.

**Brought forward (December 2026, [D8](06-decisions.md#d8-mobile)):** done: the floating
joystick, drag-to-look, round buttons, auto-fire, aim assist, vibration, phone layouts for the
lobby and HUD, and the installable PWA (manifest, service worker, icons). Still to do: buttons
you can move, gyro aim, tuning the Low preset on a real phone.

## P8 · Online multiplayer (separate project, needs a server)

- A Node server runs the same rules code, including the lobby and the drop. Players send
  inputs, the server sends state, and clients predict their own movement.
- The parent `Mannie Tech/AGENTS.md` security rules apply to the server from day one.
