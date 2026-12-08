# 07 · Match flow: the dropship, the lobby and the drop

Every match starts the same way. You stand inside an alien dropship with the other
fighters, it carries you over the island, the floor opens, and everyone falls. This doc
defines that sequence exactly. Every number is a starting value in config.

```
 LOBBY ──────▶ FLIGHT ──────▶ DROP ──────────────────────────────▶ BATTLE ─────▶ OVER
 inside the     ship crosses    floor gates open                     zone timer     last one
 docked ship,   the island,     ├ freefall dive, steer                already        standing
 nobody can     3 s countdown   ├ parachute: Space, or itself at 75 m running
 be hurt                        └ land, weapon up
```

## The dropship: the *Cindral*

An alien craft, not a human aeroplane. **It is our own design.**

- **Shape:** a long, smooth hull like a seed pod, about 70 m from nose to tail. Dark
  ceramic plates with glowing ember-coloured seams between them. It has no wings and no
  jets. Three floating rings around the rear hull spin slowly and glow brighter when it
  accelerates.
- **Sound:** a deep, steady hum that rises in pitch when the rings spin up. There's no
  engine roar.
- **Inside:** one long hall (the lobby, about 40 m × 14 m), with a ribbed ceiling that
  curves up into a skylight. Down the middle runs a **glass floor strip** that shows the
  sea, and later the island, far below. The glass strip is made of **drop gates**: hexagon
  plates that open like an iris when the drop starts. At the front, a **holo-table**
  shows a 3D model of the island, the flight path and the first zone.
- **Lore hook:** the island's crater holds the wreck of a ship of the same kind, crashed
  long ago. Its leaking core is where the elemental powers come from (see
  [08-the-island.md](08-the-island.md)). So the dropship is also a clue to the world's
  story.

## 1 · Lobby (inside the docked ship)

The ship hovers, docked, above the sea off the island's coast.

| Rule | Value / behaviour |
| --- | --- |
| Duration | Until the countdown ends (30 s). In single player a **Ready** button skips it |
| Who is there | Every fighter in the match. In single player those are the bots, walking in and taking places. Online they'll be real players |
| Damage | **Off.** Nobody can hurt anybody. Bullets pass through fighters, powers make their effects but do no damage and no knockback |
| What you can do | Walk, sprint, jump, crouch, slide, use your power, look at the holo-table, shoot the practice holo-targets along the walls (they show damage numbers) |
| Fighter choice | Done in the menu before the lobby (the lobby shows who you are) |
| HUD | Countdown, the number of fighters aboard, a hint ("Find your feet. The drop is coming") |

**Why a lobby that you can walk around in:** it teaches the controls without a tutorial,
lets you try your power safely, and builds anticipation. You can see who you'll be
fighting before anyone can shoot.

## 2 · Flight (the ship crosses the island)

| Rule | Value / behaviour |
| --- | --- |
| Start | The countdown ends, the dock lights go out, the rings spin up and the ship pulls away |
| Flight path | A straight line at a random angle (seeded) that starts out at sea, crosses the whole island and ends over the far coast, so drops land somewhere new each match. It passes within 35% of the island's radius of the middle (`DROP.routeReach`). Shown on the holo-table and the map |
| Altitude | 260 m, higher than the tallest tower (about 180 m) |
| Speed | 35 m/s |
| Doors open | **3 s** after the ship starts moving (D9). A countdown is shown |
| Jumping | Each fighter jumps **whenever they choose** once the doors are open (Space, or the jump button on a phone): over the spot they want to land (D9, changed by the owner) |
| Last call | When the ship is 70% of the way across the island past its middle (`DROP.lastCall`), everyone still aboard is dropped, so nobody is carried out to sea |
| Bots | Each bot picks a landing spot along the route (a town nearby, or open ground) and jumps shortly before the ship reaches it, so they spread out along the whole route |
| Damage | Still off |
| What you see | Built so far: the camera rides above and behind the ship, looking down over the island, through a cloud layer that the ship's route passes through. The interior is still to come |

## 3 · Drop

From 3 s the drop gates are open and each fighter falls when they choose. Where they jump
along the route is the first decision of the match; steering in the air does the rest.

### Freefall (dive)

**Changed by the owner (D9):** everyone first dives head first, like a skydiver.

| Rule | Value (`DROP` in `src/config.ts`) |
| --- | --- |
| Fall | Speeds up to 42 m/s |
| Steering | Up to 18 m/s sideways, relative to where the camera looks |
| Opening | Space (or the parachute button on a phone) opens the canopy any time |
| Auto-open | 75 m above whatever is below (a downward ray), if you haven't opened it |
| Camera | Behind and above the diver, tipped down to the ground, a wider lens, wind streaks |
| Bots | Pick a landing spot (a town 75% of the time); 30% open early, the rest wait for the auto-open |

### Parachute (glide down)

The table below is the original spec; the built version is simpler for now: the canopy
unfurls over 0.7 s, the fall eases to 6.5 m/s, and you steer at up to 11 m/s with W A S D.

| Rule | Value |
| --- | --- |
| Deploys | The instant you drop through the gate: a 0.5 s opening animation with a jolt |
| Look | A wing-shaped canopy in the fighter's element colour, with glowing seams like the ship |
| Descent | 9 m/s normal, 13 m/s holding W (dive), 6 m/s holding S (brake) |
| Glide speed | Up to 14 m/s horizontally, steered with A/D (turn) and W/S |
| Range | 260 m of altitude ÷ 9 m/s ≈ 29 s of gliding, ≈ 400 m reach. Anywhere on half the island from the flight path |
| Landing spots | Anywhere: streets, fields, **rooftops of towers**, balconies |
| Hitting a wall | Bounce off gently and keep descending. No damage, no tangling |
| Camera | Pulls back to 6 m, FOV +10°, wind streaks at the screen edges |
| Weapons and powers | Off while gliding |
| Landing | Canopy folds away into the backpack, a 0.4 s landing animation, weapon drawn. Damage turns **on** for you |

### Fairness rules during the drop

- Nobody can be hurt until they land. You can't be shot while you're still in the air.
- Someone who lands first can shoot someone who has landed too, not someone still in the air.
- The zone's first timer starts at the drop, not at landing.

## 4 · Battle

Normal rules ([03-movement-and-controls.md](03-movement-and-controls.md)). Every fighter
lands with the gun picked in the lobby (D7). Better weapons are found in buildings (P6).

## 5 · Over

As now: last one standing, or you're eliminated. Later: a slow-motion final kill, a
victory pose on the spot, then the results screen.

## Bots in the flow

- **Lobby:** they walk in, wander, use their power on the practice targets, and look at the
  holo-table, so the cabin feels alive.
- **Drop:** each bot picks a landing spot weighted by district, loot value and distance from
  the flight path. Different bots like different districts, so they spread out instead of
  piling into one place.
- **Glide:** they steer toward their spot using the same controls and limits as you.

## In the sim

`npm run sim` plays the whole flow, minus the lobby: flight, drop, glide,
landing, battle. The drop decides where fights start, so it has to be part of balance
testing. Extra sim output: average landing spread, and the share of fighters landing in
each district.
