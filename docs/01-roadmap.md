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

## P0 · Foundations (no visible change)

Why first: the current code is built for a flat arena with boxes. Towers with floors and
stairs, jumping, falling from 260 m and real hitboxes need a 3D physics world and a steady
simulation clock. Changing those under a game that already looks good would be much harder.

**Deliverables**
- Fixed-timestep simulation: rules always step at 60 Hz and rendering interpolates between
  steps. ([04-architecture.md](04-architecture.md#fixed-timestep))
- 3D physics behind a `Physics` interface, using Rapier if approved
  ([D1](06-decisions.md#d1-physics-engine)). The flat arena is rebuilt on it, so gameplay is unchanged.
- Match phases in the rules (lobby, flight, drop, battle, over), with damage switched by phase.
  For now the old arena starts in battle.
- Stance-based hitboxes (head, torso, legs), so headshots become possible.
- Asset loading: a glTF loader, a manifest, and a loading screen with real progress.
- Quality presets (Low, Medium, High) and a debug overlay with fps, draw calls and triangles
  (`?debug=1`).
- Move the remaining hard-coded numbers into config, as `AGENTS.md` rule 3 requires.
- GitHub Actions CI running typecheck, build and the sim ([D5](06-decisions.md#d5-ci-and-unit-tests)).

**Exit**
- [ ] Sim win rates are still near fair, and average match length is within 10% of before.
- [ ] Kael's dash can no longer pass through walls at 20 fps (checked with a test).
- [ ] The debug overlay shows real numbers in the browser.
- [ ] CI is green on GitHub.

---

## P1 · Movement and camera (grey boxes, no new art)

Why before art: feel is tuned fastest with simple shapes. Animations are then made to match
movement that is already right.

**Deliverables** (full spec in [03-movement-and-controls.md](03-movement-and-controls.md))
- Acceleration and friction, sprint, crouch, prone, jump, slide, vault.
- **Freefall and parachute movement** (spec in [07-match-flow.md](07-match-flow.md#3--drop)),
  tested by dropping from a tall test tower.
- Ziplines, elevators, doors (interact with F).
- Over-the-shoulder camera on a spring arm that never goes through walls, shoulder swap,
  aim-down-sights, smooth FOV changes.
- Recoil and spread.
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
- One shared humanoid skeleton. Every fighter uses it.
- Kael, Nyra and Vex as distinct, realistic people, built from licensed or self-made parts
  ([D2](06-decisions.md#d2-character-and-animation-source)).
- Animation state machine: everything in the animation list in 02, including freefall,
  parachute and landing, and each power's own move.
- The upper body bends toward where the fighter aims.
- **Weapons as real models held in the hands:** sidearm (everyone starts with one), SMG,
  rifle, shotgun, marksman rifle. Each has its own damage, fire rate, range, recoil and sound.
  Original designs and names ([02](02-art-direction.md#weapons)).
- Weapon switching, reloading, ammo. Every fighter gets a sidearm and one random weapon
  until loot arrives in P6.
- Powers keep working, each with its own animation.

**Exit**
- [ ] No foot sliding visible at normal camera distance in any direction.
- [ ] 8 animated, armed fighters on screen at once stay inside the performance budget.
- [ ] Each fighter is recognisable from behind at 30 m.
- [ ] Sim still fair, with weapons.

---

## P3 · Island greybox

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
- Flight across the island on a random path, an 8 s countdown, the drop.
- Freefall 3 s, auto parachute, gliding, landing anywhere including rooftops.
- Bots choose landing spots and spread across districts.
- Streaming: map detail loads around where you're gliding, so you land in a fully detailed
  area.
- The sim plays the whole flow from flight to the last fighter.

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
  dropship's hum, wind in freefall, zone hum, the city's ambient sound.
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

## P8 · Online multiplayer (separate project, needs a server)

- A Node server runs the same rules code, including the lobby and the drop. Players send
  inputs, the server sends state, and clients predict their own movement.
- The parent `Mannie Tech/AGENTS.md` security rules apply to the server from day one.
