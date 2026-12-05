# 08 · The island: Solenne

The world bible. All names and places are invented for this game. Run a quick web check on
any name before it's used publicly, to make sure no other game uses it.

## The story in four sentences

Long ago a ship like the *Cindral* crashed into the middle of Solenne, a busy island city.
Its broken core still leaks raw elemental energy, which blew wind along the northern
ridge, cracked open the stone to the west and woke the old volcano to the east. The city
was evacuated and left standing, empty and overgrown. Now fighters touched by that energy
are flown in by the crash ship's surviving sister to fight over what's left.

**Why a story at all:** it lets every district look different for a reason (a wind
district, a stone district, a fire district), gives the alien dropship a purpose, and
gives the fighters' powers a source.

## Shape and size

- About **500 m × 500 m** of playable land, an irregular island in a deep blue sea. Beyond
  the edge: open water, a hazy horizon, distant smaller islands as scenery.
- The ground rises from beaches in the south to cliffs in the north, with the crater
  roughly in the middle.
- The road network ties every district together, so driving distances (and running ones)
  make sense.

```
                    N
         ┌──────────────────────────────┐
         │  GALE RIDGE  ~ wind turbines │
         │      (cliffs, research base) │
         │ STONECUT ┐   ┌── THE HOLLOW ─┐ CINDER WORKS
         │ (quarry, │   │ crash crater, │ (geothermal plant,
         │  ruins)  │   │ alien wreck   │  steaming vents)
   W     │          └───┴───────────────┘                │  E
         │    LINDEN RISE        PORT VERRAN DOWNTOWN    │
         │    (suburb, school)   (skyscrapers, mall,     │
         │                        monorail)              │
         │         ══ coastal highway ═══ HARBOUR ═══     │
         │   beaches, pier       (cranes, cargo ship,    │
         └──────────────────────  lighthouse) ───────────┘
                    S
```

## Districts

### Port Verran Downtown: the skyscraper district (signature area)

The heart of the island's look. You see it from everywhere, and it's what the dropship
flies past.

- **6 to 8 towers, 60 m to 180 m tall,** each with its own silhouette: a glass tower with a
  twisted top, a stepped stone-and-bronze tower, a slim residential tower with balconies,
  a hotel with a rooftop pool, a broadcast tower with a mast.
- **The Spire** (the tallest, about 180 m): its base is a **three-storey mall and atrium**
  with escalators, shops and a fountain. All of it can be entered.
- **The Unfinished** (a tower under construction): open concrete floors, scaffolding,
  stairs and a crane. **Every floor can be climbed**, the best vertical fight on the map.
- **Sky bridge:** a glass walkway joining two towers at about 60 m.
- **Rooftops:** helipads, gardens, water tanks. You can land on them from the parachute,
  and **ziplines** run from some rooftops down to street level.
- **Elevators** in the main towers move between the lobby, a featured floor and the roof
  (see "What 'enter the buildings' means" below).
- **Streets:** a grid of 4-lane avenues, abandoned buses and cars, kiosks, metro stairs,
  bus shelters, neon signs (unlit, cracked), overgrown planters.
- **Monorail:** an elevated track loops around downtown on concrete pillars. The stopped
  train can be walked through.

### The Hollow: the crash crater (centre)

- A wide crater with the **half-buried alien wreck** sticking out at an angle. The hull is
  cracked open, and inside are **alien corridors** with glowing walls and a core chamber.
- Glowing crystal growths around the rim. Bridges and walkways from the old city cross it.
- The final zone isn't forced here, but the crater's shape gives great endgame fights when
  it happens.

### Gale Ridge: the wind district (north)

- High cliffs, a row of **giant wind turbines** (some broken, blades lying on the ground),
  bent trees all leaning one way, a cliffside research station with labs and a satellite dish.
- Long sight lines. The ridge road runs through a **tunnel** to the east.

### Stonecut: the stone district (west)

- A deep, terraced quarry. Its cuts have exposed **ancient carved ruins**: huge stairways,
  broken pillars, an old gate. Plus quarry cabins, conveyor belts and diggers.
- Fights happen at many different heights.

### Cinder Works: the fire district (east)

- A **geothermal power plant** built on steaming vents: cooling towers, big pipe runs you
  can walk on, a control room, a turbine hall.
- Orange glow at night, steam clouds you can hide in (they block sight, not bullets).

### Linden Rise: the suburb (south-west)

- Streets of 1 and 2-storey houses with gardens, fences and garages, plus a school, a petrol
  station, a church and a corner shop. **Every building here is fully enterable.**
- The most familiar-looking area, and the best for close fights room to room.

### The Harbour (south-east)

- A container yard (containers form a maze, some open), gantry cranes, warehouses, a **docked
  cargo ship** you can climb onto and walk through, and a **lighthouse** on the breakwater.

### The coast

- Sand beaches, rock coves, a wooden pier with a café, a coastal highway with guard rails.

## Roads and travel

- **Coastal highway** circling most of the island.
- **Elevated expressway** from the highway into downtown, with on-ramps you can walk up.
- **A river** from the crater to the sea, crossed by three bridges (one collapsed).
- **The ridge tunnel** in the north.
- Vehicles to drive are **not** in scope yet. Wrecked cars and buses are cover.

## What "enter the buildings" means

| Building | Enterable |
| --- | --- |
| Houses, shops, school, church, petrol station, cabins, warehouses, labs, control room | **Every room** |
| Mall at the base of the Spire | All three storeys |
| The Unfinished | **Every floor**, stairs all the way up |
| Other towers | The lobby, one featured floor (offices, a hotel floor, an apartment floor) and the roof. Reached by stairs and elevator |
| Cargo ship, monorail train, alien wreck | Their interiors |

**Why not every floor of every tower:** a 40-storey tower with full interiors is thousands of
rooms nobody visits, and it would blow the download and performance budgets. The towers'
other floors are shown with **interior mapping**, a shader technique that makes each window
look into a convincing 3D room without modelling it. From outside the towers look full,
and the floors you can enter are the ones worth fighting on.

## Looks

- **Palette:** sun-faded concrete, warm sandstone, rust, teal glass, overgrown green.
  Ember orange is reserved for the alien tech (wreck, dropship, crystals) and the zone.
- **Time of day per match:** golden morning, harsh noon, dusk with the towers lit by a low
  sun and the crater glowing.
- **Signs of life gone:** abandoned cars, open doors, curtains moving, flocks of birds that
  scatter when shots ring out.

## Build order (so it's playable at every step)

The island is big. It gets built in slices, each one playable and inside budget:

1. **Greybox the whole island:** terrain, roads, every building as plain blocks with the right
   size, doors and floors. Bots and the drop work on it. This is where layout gets fixed,
   while it's still cheap to change.
2. **Art slice 1: Linden Rise + downtown streets + the Spire's mall.** Proves the building
   kit, the tower look and interior mapping.
3. **Art slice 2: the Hollow + the Unfinished + the sky bridge.**
4. **Art slice 3: Harbour + coast.**
5. **Art slice 4: Gale Ridge, Stonecut, Cinder Works.**

Districts not yet arted stay as tidy greybox, so the game is always complete and never
broken.
