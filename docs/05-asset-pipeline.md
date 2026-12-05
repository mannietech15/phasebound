# 05 · Asset pipeline

Until now every mesh was made in code. Human characters and real buildings need proper 3D
models, textures and animations. This doc covers where they come from, how they are prepared,
and how we stay legally clean.

## The licence rule

**No file enters `public/assets/` without a row in [`ASSETS.md`](../ASSETS.md)** giving its source
URL, author, licence and any changes we made. If a licence is unclear, the file doesn't go in.

| Licence | OK? | What we must do |
| --- | --- | --- |
| CC0 / public domain | Yes | Nothing required; we still credit |
| CC-BY | Yes | Credit the author in-game (credits screen) and in `ASSETS.md` |
| CC-BY-SA | Avoid | Would force our changes to use the same licence |
| CC-NC (non-commercial) | No | Blocks ever selling or monetising the game |
| "Free" with custom terms | Read first | Many forbid redistributing the raw files, which a web game does |
| Ripped from a game | Never | Also breaks prime directive 1 |

## Where assets can come from

These are places to **look**. Each individual pack's licence must still be checked and recorded.

| Need | Candidate sources | Notes |
| --- | --- | --- |
| Textures (ground, brick, wood, metal) | Poly Haven, ambientCG | Both publish CC0 PBR textures |
| HDR skies | Poly Haven | CC0 |
| Low-to-mid poly props, buildings, nature | Kenney, Quaternius | Both publish CC0 packs |
| Human base body | MakeHuman (we believe its exported models are CC0; **verify before use**), Quaternius character packs, or model our own | See [D2](06-decisions.md#d2-character-and-animation-source) |
| Animations | Quaternius animation packs (CC0), Mixamo (Adobe's terms; **check whether a browser game may ship the files**), or self-made in Blender | One shared skeleton, retargeted |
| Sound effects | Freesound (filter by CC0), Kenney audio packs, self-recorded | Check each sound |
| Custom work | A commissioned artist | Written agreement giving us the rights |

## Tools

| Tool | Use | Cost |
| --- | --- | --- |
| Blender | Model, rig, retarget animations, build the map, export glTF | Free |
| `@gltf-transform/cli` (latest 4.5.1) | Compress meshes (Draco or meshopt), convert textures to KTX2, strip unused data | Free; a dev dependency, needs approval |
| three.js `GLTFLoader` + `DRACOLoader` + `KTX2Loader` | Load compressed assets in the game | Already in `three` |

## From source file to the game

```
assets-src/ (Blender files, original textures; large, see D4)
   │  1. Model/edit in Blender. Apply scale. Real-world metres. Y up on export.
   ▼
export/*.glb
   │  2. npm run assets   (gltf-transform: compress meshes, KTX2 textures, resize per preset)
   ▼
public/assets/{characters,map,props,audio}/   + an entry in src/assets/manifest.ts
   │  3. Loader reads the manifest, shows progress, caches
   ▼
In game
```

### Rules for every model

- Metres, Y up, origin at the feet (characters) or the ground-centre (props).
- Characters use the shared skeleton and its bone names. Clip names follow
  `stance_action_direction`, for example `crouch_walk_fl`.
- Textures in powers of two. Colour maps in sRGB, all other maps linear. Roughness, metalness
  and AO packed into one "ORM" texture.
- A lower-detail version (`_lod1`) for anything bigger than a crate.
- Buildings ship with a separate `_col` collision version made of simple shapes.
- Stay inside the budgets in [02-art-direction.md](02-art-direction.md#performance-budgets).

## Storing large files

Blender files and source textures grow quickly and git handles big binary files badly.
Options are in [D4](06-decisions.md#d4-large-source-files). The compressed files the game ships
(`public/assets/`) are small enough to commit normally.
