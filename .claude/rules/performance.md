# Performance rules: low-end PCs and phones (this project)

Goal: the game loads fast and plays without lag on a cheap phone and an old laptop.
Order of priority: **1. performance, 2. gameplay, 3. visuals.** If a visual feature breaks a
budget, simplify it or turn it off on LOW. Do not ask first.

## The devices it must run on

Every change is judged on these two, not on the developer's machine:

| | Low-end PC | Low-end phone |
|---|---|---|
| Processor | 2 to 4 old cores | 8 slow cores (test: CPU 4x slower) |
| Memory | 4 GB | 2 to 3 GB |
| Graphics | Intel HD / UHD, no graphics card | entry-level Mali / Adreno / PowerVR |
| Screen | 1366 x 768 | about 412 x 915, touch only |
| Limit is usually | **the graphics chip**: pixels, see-through surfaces, overdraw | **the processor**: JS per frame, garbage collection, heat |
| Browser | Chrome / Edge 89+, Firefox 89+ | Chrome 89+, Samsung Internet, iOS Safari 15+ |

Both play on the **LOW** preset, so LOW must be a complete game: nothing needed to play (blocks,
creatures, signs, other players, warnings) may exist only on MEDIUM or HIGH.

## This project is vanilla Three.js, not React Three Fiber

The global performance contract is written for R3F. Here it means:

| Global rule (R3F)                    | In this project                                                                 |
|--------------------------------------|---------------------------------------------------------------------------------|
| `useFrame`                           | anything called from `animate()` in `client/src/main.ts` (every `update` / `tick` / `prepare`, per-frame shader uniform code) |
| quality store                        | `client/src/bloxity/quality.ts` (`quality.get()`, `onChange`, `reportFps`)     |
| `<PerformanceMonitor>`               | `quality.reportFps` (resolution first, then preset, then view distance)        |
| `React.lazy` stages                  | dynamic `import()` (see `@colyseus/sdk` in `network/index.ts`)                   |
| `useProgress` loading screen         | boot screen in `client/index.html` + `client/src/boot.ts`, enter screen `ui/enterScreen.ts` |
| r3f-perf                             | dev overlay: F3 or `?perf` (`client/src/ui/fps/index.ts`)                       |
| GLB budget                           | the repo has no model files. The only models are Boxity avatars (`bloxity/avatar.ts`), fetched from its CDN after the player is in. Add no others |

## Budgets

| Metric                        | LOW (weak phone, weak PC) | HIGH (gaming PC) | Checked by |
|-------------------------------|---------------|----------------|---------------------|
| FPS                           | 60 (min 45)   | 60 (min 45)    | perftest            |
| Draw calls                    | ≤ 80          | ≤ 150          | perftest            |
| Triangles on screen           | ≤ 100k        | ≤ 300k         | perftest            |
| Main-thread frame work        | ≤ 8 ms        | ≤ 8 ms         | perftest            |
| Any single long task          | ≤ 50 ms       | ≤ 50 ms        | perftest            |
| Initial JS (gzip, before play)| ≤ 1.5 MB      | ≤ 1.5 MB       | build output        |
| Initial load (JS + assets)    | ≤ 5 MB        | ≤ 10 MB        | DevTools > Network  |
| GPU texture size (max)        | 512px         | 1024px         | by hand, in the code|
| UI / background image file    | webp, ≤ 150 KB| webp, ≤ 150 KB | file size           |
| GPU texture memory            | ≤ 64 MB       | ≤ 128 MB       | by hand: width x height x 4 (x 1.33 with mipmaps) |
| Time to play (`mb:shown`)     | ≤ 5 s on 4G   | ≤ 3 s          | DevTools, `mb:*` marks |

`perftest` measures a gaming PC on HIGH, a weak phone and a weak PC on LOW (`-- --only desktop`, `phone`
or `weakpc`; they can run side by side). It slows the processor, not the graphics chip: for that, follow
"Checking a low-end PC" below. Never report a budget as passed if it was not measured.

## Fast loading

- Nothing heavy in the first chunk. A feature used only in some screens, worlds or modes is
  loaded with `import()` when first needed (like the multiplayer client). Dev-only code stays
  behind `import.meta.env.DEV`.
- New dependency: state its gzip size first. Prefer writing 50 lines over adding a library.
- Art and sound are generated in code (`voxel/textures.ts`, `items/icons.ts`, `mobs/skins.ts`,
  `audio/sfx.ts`). Do not add image, model or audio files; if one is truly needed, it is webp
  (or ogg), within the size limit above, and loaded after the player is in.
- Heavy startup work (atlas painting, icon warming, shader warming) is split into small steps
  and done in idle moments or a worker, so the player is in and can move first.
- Only the land around the player is generated and meshed; never preload whole worlds or realms.
- Slow or lost internet must not freeze the game: a request never blocks the page, has a time
  limit, and shows what is happening.

## No lag while playing

- **No allocations per frame.** No `new THREE.Vector3/Matrix4/Quaternion/Color/Euler/Box3`,
  no new arrays, objects or closures inside anything `animate()` calls. Use module-level
  scratch objects (`const _v = new THREE.Vector3()`, as in `bloxity/avatar.ts`).
- **Heavy work goes to a worker**: meshing, lighting, world generation (`voxel/worker.ts`),
  single player rules and saving (`solo/worker.ts`), sound synthesis (`audio/synth.worker.ts`).
  The main thread only uploads results. No synchronous loops over whole chunks or regions there.
- **Few workers**: a weak PC has 2 to 4 cores. Use an existing worker before adding one, and
  `terminate()` a worker when its job is done (as `audio/index.ts` does).
- **Spread bursts over frames**: many block edits, region merges or spawns are queued and
  done a few per frame (see `regionRebuilds`, `REMESH_GAP_MS`, `REGION_GAP_MS`).
- **Not everything every frame**: checks that need not be instant run on a timer (as `caveTimer`
  and `placeTimer` in `main.ts`), and far things update every 4th frame (`ANIMATE_FAR`).
- **Instancing and merging**: repeated things (mobs, items, particles, name tags, players'
  parts) use `InstancedMesh` or one merged geometry. One mesh per object is not allowed.
- **Pools**: particles, dropped items, arrows, projectiles and effects come from a fixed-size
  pool with a cap. No unbounded arrays.
- **Shared geometry and materials** at module level; never create a material per object.
- **No new shader variants while playing**: new materials are warmed during loading
  (`warmTerrain`), not compiled on first sight. Do not toggle `material.needsUpdate` per frame.
- **No GPU stalls**: no `readPixels`, no `getError`, no resizing the drawing buffer except
  through `quality` (`core/index.ts`).
- **Distance limits**: anything far away is simplified or not drawn (far meshes `lodChunks`,
  `plantDistance`, `avatarDistance`, cave culling). New visual features get a distance limit too.
- **Keep the triangle guard** (`guardTriangles` in `main.ts`): it pulls the view in before the
  budget breaks. Do not raise `TRI_BUDGET` to make a feature fit.
- **Network**: send only changes, keep messages small, throttle position updates; never send
  whole chunks or inventories every tick.

## Low-end PCs: draw fewer and cheaper pixels

- **See-through surfaces are the most expensive thing here.** No large or stacked transparent
  layers on LOW (fog sheets, glows, halos, full-screen overlays).
- `discard` / alpha test only in the cutout material, never in the solid terrain's shader.
- Fragment shaders on LOW: few texture reads, no noise functions, and a loop only if it is short
  and LOW caps it (as the held lights: 1 on LOW, 4 above). Work that can be done per vertex or
  baked into the mesh is done there.
- No antialiasing, no extra render targets, no second render of the scene.
- Shaders and textures must work in **WebGL 1**, or fall back to something that does.
- Everything works with a mouse and keyboard at 1366 x 768 with no part of a screen cut off.

## Low-end phones: do less work

- Cut JS work per frame first (fewer entities updated, cheaper AI on the client, fewer
  remeshes), not just pixels.
- Touch controls work for every new action (`ui/joystick/`); test with `?touch=1`. Nothing may
  depend on hover, right click or a keyboard key only.
- Buttons are at least 44 px, clear of the notch and the joystick, and fit a 360 px wide screen.
- Keep the 120 Hz frame cap in `animate()` (heat) and the WebGL context loss handling in
  `core/index.ts`.
- Audio starts only after the first tap or click.

## Memory (a phone closes a page that uses too much)

- **Dispose** geometries, materials and textures when a world, realm, screen or entity is
  removed. Leaving a world must free its GPU memory.
- Every cache has a maximum size. Event listeners, timers and workers are removed with the thing
  that made them.
- Big data is typed arrays (`Uint16Array` chunks), not arrays of objects, and is transferred to
  workers, not copied.
- After entering and leaving a world 3 times, geometries, textures and heap in the F3 overlay
  are back near where they were after the first time.

## Menus and HUD (HTML / CSS)

- **No per-frame DOM work**: update HUD text only when the value changes; never read layout
  (`offsetWidth`, `getBoundingClientRect`) in the frame loop.
- Animate only `transform` and `opacity`. No `backdrop-filter`, no `filter: blur()`, no animated
  shadows: each makes the browser redraw over the 3D view.
- Long lists (items, worlds, players) are made when their screen opens, not at the start.
- An API newer than the browsers above goes into `polyfills.ts` or gets a fallback.

## Quality presets (LOW / MEDIUM / HIGH)

- Every visual feature checks `quality.get()` (or listens with `quality.onChange`) and has a
  value for each preset (in `PRESETS` in `bloxity/quality.ts`, or a small table beside the feature).
- **A new player starts on LOW** (`DEFAULT_GRAPHICS`). Keep it.
- LOW: pixel ratio 1, no realtime shadows, no post-processing, no clouds, no halos, no short
  grass, flat flowers, shortest view distance. Particles: only the crumbs of a broken block (32),
  no sparks, splashes or motes.
- Other players keep their real avatars on LOW, never boxes for being slow (the user's decision,
  2026-12-16). Save time by posing them less often (`avatarsSlow`, `ANIMATE_FAR`) instead.
- Do not weaken the auto-drop logic in `reportFps` (resolution, preset, short view).

## Before saying a task is done

Only text or docs changed: skip this. Otherwise:

1. `npm --prefix client run lint` (type check).
2. `npm run build` (client and server; perftest runs `server/build`): report each client chunk's
   size (raw and gzip); flag the first chunk if it grew by more than 50 KB.
3. List any new asset with its size.
4. If the change touches rendering, entities, the world or the frame loop:
   `npm --prefix client run perftest` (needs Chrome or Edge; exits 1 when a budget breaks) and
   report its table. Multiplayer changes: `npm run loadtest` too.
5. If it adds something drawn, a shader or a full-screen effect: "Checking a low-end PC" too.
6. Search the changed code for: `new THREE.` inside per-frame functions, new arrays or objects
   per frame, missing `dispose()`, features that ignore `quality`.
7. End with a **PERF REPORT**: budget table with measured values ✅/❌, "not measured" where that
   is the truth, what was over and how it was fixed, and the remaining risks on a low-end phone
   and a low-end PC. Never say "optimized" without numbers. If anything is ❌, fix it first.

### Checking a low-end PC

1. `npm run dev:client` and `npm run dev:server`, then open the game with `?perf`.
2. DevTools: window 1366 x 768, CPU 4x slower. In the game: Options > Video Settings > Graphics: Low.
3. Walk, turn quickly and build for a minute on your own island, on the event
   island (day and night) and among islands built full.
4. In the overlay: FPS never under 45, draw calls ≤ 80, triangles ≤ 100k, resolution not stuck
   at its lowest.
5. A fast graphics card hides a slow shader. If there is no weak PC to try, say so in the report.
