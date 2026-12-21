# Testing

`npm run check` is the gate CI runs: format check, lint with zero warnings,
both type-checks, the repo invariants, the unit tests and the browser tests.
The CI jobs are defined in `.github/workflows/test.yml`. Coverage floors live in
`vitest.config.ts` and only ever rise; no test or coverage count is kept in
prose.

Tests live in these directories:

| Directory        | Purpose                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `tests/unit/`    | Pure-logic and integration unit tests (vitest, no browser APIs)                                                                                                                                                                                                                                                                                                                                                                                                    |
| `tests/e2e/`     | Playwright boot smoke (`boot-smoke.spec.ts`: every page loads with no error, no failed request, every custom element defined, a canvas drawn), `gallery.spec.ts` (every exhibit of `html/gallery.html` mounts on its own and survives being swapped out and back), interaction-flow specs and `store-lazy.spec.ts` (which `.world` files each page downloads). `pageProblems.ts` is their shared error and failed-request recorder. No screenshots; blocking in CI |
| `tests/visual/`  | Playwright visual regression tests (Chromium, full-page screenshots)                                                                                                                                                                                                                                                                                                                                                                                               |
| `tests/helpers/` | Shared test utilities (`makeKnownNetwork`, `setupImageMock`, `mockCanvas2D`, `makeCar`, `makeWorld`, `makeGraph`, etc.)                                                                                                                                                                                                                                                                                                                                            |

- **Vitest config** in `vitest.config.ts` includes all `tests/**/*.test.ts` files (excluding `tests/visual/` and `tests/e2e/`); tests are excluded from the main `tsconfig.json` compilation and type-checked by `tsconfig.test.json` (`npm run typecheck`). Coverage is measured over all of `ts/` (`coverage.include`), so an untested file lowers the number. A test that checks a rule by reading source text (who imports a module, which tags are registered) gets it from `readTsSources(roots)` in `scripts/sources.mjs`, never from `import.meta.glob('…/ts/…', { query: '?raw' })`: the coverage provider counts every globbed file as loaded, and a file no test really runs then drops out of the report instead of counting as 0 % — one such test over all of `ts/` showed 79.7 % statements where the real figure was 70.8 %. ESLint refuses the glob in `tests/`; globbing data files (`store/world/*.world`) is fine.
- **ESLint treats test files as Node** — `eslint.config.mjs` has a separate rule block for `tests/**/*.ts` with `globals: { ...globals.node }`.
- Run `npm test` (vitest) for a full single run.
- Run `npm run test:fast` or `npm run test:changed` to run only tests for changed files.
- Run `npm run test:dev` for watch mode with verbose output (changed files only).
- Run `npm run test:watch` during development for TDD.
- Run `npm run test:coverage` to view coverage (report in `coverage/`).
- **No DOM/canvas in unit tests** — tests for pure-math, neural-network, physics, and brain-adapter modules must not depend on browser APIs.
- **Deterministic tests** — seed PRNGs where possible; avoid `Math.random` in test assertions.
- **Import paths use `.js` extension** — match the production code convention even though files are `.ts`.
- **Format + lint** — `npm run fix:all` before commit covers all files including tests.
- **Component gallery** — `tests/unit/gallery/gallery.test.ts` (jsdom) fails when a custom element registered under `ts/ui/` has no exhibit; `tests/e2e/gallery.spec.ts` opens each exhibit in Chrome. A new element therefore needs an exhibit (see `docs/DesignSystem.md`).
- **Dev dependencies** — `vite` is declared only because two unit tests read bundled files with `import.meta.glob` and need its `vite/client` types; it is the copy vitest runs on, not a second build.
- **Visual regression** tests live in `tests/visual/` using Playwright.
- Run `npm run test:visual` to execute visual tests.
- Run `npm run test:visual:update` to update baseline screenshots.
- Baselines are stored in `tests/visual/baselines/` and must be committed.
- Visual tests start a local server on `:9090` automatically (Playwright webServer config).
- **Chromium only** — no cross-browser visual testing yet.
- **Config:** `tests/visual/playwright.config.ts` — single-worker, retries 2 in CI, snapshot path template. Like the browser tests it honours `PW_CHANNEL`: `PW_CHANNEL=chrome npm run test:visual` runs against the installed Chrome, with no `playwright install` download.
- **Baselines are machine-sensitive.** They were recorded with the downloaded Chromium; on another machine a full-page shot can differ in height before any change (the mobile landing page did, by 46 px, on Windows with installed Chrome). Run the suite on the untouched branch first, so that only a NEW failure counts.
- **Test hook:** Append `?paused=1` to the URL to freeze the animation loop for deterministic screenshots. All spec files use this and mask all `<canvas>` elements via `page.locator('canvas')` so the pixel comparison covers only the stable HTML/CSS UI chrome. `maxDiffPixelRatio: 0.03` accommodates the ~2% cross-platform font anti-aliasing variance between macOS (CoreText) and Linux (FreeType).
- **Test files known to skip due to DOM dependencies:**
  - `CarLoader` class (constructor creates DOM elements) — only pure functions tested
  - `Controls` KEYS type (`document.addEventListener`) — tested that it throws in Node
  - All `draw()` methods across all classes (Canvas-dependent — visual/Playwright tests deferred)
- The retained `saves/tel-aviv-osm-data.json` file is raw Overpass OSM data, not a
  serialized world; bundled world files live under `store/world/`.
