# 00 · Vision

## What Ember Arena is becoming

A third-person battle royale in the browser where the fighters look and move like real people,
the map is a real place (a small town with roads, houses you can walk into, hills, trees and
open fields), and each fighter still carries one elemental power. It should feel as smooth to
control as the big mobile and console shooters, while every character, building, weapon
name and power is our own.

## The honest quality bar

Big studio shooters are made by hundreds of artists with motion capture and photo-scanned
assets, and they run as native apps. We are one developer shipping to a browser tab. So the
target is:

| Area | Target | Not the target |
| --- | --- | --- |
| Characters | Realistic human proportions, rigged skeleton, smooth blended animation, PBR clothing and skin | Photo-scanned faces, cloth simulation |
| World | Modular buildings with interiors, roads, terrain with hills, dense instanced vegetation, PBR materials, real sky lighting | A 4 km map with hundreds of unique buildings |
| Lighting | Physically based materials, HDR sky light, soft cascaded shadows, ambient occlusion, tone mapping | Real-time global illumination, ray tracing |
| Feel | Acceleration-based movement, sprint, crouch, prone, jump, slide, vault, aim-down-sights, recoil, camera that never clips through walls | Full parkour |
| Performance | 60 fps on a mid-range laptop on the Medium preset | 4K at 144 fps |

That bar is what a good-looking mobile battle royale reaches, and it is achievable in
three.js with good assets and discipline about performance.

## Pillars (every decision is checked against these)

1. **Feels good in the hands first.** Movement and shooting are tuned before anything gets
   pretty. A beautiful game that controls badly is not fun.
2. **Readable at a glance.** You can always tell a fighter from the scenery, an enemy from cover,
   and the zone edge from the ground. Realism never beats readability.
3. **Every power changes the fight.** Elemental powers stay the hook; they get the best effects.
4. **Runs in a browser tab.** Fast first load, quality presets, no install.
5. **Rules stay testable.** Game rules never depend on rendering, so `npm run sim` keeps playing
   full matches in Node. This matters even more once there is an online server.

## Originality (non-negotiable)

"Like Free Fire and COD" means the *genre and the feel*: third-person shooting, a shrinking
zone, smooth movement. We never copy a specific game's characters, outfits, maps, map layouts,
weapon names, logos, UI layouts, sounds or music, even renamed. Every asset we add has a
licence recorded in [`ASSETS.md`](../ASSETS.md).

## Where to read next

| Doc | What it decides |
| --- | --- |
| [01-roadmap.md](01-roadmap.md) | The phases, in order, with how we know each one is done |
| [02-art-direction.md](02-art-direction.md) | How it looks: characters, world, lighting, performance budgets |
| [03-movement-and-controls.md](03-movement-and-controls.md) | Exactly how fighters move, aim and shoot, with numbers |
| [04-architecture.md](04-architecture.md) | How the code changes to support all of this |
| [05-asset-pipeline.md](05-asset-pipeline.md) | Where models and textures come from and how they get into the game |
| [06-decisions.md](06-decisions.md) | Choices the owner must approve before the work that needs them starts |
