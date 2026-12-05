# 02 · Art direction

## The look in one sentence

Sunlit, slightly warm realism: real human proportions and real materials, colour pushed just
enough that fighters and powers pop against the world.

**Why not pure photorealism:** it costs far more than we have, it tends to look flat in a
browser, and it hurts readability (pillar 2). Grounded realism with deliberate colour is both
achievable and easier to read.

## Readability rules

These win over realism every time.

1. The world is low in saturation: dusty greens, warm greys, sand and brick.
2. Fighters carry saturated accent colours (their element colour) on their shoulders, arms
   and back, so they stand out against any background.
3. Elemental powers are the brightest things on screen, and only powers glow.
4. The zone edge is a colour nothing else in the world uses.
5. Interiors are lit well enough to see a fighter inside a doorway from outside.

## Characters

- **Body:** realistic adult proportions (roughly 7.5 heads tall), about 1.8 m. Collision and
  hitboxes come from the rules, not from the mesh.
- **One shared skeleton.** Every character is skinned to the same humanoid rig, so every
  animation plays on every character and new fighters cost only a mesh and textures.
- **Distinct people, not recolours.** Each fighter differs in silhouette: Kael is lean, with a
  long scarf and light layers. Nyra is broad, with heavy boots and plated shoulders. Vex is
  medium build, with a cropped jacket and wrapped forearms. These descriptions are ours. Final
  designs get a sketch or reference board in `design/characters/` before modelling.
- **Faces:** simple but human. No uncanny close-ups: the camera never shows faces larger than
  a quarter of the screen outside the menu.
- **Materials:** PBR (colour, normal, roughness/metal maps). Skin, cloth, leather and metal
  each read differently in light.

| Budget per character | Medium preset | Low preset |
| --- | --- | --- |
| Triangles | 15k to 25k | 5k to 8k (LOD) |
| Bones | 65 or fewer | same rig |
| Textures | one 2048² set (colour, normal, ORM) | 1024² |
| Draw calls | 3 or fewer | 2 or fewer |

### Animation list (P2)

Idle, aim idle · walk and run in 8 directions · sprint · crouch idle and walk in 8 directions ·
prone idle and crawl · jump start, air, land · slide · vault · fire (upper-body layer) ·
reload · weapon swap · hit reaction (front, back, sides) · death (2 variants) · knocked down
(if added later) · each power's own move (dash pose, wall slam, nova burst) · menu idle and
victory pose per fighter.

## The world

**Setting:** an abandoned valley town in a dry, warm climate. It is invented, not based on any
game's map.

| Area | What's there | Why it plays well |
| --- | --- | --- |
| Town centre | Two-storey houses, a shop row, a small square, a water tower | Close fights, many floors, many windows |
| Highway | A road through the valley, a petrol station, wrecked cars | Long sight lines, cover as you cross |
| Farm | A barn, silos, fields of tall crops | Crops hide you but stop nothing |
| Quarry | Rock terraces, a crane, cabins | Fights at different heights |
| Radio hill | A mast and a bunker on the highest point | A landmark you can see from anywhere |
| Woods | Dense trees and rocks between the areas | Moving between areas under cover |

**Building kit:** a 3 m floor height and a 1 m grid for every wall, floor, door, window, stair
and roof piece. Houses are assembled from the kit in Blender, so 6 to 10 house types come from
about 40 pieces. Door width is 1.2 m and corridor width at least 1.6 m, to fit the camera.

**Ground:** a heightmap terrain with up to 4 painted layers (grass, dirt, asphalt, rock),
blended with a splat map. Roads are separate meshes laid over the terrain with decals for
markings.

**Vegetation and props:** every repeated object (trees, grass, rocks, fences, posts, crates) is
drawn as an instanced mesh, so 2,000 trees cost a handful of draw calls instead of 2,000.

## Lighting and post-processing

| Feature | three.js piece (in 0.187) | Presets |
| --- | --- | --- |
| Sky | `Sky` (`examples/jsm/objects/Sky.js`) or an HDR sky image | All |
| Image-based light | HDR environment map (PMREM) | All |
| Shadows over a big map | `CSM` (`examples/jsm/csm/`) | Medium (2 cascades), High (4) |
| Ambient occlusion | `GTAOPass` | High |
| Bloom for powers | `UnrealBloomPass` | Medium, High |
| Anti-aliasing | `SMAAPass` or `FXAAPass` | All |
| Tone mapping | ACES Filmic or AgX tone mapping on the renderer | All |
| Fog | Distance fog matching the sky colour | All |

## Performance budgets

These are the numbers every phase is checked against, using the debug overlay (`?debug=1`)
and the benchmark fly-over (`?bench=1`, added in P3). "Mid laptop" means integrated graphics
from the last four years.

| | Low | Medium | High |
| --- | --- | --- | --- |
| Target fps | 30 on a phone | 60 on a mid laptop | 60 on a gaming laptop |
| Draw calls | 150 or fewer | 400 or fewer | 800 or fewer |
| Triangles on screen | 300k | 1.5M | 4M |
| Shadow map | none or 1×1024 | 2×2048 | 4×2048 |
| Render scale | 0.75 | 1.0 | 1.0 (pixel ratio up to 2) |

| Download | Budget |
| --- | --- |
| First load to the menu | 15 MB or less |
| Full match assets | 60 MB or less, loaded while in the menu |

If a change breaks a budget, it doesn't merge until something else is cut.
