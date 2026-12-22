# Architecture Review — Self-Driving Car Simulator

**Date:** 2026-12-19 · **Commit:** `b3435e9` (master, clean) · **Brief:** `.opencode/prompts/architecture-review.md` · **Scope:** full review, areas A–L

**How to read the evidence.** Every finding carries a **Checked** field:

- **lead** — I re-read the cited source or re-ran the command myself.
- **reviewer** — an area reviewer read the cited lines; I did not re-open them.
- **measured** — a number produced by a script or the browser in this session.

Nothing in the repository was changed except this file. No finding has been fixed.

---

## 1. Executive assessment

**Verdict.** The domain core is in good shape and the type discipline is excellent. The weaknesses are all at the edges: what gets shipped, what gets loaded from disk, who owns time, and how rules are enforced. Previous audits fixed violations of the written rules one incident at a time. This review finds that the larger risk is in what the rules do not cover and in what no automated check can see.

**The five things that matter most**

1. **Nothing that exercises the shipped pipeline can fail a change.** Unit tests run `ts/` through Vite; the browser runs `tsc` output. The only checks that load real pages are in a CI job marked `continue-on-error`. Custom-element registration depends on hand-maintained lists of 57–88 side-effect imports per entry (10 on the landing page), of which 4–9 are needed. The publish script ships whatever is in the local `js/` folder, which today contains 7 orphaned modules. (B1, B2, K1)
2. **The persistence boundary trusts everything.** A loaded `.car` or `.world` file is parsed with a bare `JSON.parse`, stored, selected, and then loaded by every page with no shape check. One wrong file breaks five pages on every reload until it is deleted from the landing page. Fields from `.car` files are interpolated unescaped into `innerHTML`. Eleven of fifteen `localStorage` writes are unguarded, one of them inside the frame loop. (I1, F1, I2)
3. **Simulation time is owned by the renderer.** Traffic lights advance inside `World.draw()`, so the render-throttle setting changes how long lights stay red in car steps, and pausing freezes cars but not lights. The simulation speed is the display refresh rate, which handicaps the human in the race and human-training modes. There are three hand-written frame loops; the world editor starts a new permanent one on every window resize. (D1, D2, D3, D4)
4. **There is no canonical layer model, and most rules are prose.** Three documents define layers differently and one is contradicted by the code. Directories mix layers, so layers cannot be expressed as path rules; only two directories have import guards. Of 49 rules in `AGENTS.md`, 29 are enforced by nothing. `AGENTS.md` itself is 82 KB, mostly change history, loaded into every agent session. (A1, L1, L2)
5. **Large-map performance is a series of patches over linear scans.** `Graph` has no endpoint index: loading the bundled city world blocks for about 5 s, 3 s of it in one quadratic loop. `World.draw` and the camera rescan the whole world every frame. `Graph.hash()` is used as a cache key but omits fields that cached output depends on — reproduced in this session. (J1, J2, E1)

**Good — leave alone**

- `ts/math/` and `ts/rendering/` are genuinely pure; the two existing lint guards are well made.
- `CarPhysics` over plain `CarState`, `CarLearningManager` behind `CarBrainAdapter`, and the editor ports (`EditorViewport`, `WorldEditorPersistence`, `KeyboardBindingManager`).
- Type discipline: zero `any`, zero suppressions, `strict` on.
- Colour tokens: zero raw colours outside `styles/tokens.css`.
- Time-sliced generators with a synchronous drain — the right tool for remaining load-time blocking; a worker is not needed yet.
- The functional Playwright specs (un-paused, asserting on the app's own read-outs). They only need to become blocking.
- `<traffic-panel>` as a view over simulator-owned data, and `PreviewSimulatorEngine`'s lifecycle. Both are the models for the conventions proposed below.
- Light DOM with global tokens, `StoreManager` as a singleton, `module: nodenext`, per-step physics with a nominal 60 steps per second. Do not introduce Shadow DOM, dependency injection, or delta-time physics.

---

## 2. Measured baseline

### Checks (run by lead)

| Check                  | Result                                       |
| ---------------------- | -------------------------------------------- |
| `npx tsc --noEmit`     | exit 0                                       |
| `npm run lint:log`     | exit 0, no problems printed                  |
| `npm run format:check` | exit 0, all files formatted                  |
| `npm test`             | 109 files, 1626 of 1626 tests passed, 9.25 s |
| Playwright visual      | not run                                      |
| Browser boot, 6 pages  | no console errors, no undefined elements     |

### Build freshness

A fresh build was compiled to a temp directory (`tsc --outDir`), 176 files. The local `js/` holds 183: content is identical for the 176, plus **7 orphans** left by the last refactor:

`simulator/humanTraining/templates/humanTrainingConfigModalTemplate.js`, `simulator/humanTraining/templates/humanTrainingPanelTemplate.js`, `simulator/traffic/templates/trafficPanelTemplate.js`, `simulator/training/rendering/carRenderer.js`, `store/serialization.js`, `ui/atoms/collapsibleToolbar.js`, `world/editors/worldEditor.js`.

### Per-page module closure (fresh build; module counts confirmed in the browser)

| Page           | Modules | JS (KB, uncompressed) | Import depth | Bare imports in entry (needed) | Dead-loaded | CSS files |
| -------------- | ------- | --------------------- | ------------ | ------------------------------ | ----------- | --------- |
| landing        | 81      | 383                   | 6            | 10 (4)                         | 1           | 36        |
| training       | 134     | 671                   | 4            | 88 (9)                         | 13          | 35        |
| human-training | 133     | 653                   | 4            | 88 (8)                         | 15          | 35        |
| traffic        | 121     | 597                   | 4            | 76 (8)                         | 13          | 35        |
| race           | 115     | 558                   | 4            | 77 (5)                         | 14          | 35        |
| world editor   | 93      | 458                   | 4            | 57 (8)                         | 1           | 35        |

- Whole app: 176 modules, 955 KB. Comments are about 21% of emitted bytes (reviewer-measured).
- "Needed" means the target runs `customElements.define` or other top-level code (heuristic). "Dead-loaded" means reachable only through a bare import of a module with no top-level side effect.
- The dead loads on the four simulator pages are the nine world-editor tools plus `editorPointerInput`, `camera/types`, `store/types`, and on some pages `audio/sound`.
- Six modules are reachable from no entry at runtime (type-only): `car/carState`, `car/sensors/sensorReading`, `input/types`, `math/primitives/rect`, `neural-network/visualizerTypes`, `simulator/types`.
- Every page fetches from `fonts.googleapis.com` and `fonts.gstatic.com`.

### Cycles

| Graph                               | Cycles                                                                                                                                         |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Runtime (emitted JS)                | 1: `world/generation/buildingGenerator` ↔ `world/generation/worldGenerator`                                                                   |
| Source, value syntax                | 2: the above, plus `math/utils` ↔ `math/primitives/segment` (elided by `tsc`)                                                                 |
| Source, including type-only imports | 5: adds `world/items/tree`–`building`–`world/types`; `osm`–`osmMarkingPlacement`; `worldModeBehavior`–`simpleModeBehavior`–`trainingSimulator` |

### Import elision

1,012 value-syntax import edges and 188 explicit `import type` edges in `ts/`. **102 value-syntax edges are absent from the emitted JS** (76 in `world/`, 8 in `camera/`). The source does not describe the runtime graph.

### Runtime directory dependencies (file-edge counts, emitted JS)

```
camera         -> math 12, rendering 1, world 1
car            -> math 8, neural-network 1, rendering 2
landing        -> car 3, math 6, simulator 2, store 3, ui 5, viewport 1, world 2
mini-map       -> input 1, math 3, rendering 2, viewport 1
neural-network -> math 3
race           -> (page entry: everything)
simulator      -> audio 4, camera 11, car 36, input 9, math 50, mini-map 8,
                  neural-network 6, rendering 9, store 11, ui 34, viewport 9, world 69
store          -> car 1, math 1, world 1
traffic        -> (page entry: everything)
ui             -> car 6, input 1, landing 1, math 9, simulator 5, store 4, world 3
viewport       -> input 1, math 3
world          -> car 1, input 3, math 80, mini-map 2, rendering 24, store 4, ui 14, viewport 3
```

Mutual pairs: `simulator` ↔ `ui` (34 / 5), `ui` ↔ `world` (3 / 14), `landing` ↔ `ui` (5 / 1), `store` ↔ `world` (1 / 4). All `world` → `ui`/`store`/`viewport`/`mini-map` edges come from `world/entry.ts` and `world/page/`; all `ui` → `simulator` edges go to `simulator/training/genetics/`.

---

## 3. Findings

Severity follows the brief: **Critical** — wrong results, data loss, or a broken production page that no check notices; **High** — a structure that makes a class of defects likely or invisible; **Medium**; **Low**.

### A. Module graph and layering

#### A1. No canonical layer model; directories mix layers — High

- **Kind:** Design weakness · Missing enforcement
- **Evidence:** `AGENTS.md:99,146` use "Layer 2" and "Layer-4" without defining layers. `.opencode/agents/architect.md:100` gives a four-layer list. `docs/Architecture.md:111-136` gives a 20-step linear order that the code contradicts (`ts/camera/types.ts:2`, `ts/camera/camera.ts:9` and `ts/world/types.ts:5` import `car/car.js`). Guards exist only for `ts/math/**` and `ts/world/editors/**` (`eslint.config.mjs:123-187`). Directory matrix in section 2.
- **Why it matters here:** `ts/world/` holds domain code and a page host; `ts/simulator/` holds genetics, shared utilities, shells and entries; `ts/car/` holds domain code and the bridge to the network. A layer is therefore not a path, so it cannot be a lint rule, so each boundary was guarded only after an audit found it broken. A zero-context agent cannot answer "may X import Y".
- **Recommendation:** One table, directory glob → layer → allowed imports, in `AGENTS.md`, and the same data in `eslint.config.mjs` generating a `no-restricted-imports` block per row (section 6). Make it true with three small moves: `ts/simulator/training/genetics/`, `ts/simulator/spatialGridUtils.ts`, `ts/simulator/trafficControlUtils.ts` and `ts/simulator/types.ts` → a new `ts/simulation/`; `<preview-simulator>` receives its engine from `ts/landing/entry.ts` instead of importing `ts/landing/`. Delete the other two layer descriptions and point them at the table.
- **Trade-off:** Forces a decision on today's ambiguous edges. About 15 import-path edits for the moves.
- **Verification:** Lint passes; a deliberately wrong import in each layer fails (the method the December remediation used).
- **Checked:** lead (matrix, guards, the three contradicting imports) + reviewer.

#### A2. One runtime import cycle, and nothing detects cycles — Low

- **Kind:** Design weakness · Missing enforcement
- **Evidence:** `ts/world/generation/buildingGenerator.ts:15` imports `getSegmentEnvelopeGeometry` from `worldGenerator.js`; `ts/world/generation/worldGenerator.ts:38` imports from `buildingGenerator.js`. `docs/Architecture.md:140` states "no circular imports" as prose.
- **Why it matters here:** It works today because both sides only use the imports inside function bodies. In native ESM a top-level use on either side becomes a load-order error that vitest may not reproduce.
- **Recommendation:** Move `getSegmentEnvelopeGeometry` to its own module in `ts/world/generation/`. Add a cycle check over value imports to the repo check script (K-series).
- **Trade-off:** None.
- **Verification:** The graph script reports zero runtime cycles.
- **Checked:** lead, measured.

### B. What no-bundler costs at runtime

#### B1. Element registration depends on hand-maintained import lists that are about 90% noise — High

- **Kind:** Design weakness · Missing enforcement
- **Evidence:** `ts/simulator/entry.ts:12-98`, `ts/race/entry.ts:17-91` and the other entries. `ts/simulator/views/simulatorPageHost.ts:1-4` imports the element classes with `import type`, and `:23-32` casts `document.querySelector(...)` results with no check. Per-page numbers in section 2.
- **Why it matters here:** The few lines that register elements look identical to the dozens that do nothing. Removing one of the needed lines passes `tsc`, lint and all unit tests; the page then fails with "x is not a function". The lists are a relic of script-ordering days and also cause the dead loads.
- **Recommendation:** Delete every bare import whose target has no top-level side effect. Make registration explicit: `SimulatorPageHost` value-imports the element classes and obtains them through `requireElement(tag, Ctor)`, which throws a clear error unless the element is an instance of `Ctor`. The value import cannot be elided, so registration follows from use.
- **Trade-off:** The host gains value imports of UI classes (allowed: pages sit above UI).
- **Verification:** Boot smoke (K1) asserts `document.querySelectorAll(':not(:defined)').length === 0` on every page; module counts drop by 13–15 on four pages.
- **Checked:** lead, measured.

#### B2. The published artifact is not tied to the source — High

- **Kind:** Missing enforcement
- **Evidence:** `scripts/publish-site.sh:37-42` copies the local `js/` with no rebuild and no check. `tsconfig.json` has no `noEmitOnError`. The local `js/` currently holds 7 orphans (section 2).
- **Why it matters here:** `tsc` never deletes outputs, so a rename leaves the old module in place, and a stale import of it keeps working locally and on the published site. A type-broken tree still emits and can be published.
- **Recommendation:** The publish script compiles into the staging directory itself (`tsc --outDir "$STAGE/js"`) after running the same `npm run check` as CI. Set `noEmitOnError: true`.
- **Trade-off:** Publishing takes a few seconds longer.
- **Verification:** `find "$STAGE/js" -name '*.js' | wc -l` equals the `ts/` file count.
- **Checked:** lead, measured.

#### B3. Six boot sequences with an untyped page contract and no error path — Medium

- **Kind:** Design weakness
- **Evidence:** 20 ambient `declare const <id>` globals across five entries (`ts/simulator/entry.ts:7-10`, `ts/race/entry.ts:10-15`, `ts/world/entry.ts:6-7`) rely on the browser exposing element ids as globals. Each entry wraps boot in an un-caught async IIFE (`ts/simulator/entry.ts:100-114`). About 60 page-level id, tag and class lookups are unchecked (reviewer count). `id="saveBtn"` exists in two templates that share a page (`ts/ui/molecules/worldSetupTemplate.ts:6`, `ts/ui/organisms/trainingPanelTemplate.ts:12`).
- **Why it matters here:** A renamed id type-checks. A throw during boot leaves a blank page and one console line.
- **Recommendation:** One `bootPage(async () => { ... })` helper that catches, logs and shows a visible message. Replace the ambient globals with `requireElement`/`requireById` lookups in the page host.
- **Trade-off:** A few more explicit lines per entry.
- **Verification:** Boot smoke; unit test that a missing id produces the visible error.
- **Checked:** lead (globals, IIFE, duplicate id) + reviewer (lookup count).

#### B4. Every page downloads and parses every bundled world before it can start — Medium

- **Kind:** Design weakness
- **Evidence:** `ts/store/storeManager.ts:152-193` fetches the manifest and then each world and car file; every entry awaits it (`ts/simulator/entry.ts:101` and equivalents). `store/world/Ashkelon_city.world` is 10.6 MB.
- **Why it matters here:** About 11 MB is transferred and parsed on each page, including the landing page, to obtain a name and two flags per world.
- **Recommendation:** Put per-world metadata (name, size, has-start, has-target) in `store/manifest.json`; fetch a world body lazily in `getWorldData(id)` and cache it.
- **Trade-off:** World selection becomes async where `entry.data` is read synchronously; the manifest must be regenerated when a bundled world changes (a small script).
- **Verification:** Network panel on the landing page shows `manifest.json` and no `.world` file.
- **Checked:** lead (code path, file size). Transfer not measured.

#### B5. Payload, waterfall and deploy caching — Low

- **Kind:** Cost of a fixed constraint
- **Evidence:** Section 2. No `modulepreload`, no import map, no content hashes; absolute `/js/...`, `/styles/...` and `/store/...` URLs (`index.html:277`, `ts/store/storeManager.ts:154`).
- **Why it matters here:** 81–134 requests discovered over 4–6 round trips; a browser can hold modules from two deploys at once; the site cannot be hosted under a sub-path.
- **Recommendation:** See section 5. In order of value: `removeComments`, a versioned `js/<build-id>/` directory written by the publish script, then generated `modulepreload` links if first-load time matters.
- **Trade-off:** Each is a small publish-script addition.
- **Verification:** Network panel.
- **Checked:** measured. Host caching behaviour not checked.

### C. State ownership and communication

#### C1. `<training-panel>` owns the training population and the genetic step — High

- **Kind:** Design weakness
- **Evidence:** `ts/ui/organisms/trainingPanel.ts:32-38,283-332,439-455` holds the cars, pools, generation counter and next-generation logic as public mutable fields read from about 35 simulator sites (`ts/simulator/training/trainingSimulator.ts:222,242,254,277-294`). Settings are re-parsed from DOM inputs every frame (`:255-267`). `docs/Architecture.md:273` describes the element as "Training UI + genetic algorithm orchestration + car generation".
- **Why it matters here:** Training cannot run or be tested without a DOM element. A "UI change" can alter genetic-algorithm behaviour. It is the reason `ui` imports genetics.
- **Recommendation:** A DOM-free `TrainingSession` in the training domain owning cars, pools, iteration, `nextGeneration`, `newTraining`, `save`, taking settings as a plain object. The panel becomes a view (`render(stats)`, `getSettings()`, button listeners). Behaviour-preserving.
- **Trade-off:** Medium refactor across the panel and both mode strategies.
- **Verification:** `TrainingSession` unit test with no jsdom; no value import of training logic remains in `ts/ui/`.
- **Checked:** reviewer; lead confirmed the `ui` → genetics imports and the doc line.

#### C2. Loop state lives in a toolbar element — Medium

- **Kind:** Design weakness
- **Evidence:** `ts/ui/molecules/animationLoopToolbar.ts:74-102` owns `paused`, `renderInterval` and elapsed time; `ts/simulator/core/simulatorShell.ts:287-289,298,314` reads them each frame. `html/race.html:73-74` ships hidden toolbars only so the shell can run. A second pause flag exists in `trainingSimulator.ts:47` and `humanBackpropSimulator.ts:80`.
- **Why it matters here:** A page cannot run the shell without those elements; pause has several owners.
- **Recommendation:** A plain `LoopState` owned by the loop (D3); the toolbar reflects it and calls back.
- **Trade-off:** Small API change on the toolbar.
- **Verification:** Race page boots with the two hidden elements removed.
- **Checked:** lead (shell reads) + reviewer.

#### C3. Seven callback styles, zero events — Medium

- **Kind:** Design weakness
- **Evidence:** Listener setters (25 definitions), `setOnX` (7), `onX` property setters (7), options objects with callbacks (4), direct pushes, per-frame polling of element getters (about 45 sites), and no `CustomEvent` anywhere in `ts/` (reviewer inventory; e.g. `ts/ui/organisms/trafficPanel.ts:174-192`, `ts/ui/organisms/humanTrainingPanel.ts:130-150`, `ts/ui/organisms/trainingPanel.ts:101-108`).
- **Why it matters here:** Agents copy the nearest element, so each new element adds a variant.
- **Recommendation:** One outward convention, `setXListener(cb)` (already the majority), written into the custom-element convention (F3). Migrate the others when touched.
- **Trade-off:** None beyond gradual edits.
- **Verification:** Grep for `set on\w+\(` property setters and `setOn` returns nothing new.
- **Checked:** reviewer.

### D. Simulation loop and time

#### D1. The traffic-light clock advances inside `World.draw()` — High

- **Kind:** Documented decision, challenged
- **Evidence:** `ts/world/world.ts:385` calls `this.trafficManager.update(graphHash)` inside `draw`. `ts/world/trafficManager.ts:173` derives the phase from `floor(frameCount / 60)` and `:204` increments `frameCount` once per call. `ts/simulator/core/simulatorShell.ts:297-310` runs `update()` every frame but `draw()` once per `renderInterval` frames, and runs `draw()` while paused.
- **Why it matters here:** Green lasts 120 × renderInterval car steps and yellow 60 ×. Pausing freezes cars while lights keep cycling. Any path that steps cars without drawing sees lights permanently clear. State-aware training is therefore a different environment at each render interval, and the documented "one-frame lag" is true only at interval 1. A second `World.draw` call (thumbnail, export) would silently double light speed.
- **Recommendation:** Add `World.update()` (or `tick()`) that advances the traffic manager; remove the call from `draw`. Call it from each simulator's `update` and from the editor loop. Replace the literal 60 with `SIMULATION_FPS`.
- **Trade-off:** A deliberate behaviour change: at interval > 1 lights speed up to the documented rate, pause freezes lights, the one-step lag disappears.
- **Verification:** Unit test: 600 loop frames at interval 10 give `frameCount === 600`; paused gives no change; two `draw` calls leave it unchanged.
- **Checked:** lead + reviewer.

#### D2. World editor: every window resize starts another permanent frame loop — High

- **Kind:** Defect
- **Evidence:** `ts/world/entry.ts:79-82` calls `worldEditor.animate()` in the resize handler. `ts/world/page/worldEditorPage.ts:626-629` draws and schedules the next frame with no guard and no cancel. The reviewer reproduced it on the built page with a stubbed frame queue: five resize events left five extra chains running.
- **Why it matters here:** A drag-resize fires dozens of events; the editor then runs dozens of full draws per frame (each with an O(n) graph hash) until reload. It also multiplies the light tick rate and restarts the loop after `?paused=1`.
- **Recommendation:** The resize handler only resizes the canvas. Make loop start idempotent (D3).
- **Trade-off:** None.
- **Verification:** Unit test: start three times, flush one frame, expect one draw.
- **Checked:** lead (code) + reviewer (stubbed browser check). Not observed with real frames.

#### D3. Three hand-written frame loops, four pause mechanisms, no error containment — Medium

- **Kind:** Design weakness
- **Evidence:** `ts/simulator/core/simulatorShell.ts:297-316`, `ts/world/page/worldEditorPage.ts:626-637`, `ts/landing/previewSimulatorEngine.ts:86-113`, plus a fourth loop in `ts/car/controls/cameraControls.ts:171-245`. No `try`/`catch` around `update` or `draw` in any of them; the next frame is scheduled last.
- **Why it matters here:** One exception freezes the canvas silently; on human-training the autosave stops with it. D2 is a direct product of a public, non-idempotent `animate()`. The modal-pause rule is prose each new modal must re-implement.
- **Recommendation:** One small `FrameLoop` (section 7) in a low layer, composed by the shell, the editor page and the preview engine: idempotent `start`/`stop`, `suspend`/`resume`, a `catch` that stops and shows an error. Restrict `requestAnimationFrame` to that module by lint.
- **Trade-off:** Touches three hosts and the shell tests. Behaviour-preserving.
- **Verification:** Unit test that a throwing `update` leaves the loop stopped with an error flag; grep for `requestAnimationFrame`.
- **Checked:** lead (loops, absence of error handling) + reviewer.

#### D4. Simulation speed is the display refresh rate; wrong for human-driven modes — Medium

- **Kind:** Design weakness
- **Evidence:** No delta-time anywhere; one step per animation frame (`simulatorShell.ts:302-303`); `SIMULATION_FPS = 60` defines simulated time (`ts/math/worldUnits.ts:2`). Race finish time is `finishTime / 60` (`ts/simulator/racing/racePanel.ts:105`).
- **Why it matters here:** Per step the simulation is consistent, so trained brains are portable across machines — keep that. But at 120 or 144 Hz the race and human-training run 2–2.4 times faster than real time: the human has less reaction time than the AI opponents, and reported race seconds are simulated.
- **Recommendation:** Keep per-step physics. Add an optional fixed-step pacing mode to `FrameLoop` (60 steps per second, bounded catch-up) and enable it for Race and Human Backpropagation only.
- **Trade-off:** Two pacing modes to explain. No brain or file compatibility impact.
- **Verification:** Loop unit test with fake 144 Hz timestamps over one second gives 60 updates in paced mode.
- **Checked:** reviewer; lead confirmed no delta-time in `ts/car/` and `ts/simulator/core/`.

#### D5. Randomness is not injectable — Medium

- **Kind:** Design weakness · Drift
- **Evidence:** Unseeded `Math.random` in brain init, mutation and crossover (`ts/neural-network/network.ts:35,44,73,80,279-320`), replay sampling (`ts/car/brain/carLearningManager.ts:169-231`), traffic rows, spawning, and tree positions (`ts/world/generation/treeGenerator.ts:90-91`) directly under a comment claiming generation is deterministic for a seed (`:80-81`). The tree test asserts only `toBeDefined()` (`tests/unit/world/generation/worldGenerator.test.ts:227-236`).
- **Why it matters here:** A training regression cannot be replayed; mutation and crossover cannot be asserted; the documented "sync and async generation are identical" claim is untestable for trees.
- **Recommendation:** An `rng: () => number = Math.random` parameter on the network operations, `CarLearningManager`, the traffic row factory and the tree generator; tree positions use the existing seeded stream.
- **Trade-off:** Signature churn; "Regenerate items" becomes repeatable for an unchanged graph unless the seed is bumped.
- **Verification:** Same seed gives an identical mutated network and identical tree centres.
- **Checked:** lead (tree generator) + reviewer.

#### D6. No teardown for per-world objects — Medium

- **Kind:** Design weakness · Drift
- **Evidence:** `Viewport` listener removal is commented out (`ts/viewport/viewport.ts:302-306`) while a new `Viewport` is constructed on the same canvas at 8 sites, including every race restart. `MiniMap.disableInput()` (`ts/mini-map/miniMap.ts:152`) has no callers, although `AGENTS.md` says four hosts call it. The editor reassigns its tools before disabling the old ones (`worldEditorPage.ts:330` vs `:334`). `Controls` adds two anonymous `document` listeners per KEYS car that can never be removed (`ts/car/controls/controls.ts:69-118`).
- **Why it matters here:** Each world switch retains the previous world and doubles input handling.
- **Recommendation:** `Viewport.dispose()`; one `createWorldView(...)` helper returning `{ viewport, miniMap, camera, dispose }` used by the five hosts; disable editors before reassigning.
- **Trade-off:** Small API additions.
- **Verification:** Mock-canvas listener counts across two world loads.
- **Checked:** lead (`disableInput`, viewport) + reviewer.

#### D7. Shell subclasses copy world-session code — Low

- **Kind:** Design weakness
- **Evidence:** `getStartInfo` four times (`trainingSimulator.ts:198-218`, `trafficSimulator.ts:664-685`, `humanBackpropSimulator.ts:326-341`, `raceSimulator.ts:89-98`); green-wave twice; mini-map options four times. Strategies reach 28 members of the concrete `TrainingSimulator`. Per-step DOM writes in `racePanel.ts:90-109` and `humanTrainingPanel.ts:107-125`.
- **Recommendation:** Free functions plus the `createWorldView` helper; type strategies against a narrow context interface; cache last values in panel setters. No rewrite of the shell.
- **Checked:** reviewer.

### E. Domain model

#### E1. `Graph.hash()` is an incomplete, hand-maintained cache key — Medium

- **Kind:** Documented decision, challenged
- **Evidence:** `ts/math/graph/graph.ts:80-112` does not fold `highwayType`, which drives tier draw order (`ts/world/roadTiers.ts`), shield colour and exit-sign placement (`ts/world/roadSignage.ts:347,371-382`). `((s.layer ?? 0) << 7)` at `:85` with a negative layer sets all high bits and masks the lane-marking, roundabout and parking bits. **Reproduced by lead on the fresh build:** `residential` vs `primary` give the same hash; with `layer = -1`, toggling `parkingRight` or `roundabout` does not change the hash. Extra keys were already bolted on (`ts/world/world.ts:542-546`, `ts/world/worldSignageRenderer.ts:78`). Only training and the editor pass the hash in; traffic, human-training, race and the landing preview recompute it every frame (no `graphHash` in those files).
- **Why it matters here:** Every new `Segment` field needs a manual fold nothing enforces; two are already wrong. An inspect-mode road-type edit leaves draw order and signs stale; a parking edit on a negative-layer segment leaves the collision envelope stale. The opt-in threading protocol only reached two of six draw sites.
- **Recommendation:** `World` owns a numeric `geometryRevision`; every cache keys on it. Only the world editor computes `graph.hash()` (as a change detector) and bumps the revision. Remove `WorldDrawOptions.graphHash`, `#frameGraphHash`, `setFrameHash` and the `update(graphHash)` parameter. Fix the detector: fold `highwayType`, mix `layer` as its own term.
- **Trade-off:** One change across `World`, `TrafficManager`, the signage renderer and six draw sites.
- **Verification:** A test that sets each `SegmentMetadata` key in turn and asserts the hash changes; a spy test that `World.draw` on an unchanged world makes zero hash calls.
- **Checked:** lead (reproduced) + reviewer.

#### E2. `World.draw()` draws cars for one caller, and `world/types` depends on `Car` — Low

- **Kind:** Design weakness
- **Evidence:** `ts/world/types.ts:5,117-119` (`cars?: Car[]`, `bestCar`); `ts/world/world.ts:404-409`; only `ts/simulator/racing/raceSimulator.ts:346-347` passes them.
- **Recommendation:** Move race car drawing into `RaceSimulator.draw`; drop the two options and the `Car` type import.
- **Checked:** lead (import) + reviewer.

#### E3. `Car` depends on its renderer and on DOM-bound control implementations — Low

- **Kind:** Design weakness
- **Evidence:** `ts/car/car.ts:3-4` imports `PhoneControls` and `CameraControls` (constructed only in `ts/race/entry.ts`); `:6-10,148` constructs a `CarRenderer` per car. 32 test files need the `Image` mock to construct a `Car`. Every page, including the landing page, loads the webcam marker detector.
- **Recommendation:** A `ControlSource` interface instead of `instanceof` branches; delete `Car.draw` and use one shared `CarRenderer` with `car.toDrawData()`, as the training path already does.
- **Checked:** lead (imports) + reviewer.

#### E4. `Brain = unknown` — Low, reviewers disagree

- **Kind:** Documented decision, challenged
- **Evidence:** `ts/car/brain/carBrainAdapter.ts:5`; about ten `as NeuralNetwork` casts in the adapter, `poolManager.ts:43-82`, `simulatorShell.ts:272`, `humanBackpropSimulator.ts:462-463`, and an ad-hoc structural cast in `ts/ui/organisms/storePanel.ts:19-21`; a second `brainsCompatible` in `poolManager.ts:42-56`.
- **Assessment:** One reviewer judged it a justified boundary; another judged it type erasure. Both are right about different things: `Car` having no runtime edge to the network is worth keeping; pushing unchecked casts into five consumers is not.
- **Recommendation:** `export type Brain = NeuralNetwork` via `import type` in the adapter. The runtime graph is unchanged; the casts and the duplicate compatibility check go away. Do this only after H1 makes type-only edges explicit.
- **Checked:** reviewer.

### F. UI architecture

#### F1. Untrusted `.car` contents reach `innerHTML` unescaped — High

- **Kind:** Design weakness · Missing enforcement
- **Evidence:** `ts/car/loader/carLoader.ts:12-19` returns `JSON.parse(content)` as `CarInfo` with no check. `ts/ui/organisms/storePanel.ts:259-275` interpolates `c.data.maxSpeed`, `acceleration`, `friction`, sensor fields and the file name into `tbody.innerHTML`. `ts/ui/organisms/trafficPanel.ts:49-68` does the same for a spawned car. File names are interpolated into `title="…"` in `ts/ui/molecules/assetSelectors.ts:82-93,116-127`. There is no escape helper in `ts/`.
- **Why it matters here:** Sharing `.car` and `.world` files is a feature. A crafted file loaded once is stored in `loadedCars` and would run script on every landing-page visit, with access to the user's saved brains and worlds. This is a code-path finding; no exploit was run.
- **Recommendation:** Validate at the boundary (I1). One `html` tagged template in `ts/ui/atoms/` that escapes every interpolation, used at the five dynamic sinks. A `no-restricted-syntax` rule banning assignment of an untagged template with expressions to `innerHTML`.
- **Trade-off:** Files with string-typed numbers stop loading — say so in the alert.
- **Verification:** jsdom test loading `{"maxSpeed":"<img src=x onerror=1>"}` asserts the store panel contains no `img`; the lint rule fails on a reverted sink.
- **Checked:** lead (loader, both sinks, no helper) + reviewer.

#### F2. Car-config form logic exists three times and has diverged into a bug — Medium

- **Kind:** Design weakness
- **Evidence:** Readers in `trainingInitModal.ts:402-431`, `humanTrainingConfigModal.ts:111-140`, `carConfigPanel.ts:180-219`. `ts/ui/organisms/trainingPanel.ts:141` returns `parsed || defaultVal`, so a legitimate 0 becomes the default; the init modal allows 0 cars (`trainingInitModalTemplate.ts:57`, `min: 0`) and the panel then reads 100 (`trainingPanel.ts:262`).
- **Recommendation:** One `carConfigForm.ts` (fields, read, write) and one `readNumber(input, fallback)` using `Number.isNaN`.
- **Verification:** jsdom test: car count 0 in the modal gives 0 AI cars.
- **Checked:** lead (both lines; bug read from code, not executed) + reviewer.

#### F3. No custom-element convention — Medium

- **Kind:** Design weakness
- **Evidence:** 16 elements, five template styles, five outward-callback styles, one element with `disconnectedCallback` (`ts/ui/organisms/previewSimulator.ts:22-26`). Eleven constructors set `this.id`, and CSS is keyed on those ids. `stories/Organisms.stories.ts:55-64` documents that `document.createElement` throws for such elements in a real browser.
- **Recommendation:** One documented convention with `ts/ui/organisms/trafficPanel.ts` as the golden file (section 7). No base class.
- **Trade-off:** CSS id selectors migrate to tag selectors over time.
- **Verification:** jsdom test connecting each element twice asserts children are not duplicated.
- **Checked:** reviewer.

#### F4. Atomic tiers are not decidable, and TS and CSS disagree — Medium

- **Kind:** Documented decision, challenged
- **Evidence:** `AGENTS.md:76` defines atoms as having "no UI of their own"; `ts/ui/atoms/appIcon.ts` is a rendering element. `ts/ui/molecules/` holds seven elements and six non-elements. `<world-setup>` (file loading, store writes) is a molecule; `<preview-simulator>` (one canvas) is an organism. The five toolbar molecules are styled in `styles/organisms/_toolbar-panel.css`; `styles/atoms/_input.css:3-26` is scoped to an organism id.
- **Recommendation:** Keep Atomic Design; define tier by what a file imports, which lint can check — atom: no domain imports, only other atoms; molecule: atoms plus domain types and constants, never `store/` or `localStorage`; organism: anything else UI-legal. CSS takes the tier of the component it styles; atom and molecule CSS contain no `#id` selectors. Do not switch to feature folders.
- **Trade-off:** About four files change folder.
- **Verification:** Per-folder `no-restricted-imports`; grep finds no `#id` in `styles/atoms` or `styles/molecules`.
- **Checked:** lead (atoms definition) + reviewer.

#### F5. Page markup duplicated six times with drift — Medium (charset) / Low (rest)

- **Kind:** Drift
- **Evidence:** `<meta charset>` is present only in `index.html`; absent from all five `html/*.html`, which contain non-ASCII text. A ~55-line `<head>` block and the simulator body skeleton are copied across pages; title formats differ.
- **Recommendation:** Add `<meta charset="utf-8">` to the five pages now. A small test that reads the six HTML files and asserts the shared head lines are identical. No generator.
- **Checked:** lead (charset) + reviewer.

#### F6. Dead and stale UI-adjacent code — Low

- **Evidence:** `WorldLoader` and the `CarLoader` class are never constructed in `ts/` (only their pure parse functions are used). Comments describing a "classic script" constraint that no longer exists remain in `carLoader.ts:7-10`, `worldLoader.ts:5-8`, `storeManager.ts:22-26`.
- **Recommendation:** Delete the dead classes and the stale comments.
- **Checked:** lead (no constructions) + reviewer.

### G. CSS and design system

#### G1. Duplicate and drifted selector definitions across tiers — Medium

- **Kind:** Drift
- **Evidence (reviewer):** 62 of 527 top-level selectors are defined in more than one file; 47 identical, about 10 drifted (e.g. `.ti-source` in `_param-grid.css:36` vs `_modals.css:111`; `.store-panel-title` in `_label.css:71` vs `_store-panel.css:64`).
- **Why it matters here:** The later import wins, so editing the atom copy does nothing.
- **Recommendation:** One owner per selector in the lowest tier. A ~60-line `scripts/check-css.mjs` that fails on a selector defined in two files and on raw colour, font-size or font-family outside `tokens.css`. A hand-written script beats a stylelint dependency for three checks.
- **Checked:** reviewer.

#### G2. No cascade layers; global `button` and `label` rules force specificity escalation — Medium

- **Kind:** Design weakness
- **Evidence:** No `@layer` anywhere (lead). Global element rules at `styles/atoms/_base.css:85-107` and `_button.css:232-255`, undone by rules such as `#trainingManagerPanel button:not(.btn-lg):not(.btn-sm):not(.num-btn)` (`_training-panel.css:117`); 167 id selectors.
- **Recommendation:** Native `@import '…' layer(name)` in `index.css` with order tokens, base, atoms, molecules, organisms, templates, pages. One change, because unlayered rules beat layered ones.
- **Verification:** Visual tests.
- **Checked:** lead (`@layer` absent) + reviewer.

#### G3. Typography tokens bypassed; nothing checks — Low

- **Evidence:** 0 raw colours outside `tokens.css` (lead). 48 raw `font-size` values, 10 raw `font-family` values including the typo `font-family: Ariel` (`styles/templates/_race-layout.css:85`, lead).
- **Recommendation:** Map to tokens; fix the typo; enforce with the G1 script.
- **Checked:** lead (colours, typo) + reviewer.

#### G4. CSS delivery — Low

- **Evidence:** Each page links one entry that imports `index.css` that imports the leaves — three levels, 35–36 files (browser-confirmed), every organism on every page.
- **Recommendation:** Three `<link>` tags per page (`index.css`, the template, `_mobile.css`) removes one level. Self-host the two font families if offline use or stable visual baselines matter.
- **Checked:** measured + reviewer.

### H. Types and compiler configuration

#### H1. Source imports do not describe the runtime module graph — Medium

- **Kind:** Missing enforcement
- **Evidence:** 102 value-syntax imports elided (section 2). `@typescript-eslint/consistent-type-imports` is off. `npx tsc --noEmit --verbatimModuleSyntax` reports 16 errors (lead re-ran).
- **Why it matters here:** Without a bundler the emitted import list is the load graph. Today a refactor can turn a type-only edge into a real load, a real cycle, or a lost side effect, and the source gives no signal.
- **Recommendation:** Enable `consistent-type-imports` and auto-fix the 102; then set `verbatimModuleSyntax: true` and fix the 16.
- **Trade-off:** A mechanical diff across about 60 files.
- **Verification:** The graph script reports zero elided edges.
- **Checked:** lead, measured.

#### H2. `tsconfig.json` hardening that costs almost nothing — Medium

- **Kind:** Design weakness
- **Evidence:** 11 `@types/*` files (chai, react, mdx and others) are part of the browser program (lead, `--listFilesOnly`). `noImplicitOverride` gives 18 errors (lead). Reviewer-measured: `"types": []` plus explicit `lib` compiles clean; `noUnusedParameters` 2 errors; `noFallthroughCasesInSwitch` and `noImplicitReturns` 0. About 100 of 121 lines are the commented `tsc --init` template.
- **Recommendation:** `include: ["ts"]`, `types: []`, `lib: ["ES2022","DOM","DOM.Iterable"]`, `noImplicitOverride`, `noEmitOnError`, `noUnusedParameters`, `removeComments`; delete the template. Do **not** adopt `noUncheckedIndexedAccess` (906 errors) or `exactOptionalPropertyTypes` (74).
- **Checked:** lead (two flags, leakage) + reviewer (the rest).

### I. Persistence and data contracts

#### I1. No validation at the persistence boundary; one wrong file breaks five pages — Critical

- **Kind:** Design weakness
- **Evidence:** World and car files are parsed and stored with no shape check (`ts/world/loader/worldLoader.ts:10-17`, `ts/car/loader/carLoader.ts:12-19`), persisted and selected immediately (`ts/ui/molecules/assetSelectors.ts:211-222,242-244`). All five app pages then call `World.load(...)` with no `try` (`worldModeBehavior.ts:116`, `trafficSimulator.ts:237`, `raceSimulator.ts:143`, `humanBackpropSimulator.ts:167`, `worldEditorPage.ts:318`) inside an un-caught boot. `ts/world/world.ts:189` force-unwraps `loadMarking(m)!`, which returns `null` for an unknown type (`ts/world/markings/markingLoader.ts:41-45`). `Graph.load` assumes every endpoint is in `points` (`ts/math/graph/graph.ts:20-27`).
- **Why it matters here:** The bad entry sits in `localStorage` as the active selection, so every app page fails at boot on every reload. Recovery is possible only from the landing page's storage tab — which F1 shows can itself be broken by a malformed car. A world with a new marking type opened by an older cached build fails the same way.
- **Recommendation:** Hand-written `parseWorldInfo(raw: unknown)` and `parseCarInfo(raw: unknown)` next to explicit DTO types, called at the three ingress points (file load, store initialisation, bundled-asset fetch). Filter null markings. Page hosts wrap `World.load` and fall back to an empty world with a visible message.
- **Trade-off:** About 150 lines of validators to keep in step with the schema; a DTO type keeps them honest.
- **Verification:** Unit tests feeding `{}`, a `.car` file, raw OSM JSON and an unknown marking type to both parsers; a boot test with a poisoned `loadedWorlds`.
- **Checked:** lead (loaders, five call sites, force-unwrap) + reviewer. The failing boot was derived from code, not run in a browser.

#### I2. `localStorage` has ten access points and unguarded writes, one inside the frame loop — High

- **Kind:** Design weakness · Missing enforcement
- **Evidence:** 15 `setItem` sites, 4 guarded (reviewer; lead confirmed the count of 15). `ts/simulator/humanTraining/brainAutoSave.ts:39` writes unguarded and is called from the simulator `update`. `savePoolToStorage` is unguarded (`ts/simulator/training/genetics/storageManager.ts:49-52`). On failure the store only warns to the console yet the new asset is still selected (`ts/store/storeManager.ts:75-85`). `'bestPool'` is spelled as a literal in four files; the `toolbar-collapsed:*` keys are in neither `SM_TRACKED_LS_KEYS` nor the `AGENTS.md` table.
- **Why it matters here:** Large worlds make "storage full" a normal state. In that state the human-training loop stops at its next autosave, "Save pool" throws before the download, and a world too large to persist silently disappears after navigation.
- **Recommendation:** One leaf module `ts/store/localStore.ts`: an `LS_KEYS` registry (from which the tracked-keys list derives), `readJson`, `writeJson(): boolean`, `remove`. Ban the `localStorage` global elsewhere by lint. Surface failure in the UI where data is at stake; do not select an asset that failed to persist.
- **Trade-off:** `world/signageLanguage.ts` and `car/controls/markerDetector.ts` import a store-layer leaf (the same precedent as `math/serialization.ts`).
- **Verification:** Unit tests with a throwing storage stub; the lint rule.
- **Checked:** lead (autosave, count) + two reviewers independently.

#### I3. The world file format is whatever `JSON.stringify` finds on live objects — Medium

- **Kind:** Documented decision, challenged
- **Evidence (reviewer):** `Graph`, `Polygon`, `Envelope`, `Corridor`, `Marking`, `Segment` and `Point` have no save method; the world save stringifies the live instances (`ts/world/world.ts:278,285,286`). In the bundled city world, 77% of the markings bytes are derived geometry the loader never reads. The 19-field segment metadata list is hand-copied four times (`ts/math/primitives/segment.ts:17-88`, `ts/math/graph/graph.ts:32-51`) and again in the hash.
- **Why it matters here:** Adding a public field silently changes the file format; a `#private` field is silently dropped; a field missed in `Graph.load` is written but lost on reload. The bloat feeds I2.
- **Recommendation:** Explicit `Marking.toJSON()` and `Graph.toJSON()`; one `SEGMENT_METADATA_KEYS` array driving the constructor, load, save and hash. Backward-compatible — the loader already ignores the extra fields.
- **Verification:** Round-trip test asserting the exact key set of a serialized marking and segment.
- **Checked:** reviewer.

#### I4. Schema versioning is ad hoc — Medium

- **Kind:** Design weakness · Drift
- **Evidence:** `ts/world/world.ts:89,249,277` — the literal 3 three times, with the migration applied when `version !== 3`, so a future version 4 file would be migrated again. `CarInfo` and every `localStorage` value are unversioned. Migration logic is duplicated in `scripts/migrate-*.mjs`. No test loads the bundled `store/` assets. `docs/SaveLoad.md:147-158` still describes version 2.
- **Recommendation:** `WORLD_SCHEMA_VERSION` and an ordered `migrations[]` applied inside `parseWorldInfo`; an additive `version` on `CarInfo`; one tiny frozen fixture per version plus every bundled asset loaded in a unit test.
- **Verification:** The fixture test, and a test that a version 4 fixture is not migrated.
- **Checked:** lead (version lines) + reviewer.

### J. Performance architecture

#### J1. `Graph` has no endpoint or adjacency index — High

- **Kind:** Design weakness
- **Evidence:** `ts/math/graph/graph.ts:20-27` resolves each segment endpoint with `points.find(p => p.equals(...))`. `:224-243` runs Dijkstra with a full neighbour scan per step and `Math.min(...distances)` evaluated inside a `find` callback. Two reviewers independently timed `Graph.load` on the bundled city world (18,468 points, 19,854 segments) in Node at 2.6 s and 3.0–3.3 s; one measured 25 ms with a `"x,y"` map, and `World.load` at 4.85 s in total. Four consumers built private endpoint indexes instead (`trafficManager.ts:53-54`, `worldEditorOsmImport.ts:187-198`, `streetWalk.ts`, `roadSignage.ts`).
- **Why it matters here:** Every page that opens the bundled city world blocks for about 5 s with no progress display. Adding a target marking to a large world would make training and race hang at start. The rule "no pairwise `Point.equals` scans" was applied consumer by consumer, so the two paths nobody profiled still have it.
- **Recommendation:** A `Map` in `Graph.load` (five lines). A lazily built adjacency on `Graph`, invalidated by the E1 revision; a heap-based shortest path over it. Migrate the private indexes as they are next touched.
- **Verification:** The operation-count test from J4 at N and 2N; existing graph and corridor tests for output equality.
- **Checked:** lead (code) + reviewers (timings, in Node, not a browser).

#### J2. No spatial index over static world geometry — Medium

- **Kind:** Design weakness
- **Evidence (reviewer, Node timings on the city world):** `World.draw` scans all 83,047 road borders each frame (`ts/world/world.ts:454-455`), 12.4 ms, where a grid query for the same answer takes 0.03 ms. `Camera` runs six world-wide prefilter scans (`ts/camera/camera.ts:302-304,408,438`), about 30 ms per frame. A `SpatialHashGrid` over the same borders already exists for collision only.
- **Why it matters here:** This is the structure behind the long list of per-loop performance patches in `AGENTS.md`: each made one scan cheaper, none removed it.
- **Recommendation:** One static-geometry index owned by `World`, built at load and generation end, on a small shared cell-index core extracted from `ts/math/spatialGrid.ts` and `ts/world/generation/ownerGrid.ts`. `world.queryVisible(rect)` and `world.queryNear(x, y, r)` used by `World.draw`, the collaborator renderers and `Camera`. Results re-sorted by original index, because draw order is load-bearing.
- **Trade-off:** One more structure to rebuild on graph change.
- **Verification:** Operation-count test; pixel-identical baselines.
- **Checked:** reviewer.

#### J3. Culling has no shared frame context — Medium

- **Kind:** Design weakness
- **Evidence:** The training car cull rectangle is `viewPoint ± canvas × 2` and ignores zoom (`ts/simulator/training/modes/worldModeBehavior.ts:245-248`, lead), while the visible half-extent is `canvas / 2 × zoom`. Traffic-mode cars, the mini-map and the graph editor overlay are unculled (reviewer). `EditorViewport` has no `getVisibleBounds`.
- **Why it matters here:** Derived from code, not observed: beyond zoom 4, on-screen cars near the edges would be skipped.
- **Recommendation:** Compute `viewport.getVisibleBounds()` once per frame and pass that one rectangle to world draw, the car draw plan, the heatmap and editor overlays. Cull inside `buildSimulatorCarDrawPlan` before `toDrawData()`.
- **Verification:** Unit test that a car at 0.9 × the visible half-extent at zoom 10 is in the plan.
- **Checked:** lead (cull code) + reviewer.

#### J4. No performance guard can detect a reintroduced O(n²) — Medium

- **Kind:** Missing enforcement
- **Evidence (reviewer):** `tests/unit/benchmark/performance.test.ts` uses at most 1,000 elements with 1–2 s wall-clock ceilings.
- **Recommendation:** `complexity.test.ts` with deterministic operation counts: spy on `Point.prototype.equals`, `Segment.prototype.includes` and `Segment.prototype.distanceToPoint`; run `Graph.load`, `World.load` and one `World.draw` on a synthetic grid at N and 2N segments; assert `calls(2N) <= 2.5 × calls(N)`. Flake-free; it fails today on `Graph.load`.
- **Checked:** reviewer.

### K. Testing and verification

#### K1. The only checks that run the shipped pipeline cannot fail a pull request — High

- **Kind:** Missing enforcement
- **Evidence:** `.github/workflows/test.yml:58` sets `continue-on-error: true` on the Playwright job. 12 spec files; 10 collect console or page errors (lead), but they share that job — and in six cases a test body — with pixel comparisons whose baselines were captured on macOS.
- **Why it matters here:** Elided registration, an HTML id or path mismatch, a cycle, or a stray package import are visible only in a browser. The tests that would catch them exist and are switched off as a gate.
- **Recommendation:** Split into `tests/e2e/` (functional tests plus a new boot smoke — a **blocking** CI job) and `tests/visual/` (screenshots only, non-blocking). Boot smoke per page and mode, un-paused for about a second: no page error, no console error, no same-origin failed request, no undefined custom elements, main canvas not blank.
- **Trade-off:** One more blocking job, a few minutes including the browser download.
- **Verification:** Delete a needed registration import on a scratch branch; the job must go red.
- **Checked:** lead + reviewer. CI run history not checked.

#### K2. Test code is never type-checked — Medium

- **Kind:** Missing enforcement
- **Evidence:** `tsconfig.json` excludes `tests/**`; ESLint parses tests with `project: null`. A reviewer type-checked them with the project's options: **137 errors in 26 files** (lead confirmed the count in its output). `tests/unit/simulator/core/simulatorShell.test.ts:3,94,105,125` type-imports `ts/simulator/panels/…` and `ts/panels/…`, which no longer exist (lead).
- **Recommendation:** `tsconfig.test.json` extending the base and a CI step `tsc -p tsconfig.test.json --noEmit`; fix the 137.
- **Checked:** lead (stale imports, count) + reviewer.

#### K3. CI lint auto-fixes and ignores warnings; the coverage gate has a blind spot — Medium

- **Kind:** Missing enforcement
- **Evidence:** CI runs `npm run lint`, which is `eslint --fix` (`package.json`, `test.yml:26`); no `--max-warnings`; `no-unused-vars` is a warning. `vitest.config.ts` has no `coverage.include`, so a module no test imports is not counted; nine of ten organisms have no test (reviewer). The `forks`/`threads` isolation blocks in `vitest.config.ts:24-33` are not options of the installed vitest (reviewer, from its typings).
- **Recommendation:** `eslint --max-warnings 0` in CI; `coverage.include: ['ts/**/*.ts']` with thresholds reset just under the measured values; delete the dead config.
- **Checked:** lead (lint script, no include) + reviewer.

#### K4. `AGENTS.md` says canvas output is verified by visual tests; it is not — Medium

- **Kind:** Drift
- **Evidence:** `AGENTS.md:104` ("verified pixel-identical by visual tests") against every screenshot spec masking all canvases (e.g. `tests/visual/simulator.spec.ts:19`).
- **Recommendation:** Correct the claim; add the non-blank canvas assertion to the boot smoke; keep recording-context unit tests for ordering.
- **Checked:** reviewer.

### L. Rules, documentation and the agent workflow

#### L1. 29 of 49 documented rules are enforced by nothing — High

- **Kind:** Missing enforcement
- **Evidence:** Section 4.
- **Why it matters here:** Per task, the only conformance gate is what the reviewer agent runs mechanically. Every prose-only rule goes unverified until the next audit, which is the audit-then-remediate cycle visible in `tasks/archive/`.
- **Recommendation:** The enforcement set in section 9, behind one `npm run check` that the build agent, the reviewer and CI all call.
- **Checked:** reviewer; lead spot-checked the lint guards and several rows.

#### L2. `AGENTS.md` is 82 KB of mixed rules and history, loaded on every task — Medium

- **Kind:** Design weakness
- **Evidence:** 314 lines, 9,504 words (lead). "Architecture rules" is 71% of the file in 64 bullets, of which the short rule-shaped ones are about 8% (reviewer). Stale statements include Node 18/20/22 (CI runs 20 and 22), "7 spec files" (12), a listed `agents/build.md` that does not exist, a macOS-only tool path, and a traffic-state encoding that contradicts `ts/car/sensors/sensor.ts:23-30` (lead).
- **Recommendation:** Section 8.
- **Checked:** lead + reviewer.

#### L3. Storybook is an unverified, undocumented third build of the same source — Medium

- **Kind:** Design weakness
- **Evidence (reviewer):** Stories import the real elements from `ts/` through a custom Vite resolver (`.storybook/main.ts:31-51`) — a third pipeline after `tsc` and vitest. Not built in CI, not type-checked, not mentioned in `AGENTS.md` or `docs/`. Brings about 30 packages plus `lit` and a direct `vite`. `playwright` and `eslint-config-prettier` are also unused dev dependencies (lead: neither is imported).
- **Recommendation:** Remove Storybook, `lit`, the direct `vite`, `playwright` and `eslint-config-prettier`. Replace with one static gallery page that loads the real `/js/ui/…` modules, included in the boot smoke.
- **Trade-off:** Loses the controls playground; a one-time port. This assumes Storybook is not used day to day — your call.
- **Checked:** reviewer; lead confirmed the dev dependencies and that `lit` is not imported under `ts/`.

#### L4. Documentation drift and loose workflow items — Low

- **Evidence:** `docs/Architecture.md:32,44` says 81 test files and 5 specs (109 and 12); `:273,306` place panels under `ts/simulator/`; `:367,573` reference a `ts/types.ts` that does not exist. `tasks/arch-violations-cleanup.md` and `tasks/20260813-landing-scroll-performance/` are finished but not archived (lead). `.opencode/skills/task-planning/SKILL.md` hard-codes another machine's absolute paths and says the repo has no automated tests (reviewer).
- **Recommendation:** A doc-path check in the repo check script; remove all counts from prose; archive the two items.
- **Checked:** lead (counts, loose tasks) + reviewer.

---

## 4. Rule → enforcement matrix

Compiled by the area reviewer from `AGENTS.md`; "holds" means the current tree was checked.

| #   | Rule                                                            | Enforced by                                  | Status     |
| --- | --------------------------------------------------------------- | -------------------------------------------- | ---------- |
| 1   | `tsc` only; one module entry per page                           | nothing (holds)                              | Prose      |
| 2   | Never edit `js/`                                                | `js/` is gitignored                          | Mechanical |
| 3   | Run `fix:all` before commit                                     | CI Prettier check; lint only for non-fixable | Partial    |
| 4   | `.js` extension in relative imports                             | compiler (`nodenext` + `"type": "module"`)   | Mechanical |
| 5   | No runtime dependencies                                         | nothing                                      | Prose      |
| 6   | Canvas 2D only                                                  | nothing                                      | Prose      |
| 7   | `#` private fields                                              | nothing                                      | Prose      |
| 8   | `static load` + instance method                                 | per-class unit tests                         | Unit, part |
| 9   | No circular imports                                             | nothing                                      | Prose      |
| 10  | Type-only imports use `import type`                             | nothing                                      | Prose      |
| 11  | `ts/math/**` imports no higher layer                            | lint                                         | Mechanical |
| 12  | `ts/world/editors/**` uses ports only                           | lint                                         | Mechanical |
| 13  | Car never imports NeuralNetwork, audio, explode                 | nothing (holds)                              | Prose      |
| 14  | Sensor holds no Car reference                                   | nothing                                      | Prose      |
| 15  | CarPhysics knows no Car or control subtypes                     | nothing                                      | Prose      |
| 16  | Renderers take plain draw data                                  | behaviour tests; no import guard             | Unit, part |
| 17  | `CarLearningManager` never imports NeuralNetwork                | nothing                                      | Prose      |
| 18  | Domain does not import UI; shared types in domain `types.ts`    | nothing (except row 12)                      | Prose      |
| 19  | `WorldEditor` page host is the only constructor of view objects | lint covers editors only                     | Partial    |
| 20  | Renderer collaborators never call back into `World`             | nothing                                      | Prose      |
| 21  | Placement modules are canvas- and DOM-free                      | node-environment tests on exercised paths    | Partial    |
| 22  | `Brain = unknown` is opaque                                     | compiler                                     | Mechanical |
| 23  | All custom elements defined in `ts/ui/`                         | nothing (holds)                              | Prose      |
| 24  | Templates sit beside their element                              | nothing                                      | Prose      |
| 25  | Atomic tier definitions                                         | nothing; contradicted by `appIcon.ts`        | Prose      |
| 26  | CSS: no raw hex or rgba                                         | nothing in CI (holds)                        | Prose      |
| 27  | CSS: no raw px for spacing, font, radius                        | nothing                                      | Prose      |
| 28  | Page CSS entry; fonts link on all pages                         | nothing (holds)                              | Prose      |
| 29  | Key routing only through `KeyboardManager`                      | nothing (holds)                              | Prose      |
| 30  | Touch only through `PointerGestures`                            | nothing                                      | Prose      |
| 31  | Editors and modals push/pop bindings                            | editor tests; modals none                    | Unit, part |
| 32  | `latchOnly` semantics                                           | unit tests                                   | Unit       |
| 33  | `Car.load` clears an incompatible brain                         | unit tests                                   | Unit       |
| 34  | `trainStep` guards and clamp                                    | unit and property tests                      | Unit       |
| 35  | Never reassign `world.markings`                                 | nothing; the field is plain mutable          | Prose      |
| 36  | Generation skips buildings when source is OSM                   | unit test                                    | Unit       |
| 37  | Sync and async generation give identical output                 | nothing found                                | Prose      |
| 38  | `unionGen` ≡ `Polygon.union`                                    | nothing                                      | Prose      |
| 39  | Building filter: non-overlap and determinism                    | unit test                                    | Unit       |
| 40  | Endpoint index ≡ brute force                                    | unit test                                    | Unit       |
| 41  | No O(n²) scans in the draw path; one hash per frame             | nothing                                      | Prose      |
| 42  | Draw-order cache keyed on hash and envelope count               | nothing found                                | Prose      |
| 43  | Viewport culling                                                | bounds tested; wiring at draw sites not      | Unit, part |
| 44  | Camera painter's order "verified by visual tests"               | false claim: canvases are masked             | Prose      |
| 45  | Light override and state encoding                               | unit tests                                   | Unit       |
| 46  | Blocking modals pause via `#modalOpen`                          | nothing                                      | Prose      |
| 47  | New `localStorage` keys registered in the tracked list          | nothing                                      | Prose      |
| 48  | Pure-module tests need no DOM; deterministic tests              | node default environment for the first       | Partial    |
| 49  | Process: docs sync, graph refresh, archive, tests for new code  | skill prose                                  | Prose      |

**Summary:** 49 rules — 5 mechanical, 4 partly mechanical, 11 guarded by behaviour tests, **29 prose-only**. Cheap to enforce: rows 13–18 with the layer table; 5, 7, 10, 29, 30 with built-in ESLint rules; 1, 9, 23, 24, 26, 28 with one repo check script; 35 with `readonly`; 47 with one unit test; 44 and 46 with the boot smoke.

---

## 5. Cost of the fixed constraints

| Constraint                   | What it costs today                                                                                 | Mitigation inside the constraint                                                                                                                                     |
| ---------------------------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No bundler: no tree-shake    | Every statically reachable module loads: 81–134 requests per page; 13–15 dead modules on four pages | Remove pure bare imports (B1); `import type` truth (H1); `ControlSource` so race-only code loads only on the race page (E3); dynamic `import()` for the OSM importer |
| No bundler: no concatenation | 4–6 sequential discovery round trips                                                                | Generated `<link rel="modulepreload">` lists, checked by the repo script — only if first-load time matters                                                           |
| No minifier                  | 955 KB emitted, 21% comments                                                                        | `removeComments: true`; rely on host compression (not checked)                                                                                                       |
| No content hashing           | A browser can run modules from two deploys; orphans linger                                          | Publish into `js/<build-id>/` and rewrite the six `<script src>`; imports are relative so they follow. Clean build in the publish script (B2)                        |
| `tsc` is the only compiler   | Unit tests execute a different pipeline; elision is invisible                                       | `verbatimModuleSyntax` (H1); blocking boot smoke on real pages (K1)                                                                                                  |
| No runtime dependencies      | Hand-written validators, escaping, spatial index, frame loop                                        | Each is under 150 lines; one shared implementation instead of several (I1, F1, J2, D3)                                                                               |
| No CSS tooling               | No scoping; duplicate selectors; 3-level `@import`                                                  | Native `@layer` (G2); a 60-line check script (G1); three `<link>` tags per page (G4)                                                                                 |
| Static hosting, root paths   | Cannot host under a sub-path                                                                        | Accept; or one `<base href>` plus relative URLs if ever needed                                                                                                       |
| Zero deps, except fonts      | Cross-origin, render-blocking stylesheet on every page; visual baselines depend on it               | Self-host two woff2 families                                                                                                                                         |
| Dev tooling "not npm"        | 509 packages in the lockfile, about 30 of them for a Storybook nothing verifies                     | Remove it (L3); hand-written scripts instead of new lint plugins                                                                                                     |

---

## 6. Target architecture

Only the differences from today.

### One layer table (lowest first; a layer may import only layers above it in this list)

| Layer | Path globs (after the moves in A1)                                                                      | Notes                                                                 |
| ----- | ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| 0     | `ts/math/**`                                                                                            | Pure. Already guarded.                                                |
| 1     | `ts/rendering/**`, `ts/input/**`                                                                        | Primitive renderers; input utilities. No domain imports.              |
| 2     | `ts/neural-network/**`, `ts/audio/**`, `ts/car/**`, `ts/world/**` except `page/` and `entry.ts`         | `car` → `neural-network` only from `car/brain/carBrainAdapter.ts`.    |
| 3     | `ts/viewport/**`, `ts/mini-map/**`, `ts/camera/**`                                                      | View infrastructure.                                                  |
| 4     | `ts/store/**`, `ts/simulation/**` (new: genetics, grid utilities, shared simulation types)              | DOM-free services.                                                    |
| 5     | `ts/ui/**`                                                                                              | Tier inside UI decided by imports (F4). Never imports layer 6.        |
| 6     | `ts/simulator/**`, `ts/world/page/**`, `ts/landing/**`, `ts/race/**`, `ts/traffic/**`, every `entry.ts` | Page hosts and bootstraps. The only layer that wires things together. |

```mermaid
graph TD
  P[6 pages and entries] --> U[5 ui]
  P --> S[4 store, simulation]
  P --> V[3 viewport, mini-map, camera]
  U --> S
  S --> D[2 car, world, neural-network, audio]
  V --> D
  U --> D
  D --> R[1 rendering, input]
  R --> M[0 math]
```

Edges that violate this table today, all removed by A1, C1 and E2: `ui` → `simulator/training/genetics` (5), `ui` → `simulator/types` (3), `ui` → `landing` (1), `landing` → `simulator` utilities (2), `world/types` → `car` (type-only).

### State and communication

- **Simulation state** lives in DOM-free domain objects (`TrainingSession`, the simulators). Elements are views: pushed data in, `setXListener` callbacks out.
- **Loop state** (`paused`, `renderInterval`, elapsed steps) lives in the frame loop, not in a toolbar.
- **Persisted state** goes through one module, `ts/store/localStore.ts`, which owns the key registry. `StoreManager` stays a singleton.
- **Page contract** is one object per page (`SimulatorPageHost` generalised) built with checked lookups.

### Frame loop

- `update()` advances **all** simulation state, including `world.update()` for traffic lights. `draw()` reads only.
- One `FrameLoop` implementation; idempotent start; errors stop the loop visibly.
- Per-step physics unchanged. Optional real-time pacing for the two human-driven modes.

### Custom-element convention

- Template constant rendered once in `connectedCallback`; no attribute writes in the constructor; style by tag name.
- Outward API: `setXListener(cb)` only. Inward: plain methods taking data.
- `disconnectedCallback` is required when anything is registered outside the element's subtree.
- Dynamic HTML only through the escaping `html` tag.

### Persistence

- A DTO type per file format (`WorldInfo`, `CarInfo`), separate from the live classes.
- `parseX(raw: unknown)` at every ingress; ordered `migrations[]`; explicit `toJSON()` on everything saved.
- A graph `revision` is the cache key; `Graph.hash()` is only the editor's change detector.

---

## 7. Golden patterns

Point agents at these. Where the file already exists, it **is** the pattern.

| Pattern                               | Golden example                                                                                           | Its test                                                        |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Pure domain module                    | `ts/car/physics/carPhysics.ts` over `ts/car/carState.ts`                                                 | `tests/unit/car/physics/`                                       |
| Renderer consuming plain draw data    | `ts/simulator/training/simulatorCarDrawPlan.ts` + `ts/simulator/training/rendering/simulatorCars.ts`     | `tests/unit/simulator/training/rendering/simulatorCars.test.ts` |
| Organism as a view                    | `ts/ui/organisms/trafficPanel.ts` + `trafficPanelTemplate.ts`                                            | to add: connect-twice jsdom test                                |
| Small element                         | `ts/ui/atoms/appIcon.ts`                                                                                 | —                                                               |
| Port with its lint guard              | `EditorViewport` / `WorldEditorPersistence` in `ts/world/types.ts`, guard in `eslint.config.mjs:158-187` | `tests/unit/world/page/storeWorldEditorPersistence.test.ts`     |
| DOM-free collaborator, injected I/O   | `ts/simulator/humanTraining/brainAutoSave.ts` (add the failure callback)                                 | `tests/unit/simulator/humanTraining/brainAutoSave.test.ts`      |
| Time-sliced generator                 | `ts/world/generation/generationProgress.ts` + `chunkedUnion.ts`                                          | `tests/unit/world/generation/worldGenerator.test.ts`            |
| Keyboard binding                      | `ts/input/simulatorShortcuts.ts` with `KeyboardManager.pushBindings`                                     | `tests/unit/panels/keyboardManager.test.ts`                     |
| Loop lifecycle                        | `ts/landing/previewSimulatorEngine.ts` (model for `FrameLoop`)                                           | to add                                                          |
| Equivalence guard for an optimisation | `tests/unit/world/streetWalk.test.ts:76` (index ≡ brute force)                                           | itself                                                          |

Patterns that do not exist yet — proposed shapes:

**Frame loop** (layer 1)

```ts
export class FrameLoop {
  #id = 0;
  #suspended = 0;
  error: unknown = null;
  constructor(
    private readonly step: () => void, // all simulation state
    private readonly render: (time: number) => void, // reads only
    private readonly onError: (e: unknown) => void,
  ) {}
  start(): void {
    if (this.#id) return; // idempotent
    this.#id = requestAnimationFrame(this.#tick);
  }
  stop(): void {
    cancelAnimationFrame(this.#id);
    this.#id = 0;
  }
  suspend(): void {
    this.#suspended++;
  } // blocking modals
  resume(): void {
    this.#suspended--;
  }
  #tick = (time: number): void => {
    this.#id = 0;
    try {
      if (!this.#suspended) this.step();
      this.render(time);
    } catch (e) {
      this.error = e;
      this.onError(e); // visible message; loop stays stopped
      return;
    }
    this.start();
  };
}
```

**Checked page contract** (layer 6)

```ts
export function requireElement<T extends HTMLElement>(
  tag: string,
  ctor: new () => T, // value import: registration cannot be elided
): T {
  const el = document.querySelector(tag);
  if (!(el instanceof ctor))
    throw new Error(`<${tag}> is missing or not registered`);
  return el;
}
```

**Escaping template** (`ts/ui/atoms/html.ts`)

```ts
const esc = (v: unknown): string =>
  String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const html = (s: TemplateStringsArray, ...v: unknown[]): string =>
  s.reduce((out, part, i) => out + esc(v[i - 1]) + part);
```

**Versioned persisted type**

```ts
export const WORLD_SCHEMA_VERSION = 3;
const migrations: Record<number, (w: RawWorld) => RawWorld> = {
  1: bakeLegacyGeometry, // 1 -> 2
  2: flipMarkingDirections, // 2 -> 3
};
export function parseWorldInfo(raw: unknown): WorldInfo | null {
  if (!isRecord(raw) || !isGraphInfo(raw.graph)) return null;
  let w = raw as RawWorld;
  for (let v = w.version ?? 1; v < WORLD_SCHEMA_VERSION; v++)
    w = migrations[v](w);
  return toWorldInfo(w); // drops unknown marking types
}
```

**Layer guard generated from one table** (`eslint.config.mjs`)

```js
const LAYERS = [
  ['ts/math/**'],
  ['ts/rendering/**', 'ts/input/**'],
  ['ts/neural-network/**', 'ts/audio/**', 'ts/car/**', 'ts/world/**'],
  ['ts/viewport/**', 'ts/mini-map/**', 'ts/camera/**'],
  ['ts/store/**', 'ts/simulation/**'],
  ['ts/ui/**'],
];
// for each layer i: files = LAYERS[i]; forbid importing any dir of LAYERS[j > i]
// plus every page directory.
```

---

## 8. Proposed `AGENTS.md` shape

Target: under 150 lines, every rule one line, every rule tagged with what enforces it.

1. **Commands and the gate** — `npm run check` is the definition of done.
2. **Fixed constraints** — five bullets.
3. **Layer table** — the table from section 6, stated to mirror the lint config; sanctioned exceptions listed with file names.
4. **Rules** — grouped (imports; car and simulation boundaries; custom elements; input; CSS; persistence; tests). Each ends with `[tsc]`, `[lint]`, `[test: file]`, `[check]` or `[review]`.
5. **Gotchas** — at most 15 one-liners (car angle, binary step, `Polygon.union` fragility, `world.markings` identity).
6. **Entry points and `localStorage` keys** — two tables, generated or checked by the repo script.
7. **Doc map** — area → `docs/*.md`.

**Move to `docs/`:** every "(perf)" incident narrative → a new `docs/Performance.md`, keeping the invariant as one line in section 4; the OSM import detail → `docs/OSMImport.md`; human-backprop and learning-manager detail → `docs/Simulators.md` / `docs/NeuralNetwork.md`.

**Delete:** test and coverage counts, per-phase test lists, graph node counts, the CI section (duplicates the workflow file), machine-specific paths, "now / previously" history.

---

## 9. Roadmap

Each item is independently shippable and written to be handed to the planner. Order within a group is value against risk.

### Immediate corrections

**Status (2026-12-19):** items 1–8 are applied in the working tree (uncommitted), with unit tests and a browser check. Applying item 5 exposed that the training view did not follow the keyboard car when there are no AI cars; that is fixed too (`updateBestCarAndPool` falls back to the first car).

| #   | Item                                                                     | Size | Finding |
| --- | ------------------------------------------------------------------------ | ---- | ------- |
| 1   | World editor: resize handler only resizes the canvas                     | S    | D2      |
| 2   | Add `<meta charset="utf-8">` to the five `html/*.html` pages             | S    | F5      |
| 3   | `Graph.load`: resolve endpoints through a `"x,y"` map                    | S    | J1      |
| 4   | `Graph.hash`: fold `highwayType`, mix `layer` separately; per-field test | S    | E1      |
| 5   | `#readNumericInput`: `Number.isNaN` instead of `\|\|`                    | S    | F2      |
| 6   | Guard `BrainAutoSave.saveNow` and `savePoolToStorage`; report failure    | S    | I2      |
| 7   | Publish script: clean compile into the staging folder                    | S    | B2      |
| 8   | Fix `font-family: Ariel`; archive the two finished task files            | S    | G3, L4  |

### Enforcement to add (do these before the structural work — they make it safe)

**Status (2026-12-19):** items 9–17 are applied on branch `architecture-enforcement`; `npm run check` passes. Notes: item 13 landed as a local ESLint rule over `scripts/layers.mjs` with one tolerated upward import (`ui/organisms/previewSimulator.ts` → `landing/`); item 14's HTML rule restricts HTML-string sinks to `ts/ui/**` (the escaping `html` tag of F1 is still to do); item 15 freezes 102 multi-file selectors and 46 raw font declarations in a baseline; item 16 marks `Graph.getShortestPath` as a known quadratic (`it.fails`); item 17 re-measured coverage over all of `ts/` at 57 / 47 / 56 / 58 %.

| #   | Item                                                                                                     | Size | Finding    |
| --- | -------------------------------------------------------------------------------------------------------- | ---- | ---------- |
| 9   | Blocking `tests/e2e/` job: boot smoke for six pages plus the existing functional specs                   | M    | K1, B1     |
| 10  | `npm run check` = Prettier check, `eslint --max-warnings 0`, both `tsc` configs, tests, repo script, e2e | S    | L1, K3     |
| 11  | `consistent-type-imports` (auto-fix), then `verbatimModuleSyntax`                                        | M    | H1         |
| 12  | `tsconfig` hardening; `tsconfig.test.json`; fix 137 test type errors                                     | M    | H2, K2     |
| 13  | Layer table in `eslint.config.mjs` generating the import guards                                          | M    | A1         |
| 14  | Built-in lint rules: raw key/touch listeners, `private`, `localStorage` global, untagged `innerHTML`     | S    | L1, F1, I2 |
| 15  | `scripts/check-repo.mjs`: cycles, CSS tokens and duplicate selectors, doc paths, one entry per page      | M    | A2, G1, L4 |
| 16  | `complexity.test.ts` with operation-count ratios                                                         | S    | J4         |
| 17  | Coverage `include`; delete dead vitest options                                                           | S    | K3         |

### Structural changes

| #   | Item                                                                                          | Size | Finding    |
| --- | --------------------------------------------------------------------------------------------- | ---- | ---------- |
| 18  | `parseWorldInfo` / `parseCarInfo`, DTO types, migrations array, guarded `World.load` at hosts | M    | I1, I4     |
| 19  | Escaping `html` tag at the five dynamic sinks                                                 | S    | F1         |
| 20  | `ts/store/localStore.ts` with the key registry; all access through it                         | M    | I2         |
| 21  | Delete pure bare imports; `requireElement` page host; `bootPage` helper                       | M    | B1, B3     |
| 22  | `World.update()` for traffic lights, out of `draw` (deliberate behaviour change)              | M    | D1         |
| 23  | `FrameLoop` composed by shell, editor and preview; loop state out of the toolbar              | M    | D3, C2     |
| 24  | `TrainingSession` out of `<training-panel>`                                                   | L    | C1         |
| 25  | Move genetics and shared utilities to `ts/simulation/`; inject the preview engine             | M    | A1         |
| 26  | Graph `revision` as the cache key; remove hash threading                                      | M    | E1         |
| 27  | Graph adjacency and heap-based shortest path                                                  | M    | J1         |
| 28  | Store manifest metadata; lazy world bodies                                                    | M    | B4         |
| 29  | Explicit `toJSON` for markings and graph; one metadata key list                               | M    | I3         |
| 30  | Restructure `AGENTS.md`; move narrative to `docs/`                                            | M    | L2         |
| 31  | One car-config form module; one custom-element convention; import-based tier rule             | M    | F2, F3, F4 |
| 32  | `createWorldView` with `dispose`; `Viewport.dispose`                                          | M    | D6, D7     |
| 33  | Static-geometry spatial index; one visible-bounds rectangle per frame                         | L    | J2, J3     |
| 34  | Remove Storybook and unused dev dependencies; static gallery page                             | M    | L3         |

**Status (2026-12-19):** items 18, 19, 20, 22 and 27 are applied on branch `architecture-structural` (uncommitted). Notes: item 18 keeps `World.load`'s parameter type and adds validators in front of it (`parseWorldInfo`, `parseCarInfo`, `loadWorldOrEmpty`); the v3 marking flip is now the first entry of `WORLD_MIGRATIONS` and a newer file is refused. Item 19 also added a lint guard against hand-built markup inside `ts/ui/**`. Item 20 landed as `ts/storage/localStore.ts` in the base layer (not `ts/store/`), because `world/` and `car/` also persist a preference and may not import the services layer. Item 22 split `TrafficManager.update` into `syncControlCenters` (draw) and `step` (update). Item 27's old implementation returned longer or empty routes when a clicked point landed exactly on a vertex; the new one does not. Items 21, 23–26 and 28–34 are still open.

**Status (2026-12-19, second batch):** items 21, 23, 26 and 29 are applied on branch `architecture-structural-2` (uncommitted). Notes: item 21 keeps two page-wide atom imports (`appIcon`, `tooltip`) in each entry and one for the landing page's `<store-panel>`; a lint guard forbids side-effect imports and ambient id globals everywhere else. Item 23 leaves the webcam loop in `cameraControls.ts` and the scroll-driven frames in `landingPreview.ts` as documented lint exceptions; the race page no longer ships a hidden `<animation-loop-toolbar>`, but still ships the hidden `<layout-toolbar>` (layout state still lives in that element). Item 26 keeps `Graph.hash()` as the editor's change detector (`World.syncGraphRevision()`); no other host hashes the graph. Item 29 also made `Graph.hash()` list-driven and fixed `surface` not being hashed; `Polygon`/`Envelope` have no `toJSON` because nothing saves them. Still open: 24, 25, 28, 30–34.

**Status (2026-12-20, third batch):** items 25, 31 and 32 are applied on branch `architecture-structural-3` (uncommitted).

- **Item 25 (A1).** `ts/simulation/` (layer 4) now holds `types.ts`, `spatialGridUtils.ts`, `trafficControlUtils.ts` and `genetics/{poolManager,storageManager}.ts`; `ts/simulator/` is page code only, so the two path-specific layer-4 rows are gone from `CLASSIFY`. `<preview-simulator>` exports a `PreviewEngine` port and `ts/landing/entry.ts` injects the `PreviewSimulatorEngine` factory; `ALLOWED_UPWARD` is empty and `check:repo` fails if an entry is added. Deviation: the remaining A1 moves (`racePanel.ts` to `ts/ui/`, splitting `world/` hosts) were not part of this item and are untouched.
- **Item 32 (D6, D7).** `createWorldView()` (`ts/viewport/worldView.ts`) builds viewport, mini-map and camera and returns `dispose()`; `Viewport.dispose()` and `MiniMap.dispose()` exist and are called. All four simulators go through `SimulatorShell.openWorldView()`, which disposes the previous view; the world editor disables its editors and disposes its view before loading the next world. The four copies of `getStartInfo` are one `getWorldStartInfo(world)` (`ts/world/startInfo.ts`). Open: the `document` key listeners of each KEYS car's `Controls` are still never removed; training strategies still receive the whole simulator (no narrow context interface); panel setters still write the DOM without caching the last value; the landing preview engine builds its single `Viewport` itself.
- **Item 31 (F2, F3, F4).** F2: `ts/ui/molecules/carConfigForm.ts` is the only car-config reader/writer (panel, human-training panel and both start dialogs); the three private copies are deleted; the generated markup was compared against the four old templates and is DOM-identical. F3: all 16 elements render once behind a `#rendered` flag, no constructor writes an id or attribute (new lint guard), `<store-panel>` and `<world-setup>` remove their `window` / `document` listeners on disconnect, and the outward setters are renamed to `setXListener` (`setToggleListener`, `setNewTrainingListener`, `setMetadataChangeListener`, `setSignageLanguageChangeListener`, and seven on `<human-training-panel>` that were `set onX` properties). F4: tiers are decided by imports in `scripts/layers.mjs` (atom → atoms; molecule → atoms, molecules, values from layers 0–2; organism → anything legal); `worldSetup.ts`, `worldSetupTemplate.ts`, `assetSelectors.ts`, `poolTable.ts` moved to organisms and `previewSimulator.ts` (with its stylesheet) to molecules. Deviations: (1) a molecule may still name a type from any lower layer, and `collapsibleToolbar.ts` keeps reading the collapsed flag from `localStore` — the one listed exception; (2) the 53 `#id` selectors in `styles/atoms/` and `styles/molecules/` were not rewritten — they are frozen by a new `css-id-selector` ratchet in `check:repo`, so the F4 grep does not yet come back empty; (3) the five toolbar molecules are still styled in `styles/organisms/_toolbar-panel.css`; (4) callbacks passed in options objects (`configureSelectors`, `TrainingPanelElement.configure`, the modals' `open`) are unchanged — `configure` goes with item 24.
- **Behaviour changes.** A typed 0 in a car field with a positive minimum, and in the init dialog's Mutation / Pool / Idle Range, now reads as the default (0 AI cars is still 0); hidden layers parse as decimal; a panel given a car with neither `hiddenLayers` nor a brain shows the default layers instead of keeping the previous text; re-attaching an element no longer re-renders it; calling `configureSelectors` twice no longer double-binds the picker buttons.
- **Open in this group:** 24, 28, 30, 33, 34.

**Status (2026-12-20, fourth batch):** items 24 and 28 are applied on branch `architecture-structural-4` (uncommitted).

- **Item 24 (C1).** `TrainingSession` (`ts/simulation/genetics/trainingSession.ts`) owns the cars, best car, pools, generation counter, max distance, `nextGeneration` / `newTraining` / `initializeCars`, `save` and the stored pool; its state is read-only getters and its settings arrive as plain objects. `<training-panel>` is a view (`renderStats`, `renderPool`, `setIdleEnabled`, the inputs, seven `setXListener`s) that wires itself on connect; `configure()` is gone, and so is the last options-object callback on that element. `PoolTable` takes rows and the stored pool instead of `Car`s and a storage read. `TrainingSimulator.startSession()` creates the session and connects the two; both mode strategies read `parent.session`. Verification: `tests/unit/simulation/genetics/trainingSession.test.ts` runs with no jsdom, and a new `valueOnly` restriction in `scripts/layers.mjs` makes ESLint reject a value import of `simulation/genetics/` from `ui/organisms/` (atoms and molecules were already kept out). Deviations: (1) the session lives in `ts/simulation/genetics/`, not under `ts/simulator/training/`, so the panel may name its types; (2) the test stubs `document.addEventListener` because the KEYS car's `Controls` registers key listeners there (the D6 leftover) — nothing else of a DOM is present; (3) settings are pushed on `input` / `change` AND copied from the panel right before every new population, so a value typed but not yet committed is still used, as before; (4) the alert on a refused save and the `.car` downloads moved to `TrainingSimulator` (page code); (5) strategies still receive the whole simulator (D7's narrow context interface is not done); (6) `trainingInitModal.ts` still reads `bestPool` and the store itself to offer the brain sources.
- **Item 28 (B4).** `store/manifest.json` carries `{ file, bytes, roads, hasStart, hasTarget }` per world, written by `npm run store:manifest` (`scripts/store-manifest.mjs`); `check:repo` fails while the manifest and the files disagree. `StoreManager.init()` fetches the manifest and the cars only; `getAllWorlds()` returns rows without a body; `loadWorldData(id)` fetches, validates and keeps one body. The five app entries call `initWithActiveWorld()`, so `getActiveWorld()` stays synchronous for them; the world picker awaits the body before `onWorldSelected`. Verification: `tests/e2e/store-lazy.spec.ts` watches the requests — the landing page lists six worlds with no `.world` request, a simulator page requests only `circle.world`, picking another world requests it once. Deviations: (1) the landing page does download ONE world, `Ashkelon_part.world` (497 KB), once the live preview scrolls into view — the preview draws it; the finding's "no `.world` file" holds only until then; (2) cars are still fetched eagerly (eight files, 31 KB); (3) a manifest entry that is only a file name is still accepted and fetched at init; (4) `bytes` is in the manifest and on the row but no UI shows it yet.
- **Behaviour changes.** A bundled world that fails to download is still listed (it used to vanish from the list); picking it restores the previous selection and shows a message. `onWorldSelected` now runs after the body arrives, not inside the click. The status dots of the training panel now update right after the init dialog discards or replaces the stored pool (they used to wait for the next Save / Clear). While a car-config field is being typed and not yet committed, the car-config status dot keeps comparing the last committed value.
- **Not done, on purpose.** `bestPool` and `humanTrainedCar` are still read without `parseCarInfo`: a brain saved before its first step serialises `inputs` / `outputs` as `null` (`new Array(n)` in `Level`), which the validator refuses, so validating would drop a pool that loads today.
- **Checks.** `PW_CHANNEL=chrome npm run check` passes: 132 files / 2191 unit tests, 30 browser tests. Coverage 68.5 / 58.3 / 68.1 / 69.1 (floors raised to 67 / 57 / 67 / 68). Under coverage on a busy machine the existing `Ashkelon_city.world` round-trip test in `worldSerialization.test.ts` can exceed its 30 s limit; it does so on master too and was left unchanged.
- **Open in this group:** 30, 33, 34.

**Status (2026-12-20, fifth batch):** items 33 and 30 are applied on branch `architecture-structural-5` (uncommitted).

- **Item 33 (J2).** One grid core, `CellIndex` (`ts/math/cellIndex.ts`), now sits under `SpatialHashGrid`, `TrafficControlGrid` and `OwnerGrid` (same public APIs, same result order) and under the new `StaticIndex<T>` (`ts/math/staticIndex.ts`): exact box-overlap queries over a fixed list, answered in list order, with a full-scan fallback when the rectangle covers more cells than there are items. `World` keeps one index per kind (`roadBorders`, `envelopes`, `segments`, `buildings`, `trees`, plus the tier-sorted envelopes of the draw-order cache), built on first use and rebuilt when the source array's identity, length, first or last item changes (graph segments also follow `graphRevision`). `World.draw` reads borders, lane-marking segments, asphalt envelopes, item placeholders and near items through `queryVisible` / `queryNear`; `Camera` reads buildings, trees, borders, envelopes and segments through `IWorld.queryNear` (optional — the simple road is scanned as before). Every exact per-item test is kept, so the output is the same: a canvas-call recording of `World.draw` and `Camera.render` over the six bundled worlds (593 scenes) is identical before and after in 485 scenes; the other 108 are the item-placeholder layer, which is now culled on purpose. On the bundled city world, in Node with canvas calls stubbed, one `World.draw` went from 9.2 ms to 1.2 ms and one `Camera.render` from 41.7 ms to 2.5 ms. Verification: `tests/unit/math/cellIndex.test.ts`, `tests/unit/math/staticIndex.test.ts` (seeded comparison with brute force), `tests/unit/world/worldStaticIndex.test.ts` (queries equal the per-item tests; the index follows regenerated roads, replaced item lists and `markGraphChanged()`; a second frame of the same window over a world ~5.8× the size reads about as many borders and segments — at most 1.5×), and a per-frame group in `tests/unit/benchmark/complexity.test.ts` (`Camera.render` makes the same number of per-item calls on a grid four times the size; without the index it makes ~4× as many).
- **Item 33 (J3).** Each host calls `viewport.getVisibleBounds()` once per frame and passes that rectangle on: `world.draw` (`screenBounds`), `carCullBounds(visible)` for the training car plan, `shell.drawHeatmap(visible)` (it used to recompute the rectangle), `pointInView` for traffic and landing-preview cars, and `display(visible)` for the world-editor tools. `buildSimulatorCarDrawPlan` drops an off-screen regular car before `toDrawData()`. Verification: the zoom-10 case of the finding in `tests/unit/simulator/training/simulatorCarDrawPlan.test.ts`, plus `tests/unit/world/editors/graphEditor.test.ts` and the new `tests/unit/mini-map/miniMap.test.ts`.
- **Item 30 (L2).** `AGENTS.md` went from 372 lines / 105 KB to 148 lines / 18 KB in the shape of section 8: commands and the gate, five fixed constraints, the layer table, rules in eight groups (each one line ending in `[tsc]`, `[lint]`, `[check]`, `[test: file]` or `[review]`), gotchas, the page and `localStorage`-key tables, a doc map. Every long bullet was moved, not rewritten, to a "Reference notes" section of the matching doc (`docs/Performance.md` — new — for the perf notes, `docs/OSMImport.md`, `docs/Simulators.md`, `docs/NeuralNetwork.md`, `docs/Physics.md`, `docs/Keyboard.md`, `docs/Controls.md`, `docs/WorldEditor.md`, `docs/Camera.md`, `docs/Viewport.md`, `docs/Store.md`, `docs/SaveLoad.md`, `docs/Architecture.md`, `docs/DesignSystem.md`); the test layout went to a new `docs/Testing.md` and the harness and Graphify notes to a new `docs/AgentWorkflow.md`. Deleted: test and coverage counts, per-phase test lists, graph node counts, the CI section, the machine-specific tool path. Corrected while moving: the traffic-state encoding now matches `encodeTrafficState` (red = 1, yellow = 0.5, otherwise 0). New enforcement: `check:repo` fails when `AGENTS.md` exceeds 150 lines, when a page is missing from its page table, or when its key table and `LS_KEYS` differ. The agent prompts under `.opencode/` that cited the old section names now cite the new ones and say that a new rule is one tagged line.
- **Behaviour changes.** Training (world mode): regular cars are culled by the visible rectangle plus 300 px instead of "view centre ± two canvases", so at a zoom above ~4 cars near the screen edge are now drawn, and zoomed in, far cars are skipped earlier. Traffic page and landing preview: off-screen cars are not drawn (the selected traffic car always is). `World.draw` skips `cars` outside `screenBounds` + 300 px, never `bestCar`. The item-placeholder layer draws only the outlines in view. The mini-map strokes only roads inside its window. The world editor's graph overlay draws only segments and points in view (+30 px). `drawHeatmap` takes the frame's rectangle instead of a view point.
- **Deviations.** No `getVisibleBounds` was added to the `EditorViewport` port: the page host passes the rectangle to `display(visible)` instead, so the tools still depend on nothing new. Markings and signage placements are still culled by a linear pass (few items; markings move in the editors). The collision grids (`SpatialHashGrid` per simulator) stay where they were. The simple road's car cull, and the y-only cull of pool and KEYS cars, are unchanged. The `[review]` tag in `AGENTS.md` marks 10 rules that nothing enforces yet.
- **Open in this group:** 34 (waits for the Storybook decision).

**Status (2026-12-20, sixth batch):** item 34 is applied on branch `architecture-structural-6` (uncommitted). The owner confirmed Storybook is not used.

- **Removed.** `.storybook/`, `stories/` (9 files), the `storybook` and `build:storybook` scripts, and seven dev dependencies: the four Storybook packages, `lit`, `playwright` (the runner and its CLI come from `@playwright/test`) and `eslint-config-prettier`. The lockfile went from 509 to 362 packages. The Storybook entries left `eslint.config.mjs`, `.gitignore` and `DOC_ROOTS` in `scripts/check-repo.mjs`.
- **Deviation: `vite` stays declared.** `tests/unit/world/worldSchema.test.ts` and `worldSerialization.test.ts` (and now the gallery test) read files with `import.meta.glob` and reference `vite/client` types, so `vite` is used directly. Its range moved from `^5.4.21` to `^8.2.0`, the copy vitest already installed and runs on, so the tree holds one Vite instead of two; no package version in the lockfile is new.
- **Replacement.** `html/gallery.html` + `ts/gallery/` (page layer, added to `CLASSIFY`): a static page on the compiled `/js/` modules that shows one exhibit at a time (`?show=<id>`): design tokens read at runtime from the loaded `:root` rules, the icon gallery, playground and animation reference (`iconMeta.ts` moved from `stories/`), the CSS atoms, and all 16 custom elements built with `new Class()` and fed sample data.
- **Checked by the gate.** `tests/e2e/gallery.spec.ts` opens every exhibit on a fresh page and then swaps through all of them in one document, forward and back (connect, disconnect, reconnect), failing on any error, failed request, undefined element or empty stage; the gallery is also a row in `boot-smoke.spec.ts`. `tests/unit/gallery/gallery.test.ts` fails when an element registered under `ts/ui/` has no exhibit. `check:repo` applies the page contract and the CSS token rules to the new page, and `AGENTS.md` lists it.
- **Not ported.** The Storybook controls panel (only the icon playground keeps live controls), the "Templates" stories (landing feature cards, which had been copied by hand) and the "Project Views" iframes; the gallery header links to the six real pages instead.
- **Open in this group:** nothing. Items 35–40 are long-term options.

### Long-term options

| #   | Item                                                                    | Size | Finding |
| --- | ----------------------------------------------------------------------- | ---- | ------- |
| 35  | Real-time pacing for Race and Human Backpropagation                     | M    | D4      |
| 36  | Injectable random source; seeded tree positions; optional `?seed=`      | M    | D5      |
| 37  | CSS `@layer`; de-duplicate selectors; three `<link>` tags per page      | M    | G1, G2  |
| 38  | Versioned `js/<build-id>/` deploys; `removeComments`; self-hosted fonts | S–M  | B5      |
| 39  | `ControlSource` interface; shared `CarRenderer`; typed `Brain` alias    | M    | E3, E4  |
| 40  | Time-slice world loading on simulator pages (reuse `generateAsync`)     | M    | J1      |

**Status (2026-12-20, seventh batch):** items 35, 36 and 40 are applied on branch `architecture-longterm-1` (uncommitted). Items 37, 38 and 39 are open.

- **36 — random source.** `RandomSource` (`() => number`, `ts/math/utils.ts`) is an optional last parameter, defaulting to `Math.random`, on the `NeuralNetwork` constructor, `mutate`, `crossover`, `mutateFromPool`, `createBrain`, `CarLearningManager`, `Car` (`CarOptions.rng`), `createCarsForTraining`, `applyPoolToCars`, `TrainingSession` and `generateTrafficRow`. `html/simulator.html?seed=<n>` builds one `mulberry32` stream for the session and the simple-mode traffic rows. Tree positions use the stream already seeded by `world.treeSeed`. **Deviation:** the finding offered bumping the seed on "Regenerate items"; it is not bumped, so an unchanged world regenerates the same trees. Still `Math.random`: the landing preview, live-traffic spawning, the engine sound, `getRandomColor` and store ids.
- **35 — real-time pacing.** `FrameLoop.setStepRate(stepsPerSecond | null)`: a paced loop runs the steps the elapsed time owes (a frame within 10 % of one step counts as one), skips a frame that owes none without drawing, and runs at most `MAX_CATCH_UP_STEPS` (3) after a hitch. The shell's `useRealTimePacing()` sets `SIMULATION_FPS`; only `RaceSimulator` and `HumanBackpropSimulator` call it. The finding's verification (144 Hz timestamps for one second give 60 updates) is a test, repeated at 30–240 Hz.
- **40 — time-sliced world load.** `World.load` is `drainGenerator(World.loadGen(info))`; `prebuildWorld(raw)` pumps `loadGen` with `runChunkedGenerator` and hands the finished world to the next `loadWorld(raw)` for the same object. Each simulator entry awaits `host.prebuildActiveWorld()`; a world picked later goes through the shell's `switchWorld(...)`. `<generation-progress>` is on the four simulator pages and shows only when a build outlasts 150 ms. **Deviation:** it reuses the road generator and `runChunkedGenerator`, not `generateAsync` — a load must not regenerate saved buildings and trees. The simulators' constructors stay synchronous.
- **Found while measuring item 40.** On `Ashkelon_city.world` the load was 2.1 s but the first draw was a further 5 s frame: `orderSegmentWalk` rescanned the unvisited set for every chain start (quadratic on a meshed one-way network, and invisible to the complexity test, which counted `Point.equals`). Two forward-only cursors give the same walk in O(n); the first draw is now about 0.9 s and a growth test on map lookups guards it.
- **Checks.** `PW_CHANNEL=chrome npm run check` passes (140 unit files / 2373 tests, 38 browser tests). Coverage is 72.2 / 62.5 / 72.3 / 72.7 and the floors are 71 / 61 / 71 / 71. `npm run test:coverage` itself exited 1 on the day: the existing `Ashkelon_city.world` round-trip test took 38–58 s under coverage against its 30 s limit on a busy machine, and does the same on master (48 s); it passes in the gate (15 s) and was left unchanged.
- **Open from these findings.** The first draw of a city-sized world still blocks for about 0.9 s (static indexes and signage caches are built in a draw), and the end of the load (marking re-anchoring) is one step of up to 0.85 s. Switching to the city world on a page that is already simulating takes about 5 s behind the progress bar: the road union runs about four times slower there than at start-up, sliced or not; the cause was not investigated. World loads use 40 ms slices (`WORLD_LOAD_SLICE_MS`) because 12 ms slices made that switch 7.7 s. The world editor still loads its world synchronously. A seeded run is repeatable only while its inputs are (a keyboard car or a different world changes the stream).

**Status (2026-12-20, eighth batch):** item 39 is applied on branch `architecture-longterm-2` (uncommitted). Items 37 and 38 are open.

- **`ControlSource`.** `ts/car/controls/controlSource.ts`: `forward`, `reverse`, `left`, `right` and `analogSteering(): number | null`. `Controls`, `PhoneControls` and `CameraControls` implement it; `Car.controls` is typed with it and `Car.#applySteering` asks the source instead of testing `instanceof CameraControls` / `PhoneControls`. `car.ts` no longer imports the phone or webcam controls, so only the race page (`ts/race/entry.ts`, `raceSimulator.ts`) loads them and the marker detector. The `CarControls` union is gone. **Deviation:** two `instanceof Controls` checks stay in `car.ts` (the brain writes to, and autopilot freezes, the car's own built-in controls only), and the race simulator still tests which source it was given to rotate the canvas and draw the webcam overlay.
- **Shared renderer.** `drawCar(ctx, data, options)` in `ts/car/rendering/carRenderer.ts` draws with one lazily created `CarRenderer`. `Car.draw` and `Car.renderer` are deleted; the nine callers (world, traffic, human training, simple mode, landing preview) and `simulatorCars.ts` use `drawCar(ctx, car.toDrawData(), …)`. Building a `Car` no longer needs `Image`.
- **Typed `Brain`.** `export type Brain = NeuralNetwork` in the adapter (already the one sanctioned import of the network under `ts/car/`; no check changed). `CarInfo.brain` is `Brain` too. Removed: every `as NeuralNetwork` cast in the adapter, `poolManager.ts`, `simulatorShell.ts`, `humanBackpropSimulator.ts`, `topology.ts`, and the structural cast in `storePanel.ts`. **Deviation:** `poolManager.brainsCompatible(a, b)` stays — it compares two brains' layers, where the adapter's check compares a brain with a sensor configuration; only its casts went.
- **Tests.** New `tests/unit/car/controls/controlSource.test.ts` (steering from analog and digital sources, the three built-in sources, and who imports the DOM-bound ones) and `tests/unit/car/carWithoutImage.test.ts` (a car is built and updated with no `Image`; `drawCar` uses one renderer). In `worldStaticIndex.test.ts` the override of `Car.draw` became a spy on `CarRenderer.prototype.draw` with the same expectations. Type-only edits: seven brain helpers return `NeuralNetwork` instead of `unknown`, and four fake brains are cast to the brain type.
- **Lint.** `RESTRICTIONS` in `scripts/layers.mjs` now refuses an import of the phone controls, the webcam controls or the marker detector from anywhere but `race/`, `simulator/racing/` and `car/controls/`.
- **Correction to the seventh batch's coverage.** Its figures (72.2 / 62.5 / 72.3 / 72.7) were inflated: `randomSource.test.ts` read sources with `import.meta.glob(…, '?raw')`, and the coverage provider drops a file that is only globbed from the report instead of counting it as 0 %. The gallery test did the same for `ts/ui/`. Measured without the globs, coverage is 70.8 / 61.3 / 70.5 / 71.3. The floors for statements and functions, raised to 71 on the inflated figure, are back at 70 (branches 61 and lines 71 hold). The three tests now read sources through `readTsSources` (`scripts/sources.mjs`) and ESLint refuses a glob of `ts/` in `tests/`.
- **Open.** The 32 test files that install the `Image` mock to build a car were left as they are. `Controls` still registers key listeners on `document` for a KEYS car and never removes them.

**Status (2026-12-20, ninth batch):** item 37 is applied on branch `architecture-longterm-3` (uncommitted). Item 38 is open.

- **Layers (G2).** `@layer tokens, base, atoms, molecules, organisms, templates, pages;`. `styles/index.css` imports every token, atom, molecule and organism file with `layer(…)` (`atoms/_base.css`, the element defaults, is the `base` layer); the five templates and `pages/_mobile.css` start with the order statement and wrap their rules in `@layer templates { }` / `@layer pages { }`. `scripts/css-layers.mjs` is the single description; `check:repo` refuses an unlayered import, a rule outside a layer block, a stylesheet outside the tier folders and a file imported twice or never (`tests/unit/scripts/cssLayers.test.ts`, 19 cases).
- **Three links (G4).** Each page links `styles/index.css`, its template and `styles/pages/_mobile.css` (the gallery has no mobile file). The five page entries (`styles/landing.css`, `simulator.css`, `race.css`, `world.css`, `gallery.css`) are deleted; `check:repo` checks the links and their order.
- **One owner per selector (G1).** Frozen duplicates went from 102 to 6, `#id` selectors in atoms and molecules from 53 to 14, raw font-size declarations from 57 to 46 (the copies that lost the cascade are gone). The copy in the highest layer was kept and the declarations only the lower copy had were folded into it. `styles/atoms/_input.css` and `styles/molecules/_world-layers-keys.css` ended up empty and are deleted.
- **Rules that changed tier,** each because its old tier would now lose or win where it did not before: the six `#trainingManagerPanel …` input and file-button rules (atoms → `organisms/_training-panel.css`); `.card-icon` (landing template → `atoms/_icon.css`, so the store panel's hover glow still beats it); the landing scroll scene `.preview-track / -scene / -card` and `html { overflow-anchor: none }` (`molecules/_preview-simulator.css` → `templates/_landing-page.css`); the world editor's `*` reset and `body`, and the gallery's `.gallery-row` / `.gallery-column`, into `@layer base` blocks of their templates. `pages/_mobile.css` gained two rules that restate what specificity used to protect on a phone (the human-training panel's width, the compact number row's padding).
- **A fix to the check itself.** The duplicate check split a selector list on every comma, so `:where(button, .card, .store-tab):hover svg` counted as a definition of `.card` and `.store-tab`. It now splits on top-level commas only (`splitSelectorList`, tested). Three baseline entries were artefacts of that.
- **Verification.** G2 asks for visual tests. `PW_CHANNEL=chrome npm run test:visual` passes 15 of 16 before and after; the sixteenth (the mobile landing page) fails the same way on master here (the page is 2982 px tall against a 3028 px baseline), so it proves nothing either way. The main evidence is therefore a one-off harness that is not in the repo. It captured the DOM of 10 page views (the six app pages and their modes) and 26 gallery views at a desktop and a phone size, plus 25 views after an interaction (toolbars collapsed, tooltip and error banner shown, traffic rows filled, every state class that CSS names switched on its own element), and replayed each with master's stylesheets and with the new ones at up to four widths and with reduced motion, comparing the computed style of every element and pseudo-element in the plain, hover, focus, active, checked, hidden, disabled and `aria-current` states. Every app page is identical. It found, and this batch fixed: the panel inputs and file buttons, the phone padding of the compact number row, the store panel's icon glow, the focus ring of number inputs, and the hover fill of a traffic row's remove button. Every class named in the CSS occurs in at least one compared view except `.gallery-hint`. Not covered: DOM that only a longer session builds (for example a filled pool table after training).
- **Deviations.** (1) Six duplicates stay frozen: `#gameCanvas`, `#cameraCanvas`, `#networkCanvas`, `#miniMapCanvas` are defined by two or three templates that are never loaded together, and `*` / `body` by `_base.css` and the world-editor template's `base` block. (2) `tests/visual/playwright.config.ts` now honours `PW_CHANNEL`, like the browser tests. (3) The pages need a browser with `@layer` (Chrome 99, Firefox 97, Safari 15.4 — early 2022); an older one shows them unstyled.
- **Open.** 14 `#id` selectors remain in molecules (`_asset-picker.css`, `_controls-group.css`) and one in `_base.css`. The specificity escalations that layers make unnecessary (for example `#trainingManagerPanel .num-input-row-sm input`) were kept as they are: removing them is a separate, visual change.

**Status (2026-12-21, tenth batch):** item 38 is applied on branch `architecture-longterm-4` (uncommitted), in the reduced scope the owner chose. No roadmap item is open.

- **`removeComments`.** Already on in `tsconfig.json` since the first enforcement batch; nothing to do.
- **Versioned `js/<build-id>/` deploys: not done, by decision.** How the host caches files was never measured (B5: "Host caching behaviour not checked"), so the benefit is unproven. `scripts/publish-site.sh` is unchanged; it already compiles fresh into the stage (B2).
- **Self-hosted fonts.** Four variable `woff2` files (Space Grotesk and JetBrains Mono, `latin` and `latin-ext`, 84 KB in all) are in `assets/fonts/`, with a README naming source, versions and licence (SIL OFL 1.1). The `@font-face` rules are at the top of `styles/tokens.css` with the subsets' `unicode-range` and `font-display: swap`. Every page drops the Google Fonts stylesheet (and the gallery its two preconnects) and preloads the UI font instead.
- **Checks.** `check:repo` replaces "the Google Fonts link is present" with: no `<link>` that loads from another origin, exactly one correct preload, `@font-face` only in `tokens.css`, every rule's file exists, every font file is used (`pageFontProblems`, `fontFaceProblems` in `scripts/css-layers.mjs`; 13 new cases in `tests/unit/scripts/cssLayers.test.ts`). New `tests/e2e/fonts.spec.ts` is the finding's "network panel" verification: on all seven pages no request leaves the origin, the UI font is fetched once as `font/woff2`, and the face loads.
- **Behaviour.** No page contacts `fonts.googleapis.com` or `fonts.gstatic.com`. Cyrillic, Greek and Vietnamese text (subsets Google served on demand) now falls back to the system font; Latin text renders from the same font data as before. Weights resolve as before (JetBrains Mono keeps two fixed faces, 400 and 700).
- **Licence (added 2026-12-22).** The font files carry their copyright notice and only the licence URL in their metadata, so each family's `OFL.txt` from its upstream repository now sits beside the files as `assets/fonts/OFL-*.txt`.
- **Open.** The site still cannot be hosted under a sub-path (absolute `/js/`, `/styles/`, `/assets/` URLs), and `modulepreload` lists were not generated (B5 marks both as optional).

**Archived (2026-12-22).** Every roadmap item is merged to `master` (#58–#66), except the versioned `js/<build-id>/` deploys of item 38, skipped by the owner's decision. The "Open" lines of the Status notes above list what was deliberately left.

---

## 10. Scope and confidence

**Examined exhaustively (by script):** the import graph of all 176 `ts/` modules and of a fresh build; per-entry closures; cycles; elision; orphan comparison of `js/` against the fresh build.

**Run in a browser:** all six pages loaded from a local static server; module and CSS request counts, console errors and undefined elements recorded. Byte counts from the browser were unreliable (cached responses), so sizes are from the file system.

**Reviewed by area reviewers and spot-checked by lead:** areas C–L. For each area I re-read the source behind the highest-severity findings; lower-severity findings rest on the reviewer's reading and are marked so.

**Reproduced by execution:** the `Graph.hash` omissions (E1); `noImplicitOverride`, `verbatimModuleSyntax` and `@types` leakage (H1, H2).

**Not verified**

- No exploit was run for F1 and no poisoned-storage boot for I1; both are code-path conclusions.
- D2 was reproduced by a reviewer with a stubbed frame queue, not with real frames. D1's arithmetic is from code.
- All performance timings (J1, J2) are Node against the built modules on one machine, not browser frame times. The city-world shortest-path run did not complete and is not a measurement.
- J3's on-screen effect, the F2 zero-cars bug and the quota failures in I2 were read from code, not triggered.
- The `localStorage` quota (about 5 M characters) is an assumption about browsers.
- CI run history, branch protection, the production host's caching, compression and charset header were not checked.
- Whether Storybook currently builds; whether it is used day to day.
- Playwright was not run. `graphify` output is absent on this machine and was not used.
- Not read in full: `ts/neural-network/visualizer.ts`, `ts/camera/extrusion.ts`, `Tree.draw`, `ts/world/generation/chunkedUnion.ts`, `keyboardManager.ts`, `phoneControls.ts`, `docs/DesignSystem.md`, `DESIGN.md`, the two oldest audit reports.

**Side effects of this review:** a temporary preview-server config was created and deleted; the server was stopped. Throwaway scripts and the fresh build live outside the repository. The working tree contains only the earlier prompt file and this report as new files.
