# 01 · Roadmap

Seven phases, in this order. Each phase ships a playable game and ends with a checked exit
list. **Do not start a phase until the one before it meets its exit list**, because each one builds
on the last: animation needs the movement states, the world needs the physics, polish needs the
world.

Every phase also keeps passing the standing checks from `AGENTS.md`: typecheck, build, and
`npm run sim -- 300` (all matches end, win rates near fair).

```
P0 Foundations ─▶ P1 Movement & camera ─▶ P2 Human characters ─▶ P3 The map
                                                                   │
              P6 Mobile ◀─ P5 Weapons & loot ◀─ P4 Light, effects, sound ◀┘
                                                   (P7 Online multiplayer: separate project)
```

---

## P0 · Foundations (no visible change)

Why first: the current code is built for a flat arena with boxes. Buildings with floors and
stairs, jumping and real hitboxes need a 3D physics world and a steady simulation clock.
Changing those under a game that already looks good would be much harder.

**Deliverables**
- Fixed-timestep simulation: rules always step at 60 Hz and rendering interpolates between
  steps. Today the step size follows the frame rate, which makes fast things (the dash) behave
  differently on slow machines. ([04-architecture.md](04-architecture.md#fixed-timestep))
- 3D physics behind a `Physics` interface, using Rapier if approved
  ([D1](06-decisions.md#d1-physics-engine)). The flat arena is rebuilt on it, so gameplay is unchanged.
- Stance-based hitboxes (head, torso, legs) in the rules, so headshots become possible.
- Asset loading: a glTF loader and a manifest of what to load, with a loading screen that shows
  real progress.
- Quality presets (Low, Medium, High) and a debug overlay showing fps, draw calls and triangles
  (`?debug=1`).
- Move the remaining hard-coded numbers into config, as `AGENTS.md` rule 3 requires.
- GitHub Actions CI running typecheck, build and the sim ([D5](06-decisions.md#d5-ci-and-unit-tests)).

**Exit**
- [ ] Sim win rates are still near fair, and average match length is within 10% of before.
- [ ] Kael's dash can no longer pass through walls at 20 fps (checked with a sim test).
- [ ] The debug overlay shows real numbers in the browser.
- [ ] CI is green on GitHub.

---

## P1 · Movement and camera (grey boxes, no new art)

Why before art: feel is tuned fastest with simple shapes. Animations are then made to match
movement that is already right, not the other way round.

**Deliverables** (full spec in [03-movement-and-controls.md](03-movement-and-controls.md))
- Acceleration and friction instead of instant speed changes.
- Sprint, crouch, prone, jump, slide, vault over low cover.
- Over-the-shoulder camera on a spring arm that never goes through walls, shoulder swap,
  aim-down-sights zoom, smooth FOV changes.
- Recoil and spread that grow while firing and recover after.
- Bots use the new moves: crouch behind cover, sprint to the zone, jump over obstacles.
- A test course map (`?map=course`): stairs, a slope, low walls, a window to vault, a corridor.

**Exit**
- [ ] Every row of the feel checklist in 03 passes when played by the owner.
- [ ] The camera never shows the inside of a wall on the test course.
- [ ] Sim still fair.

---

## P2 · Human characters

**Deliverables** ([02-art-direction.md](02-art-direction.md#characters))
- One shared humanoid skeleton. Every fighter uses it, so every animation works on every fighter.
- Kael, Nyra and Vex as distinct people: different body, outfit, hair and colours, built from
  licensed or self-made parts ([D2](06-decisions.md#d2-character-and-animation-source)).
- Animation state machine: idle, 8-direction walk and run, sprint, crouch, prone, jump
  (start, air, land), slide, vault, fire, reload, hit reaction, death, plus each power's own move.
- The upper body bends toward where the fighter aims, layered on top of the legs' movement.
- Hit flash replaced by a hit reaction and a blood-free impact effect.

**Exit**
- [ ] Moving in all 8 directions shows no foot sliding visible at normal camera distance.
- [ ] 8 animated fighters on screen at once stay inside the performance budget.
- [ ] Screenshot review: each fighter recognisable from behind at 30 m.

---

## P3 · The map

**Deliverables** ([02-art-direction.md](02-art-direction.md#the-world))
- Map v1, roughly 400 m × 400 m ([D3](06-decisions.md#d3-map-size-and-player-count)): a small
  town at the centre, a road network, a farm, a quarry, a radio hill, woods and open fields.
- Terrain from a heightmap, with painted ground layers (grass, dirt, asphalt, rock).
- Modular building kit (walls, floors, doors, windows, stairs, roofs) giving 6 to 10 house
  types, most with interiors you can enter.
- Instanced trees, grass, rocks, fences, cars (wrecks only, not drivable), street lights.
- Separate simple collision shapes for everything, kept out of the visual meshes.
- Bot navigation through buildings and over terrain using a navigation mesh
  ([D6](06-decisions.md#d6-bot-navigation)), since steering straight at targets fails indoors.
- Spawn by dropping from the sky with a glide, picking where to land.
- Match size raised to fit the map (see D3), and the zone retuned for it.

**Exit**
- [ ] A bot can travel from any open spot to any other, including upstairs rooms, in the sim.
- [ ] Medium preset stays at 60 fps while flying over the town on the benchmark path.
- [ ] First load under the download budget in 02.

---

## P4 · Light, effects and sound

- HDR sky lighting, cascaded shadows, ambient occlusion, bloom for the powers, tone mapping.
- Time-of-day presets (morning, noon, dusk) chosen per match.
- Effects for each power that read clearly at a distance, plus muzzle flash, tracers, impacts
  on each surface type, footstep dust.
- Positional sound: footsteps by surface, shots with distance falloff, powers, zone hum,
  ambient wind and birds. All licensed and listed in `ASSETS.md`.
- HUD redesign: minimap with the zone, compass, damage numbers, hit markers.

**Exit**
- [ ] Each power is recognisable by sound alone with your eyes closed.
- [ ] Every preset stays inside its fps budget on the benchmark path.

---

## P5 · Weapons and loot (scope set by [D7](06-decisions.md#d7-weapons-and-loot))

- 4 to 5 original weapon types (pistol, SMG, rifle, shotgun, marksman), ground loot,
  ammo, armour and medkits, a simple inventory.
- Loot spawns tied to the map's buildings.
- Bots loot, heal and choose weapons by range.
- A full balance pass in the sim: fighters and weapons.

## P6 · Mobile controls (priority set by [D8](06-decisions.md#d8-mobile))

- Virtual joystick, look by dragging, on-screen buttons that can be moved around, auto-fire
  option, gyro aim option. Low preset tuned for phones.

## P7 · Online multiplayer (separate project, needs a server)

- A Node server runs the same rules code. Players send inputs, the server sends state, and
  clients predict their own movement. This is why the rules must stay free of rendering code.
- The parent `Mannie Tech/AGENTS.md` security rules apply to the server from day one.
