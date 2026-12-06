# AGENTS.md: PhaseBound

Entry point for every AI coding tool working in this repo. Read it fully before doing anything.

## 0. Which rules apply here

This is a **browser game**, not a web app. It overrides the parent `Mannie Tech/AGENTS.md`:

- **Do NOT apply:** the backend gate / `docs/STATE.md`, API contracts, controller-service-repository
  layering, auth/CORS/CSRF checklists, the design brief and `check-design-rules.sh`. There is no
  backend yet. If online multiplayer is added, a server arrives, and its security rules apply to it.
- **Still apply:** never claim something works unless you ran it; don't invent packages or APIs;
  ask before new dependencies or big decisions; never commit secrets; explain non-obvious choices
  (the owner is a student developer).

## 1. Prime directives

1. **Original content only.** The game is *inspired by* battle royales and anime power fights. It
   must never copy a specific game or show: no names, characters, abilities, maps, logos, art or
   music from Free Fire, Naruto or any other title, even renamed. Invent our own.
2. **No downloaded assets without a licence that allows it.** Today every mesh is built in code.
   Any model, texture or sound added later needs its source and licence written in `ASSETS.md`.
3. **Every tuning number lives in `src/config.ts`, `src/characters.ts` or `src/weapons.ts`**,
   and every island's shape, towns, colours, sky and clouds in `src/maps.ts`. No magic numbers
   in the game logic.
4. **Game rules stay out of rendering and input.** Code in `src/sim/`, `src/bots/` and `src/nav/` never
   touches the DOM and never creates meshes (three.js maths types like `Vector3` are fine), so
   `npm run sim` and the tests play whole matches in Node. Drawing lives in `src/view/`.
   The rules step at a fixed 60 Hz (`SIM_STEP`); never pass a frame time into `game.step()`.
5. **Balance changes are measured.** After changing a fighter, a gun, a power or the bots, run
   `npm run sim -- 300` and report the win rates (per fighter, gun and power). A match has 20
   fighters, so a fair pick wins about 1 in 20 (5%).

## 2. Checks to run before every commit

```bash
npm run typecheck   # strict TypeScript, no `any`
npm run build-navmesh  # bot navigation meshes (generated, git-ignored; skips islands that are up to date)
npm test            # unit tests on the rules (Vitest, real physics, nothing mocked)
npm run build       # production build
npm run sim -- 300  # 300 bot-only matches in parallel: all must end, win rates near 5%
```

Look at visual changes: `npm run build && npx vite preview`, then open
`/?demo=kael&map=verge&seed=5&skip=30` (a bot plays, 30 s skipped; add `&debug=1` for fps,
draw calls and triangles) or take a headless Chrome screenshot with
`--use-angle=swiftshader --enable-unsafe-swiftshader`. CI (`.github/workflows/ci.yml`) runs the
same checks on every push. A bug fix comes with a test that fails without the fix.

## 2b. The plan

The game is being grown in phases described in `docs/` (start at `docs/00-vision.md`).
Before working on a phase, read `docs/01-roadmap.md` and the docs it links. Don't start
work that depends on an `Open` row in `docs/06-decisions.md`; ask the owner first. Keep
the performance budgets in `docs/02-art-direction.md`.

## 3. Code style

- TypeScript strict. Explicit types on public functions. No `any`, no unchecked casts.
- Small modules, one job each. Comment the *why*, not the *what*.
- Dependencies are pinned exactly (`--save-exact`). Ask before adding one.

## 4. Git

- Never add Claude (or any AI) as co-author or contributor. No `Co-authored-by` trailers.
- Run the checks above before committing, and let a failing check stop the commit.
