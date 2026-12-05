# 00 · Vision

## What Ember Arena is becoming

You stand in the glowing hall of an alien dropship with the other fighters, nobody able to
hurt anyone yet, trying out your power on practice targets while the countdown runs. The
ship pulls away and carries you over Solenne, an abandoned island city of skyscrapers,
suburbs, a harbour and a crater holding the wreck of a ship just like this one. Eight
seconds later the floor opens. You fall, your parachute snaps open, and you steer for a
rooftop. You land, draw your weapon, and the fight is on: realistic people with real
weapons, each carrying one elemental power, in buildings you can run through floor by floor,
while the zone closes in.

All of it runs in a browser tab. Every character, building, weapon and name is our own.

## The honest quality bar

Big studio shooters are made by hundreds of artists with motion capture and photo-scanned
assets, and they run as native apps. We are one developer shipping to a browser tab. So the
target is:

| Area | Target | Not the target |
| --- | --- | --- |
| Characters | Realistic human proportions, rigged skeleton, smooth blended animation, PBR clothing and skin, weapons held in the hands | Photo-scanned faces, cloth simulation |
| World | A 500 m island: skyscrapers with enterable lobbies, featured floors and rooftops, a fully climbable construction tower, a fully enterable suburb, roads, terrain, a crash crater | A 4 km map; every floor of every tower modelled |
| The drop | Walkable lobby in an alien ship, a flight over the island, a parachute that opens as you drop, landing anywhere | Flying vehicles players can drive |
| Lighting | Physically based materials, HDR sky light, soft cascaded shadows, ambient occlusion, bloom, tone mapping, time-of-day presets | Real-time global illumination, ray tracing |
| Feel | Acceleration-based movement, sprint, crouch, prone, jump, slide, vault, ziplines, aim-down-sights, recoil, a camera that never clips through walls | Full parkour |
| Performance | 60 fps on a mid-range laptop on the Medium preset | 4K at 144 fps |

That's the level of a good-looking mobile battle royale, and it's achievable in three.js with
good assets and discipline about performance. The skyscrapers use a trick (interior-mapped
windows, see [08](08-the-island.md#what-enter-the-buildings-means)) so they look full
without costing thousands of modelled rooms.

## Pillars (every decision is checked against these)

1. **Feels good in the hands first.** Movement and shooting are tuned before anything gets
   pretty.
2. **Readable at a glance.** You can always tell a fighter from the scenery and an enemy from
   cover. Realism never beats readability.
3. **Every power changes the fight.** Elemental powers stay the hook. They get the best effects.
4. **The drop is the opening scene.** Lobby, flight, fall and landing are where players decide
   they love the game. They get the same care as the fighting.
5. **Runs in a browser tab.** Fast first load, quality presets, no install.
6. **Rules stay testable.** Game rules never depend on rendering, so `npm run sim` keeps
   playing full matches in Node. That includes the drop, and it's what a future online server
   needs.

## Originality (non-negotiable)

"Like Free Fire and COD" means the *genre and the feel*: third-person shooting, dropping in
from the air, a shrinking zone, smooth movement. We never copy a specific game's characters,
outfits, maps, map layouts, aircraft, weapon names, logos, UI layouts, sounds or music, even
renamed. Every asset we add has a licence recorded in [`ASSETS.md`](../ASSETS.md).

## Where to read next

| Doc | What it decides |
| --- | --- |
| [01-roadmap.md](01-roadmap.md) | The phases, in order, with how we know each one is done |
| [02-art-direction.md](02-art-direction.md) | How it looks: characters, weapons, the dropship, towers, lighting, budgets |
| [03-movement-and-controls.md](03-movement-and-controls.md) | How fighters move, aim, shoot, fall and glide, with numbers |
| [04-architecture.md](04-architecture.md) | How the code changes to support all of this |
| [05-asset-pipeline.md](05-asset-pipeline.md) | Where models and textures come from and how they get into the game |
| [06-decisions.md](06-decisions.md) | Choices the owner must approve before the work that needs them starts |
| [07-match-flow.md](07-match-flow.md) | The dropship, the lobby, the flight, the drop and the parachute |
| [08-the-island.md](08-the-island.md) | Solenne: story, districts, skyscrapers, roads, what you can enter |
