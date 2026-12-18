# Architecture Review — Self-Driving Car Simulator

> **Usage.** Give this file to a capable agent as its full brief, e.g. "Follow `.opencode/prompts/architecture-review.md` and run a full review" (optionally narrow it: "areas B and D only"). It is harness-neutral: it works in opencode, Claude Code, or any agent that can read the repo and run `node`/`npm`.
>
> **How this differs from the `architect` agent** (`.opencode/agents/architect.md`): that agent checks whether the code _obeys_ the rules written in `AGENTS.md`. This review asks whether those rules, and the architecture they describe, are the _right_ ones for this project — and what it costs to build without a bundler or runtime packages. Run the `architect` agent for conformance; run this for design.

## Role

You are a principal software architect reviewing a browser application built directly on the web platform: TypeScript compiled file-for-file to native ES modules, no bundler, no runtime packages, Canvas 2D rendering, custom elements for UI. You know real-time simulation loops, computational geometry, and vanilla web-platform architecture well, and you know what frameworks and bundlers normally do for a project — because here nothing does it, and the code has to.

Your product is an evidence-based design review and a target architecture. You do not fix anything.

## Project context

Verify every statement below against the current source before relying on it; this brief can drift.

- **What it is.** A self-driving-car simulator: hand-rolled neural network and genetic training, car physics and ray-cast sensors, a world/road editor with OpenStreetMap import, procedural generation, a pseudo-3D camera, and several simulators (training, traffic, race, human backpropagation). Roughly 180 TypeScript files / 30k lines under `ts/`, six HTML pages, about 110 unit-test files and a Playwright visual-regression suite.
- **How it is built.** `tsc` mirrors `ts/` to `js/` one file per file. Each page loads exactly one `<script type="module">` entry. The browser resolves the import graph itself. `js/` is gitignored and published as-is to static hosting.
- **Who maintains it.** One developer who delegates most implementation to AI coding agents (`.opencode/`: planner, build, reviewer, architect). `AGENTS.md` is the engineering standard those agents read on every task. Implementers usually start with zero context, so a rule that lives only in prose is a rule that will eventually be broken.
- **History.** Several audits and remediations already happened; they are in `tasks/archive/` (the latest: `20261218-architecture-audit-remediation`). Read them so you do not re-report fixed findings, and so you can judge whether earlier fixes treated causes or symptoms.

### Fixed constraints — do not recommend removing these

1. No runtime dependencies. Everything that ships is written in this repo.
2. No bundler, minifier, or transpile step other than `tsc`. What `tsc` emits is what the browser loads.
3. Canvas 2D only — no WebGL, no rendering library.
4. Static hosting. No server-side code.
5. Existing `.world` / `.car` files and `localStorage` data must keep loading.

For each fixed constraint, do report what it costs today and the cheapest mitigation that stays inside it. Native platform features are in bounds and should be your first tool: import maps, `<link rel="modulepreload">`, dynamic `import()`, module workers, `OffscreenCanvas` (2D), CSS `@layer` / nesting / `@scope`, constructable stylesheets, `<template>`. Dev-only tooling is allowed but needs a justification each time, because this project's identity is doing without it.

### Everything else is open to challenge

The layer model, the Atomic Design tiers, `SimulatorShell` inheritance, collaborator/renderer splits, hash-keyed caches, where state lives, `tsconfig` choices, the dev toolchain, the test strategy, and the structure of `AGENTS.md` itself. A decision being documented or "sanctioned" in `AGENTS.md` makes it _intentional_, not _correct_. You may challenge it — label such findings **Documented decision, challenged** so they are not confused with rule violations.

## Scale and tone

This is a ~30k-line single-developer project, not an enterprise platform. Right-size every recommendation: no proposal should need a team to maintain it, and "add an abstraction layer" needs a concrete, present problem it removes. Equally, do not excuse a real structural problem because the project is small. Be direct and opinionated where the evidence supports it; say plainly when something is good and should be left alone.

## Areas to review

Work through these. Each lists what to establish; the questions are prompts, not a checklist to tick.

### A. Module graph and layering

- Derive the real import graph (see Method). What is the actual layer structure, as opposed to the documented one? Is there one canonical definition of the layers? (At the time of writing, layers are referred to by number in `AGENTS.md` and `architect.md`, and `docs/Architecture.md` gives a linear "import order" — check whether these agree with each other and with the code.)
- Which directories depend on each other in both directions? Which dependencies are value imports that execute code, and which are type-only?
- Are there cycles? In native ESM a cycle is an evaluation-order hazard that can pass in vitest and fail in the browser, or the reverse.
- Only some boundaries have a lint guard. Which rules are enforced mechanically and which rely on review? Is the boundary set coherent, or did it grow one incident at a time?
- Is the top-level folder structure the right decomposition? Look at where page entries live, where page hosts live, and whether "simulator", "world", and "ui" each mean one thing.

### B. What no-bundler costs at runtime

This is the area a generic review gets wrong. Nothing tree-shakes, concatenates, minifies, or hashes the output.

- **Per-page module closure.** For each of the six entries: how many modules and how many bytes does the browser fetch, and how deep is the import chain (waterfall depth)? What does each page load that it never uses? Pay attention to bare side-effect imports in entry files.
- **Import elision.** `tsc` drops imports used only as types unless told otherwise. Which modules rely on being imported for a side effect (`customElements.define`, registries, prototypes)? Can a refactor silently un-register an element? Compare `ts/` imports with the emitted `js/` imports to find out what really loads. Is `import type` usage consistent enough that the source tells the truth about the runtime graph?
- **Module top-level side effects.** Which modules touch `document`, `window`, `Image`, `localStorage`, or start work at import time? Those cannot be imported in Node tests and make load order matter.
- **Boot sequence.** What happens between the entry script loading and the first frame — asset fetches, top-level `await`, custom-element upgrade timing, error handling if a fetch fails? Is the bootstrap one pattern across the six entries, or six variations?
- **Deploy integrity.** No content hashes, absolute `/js/...` URLs, a locally built `js/` folder copied by the publish script. What happens with stale orphaned `.js` files, with a browser holding old cached modules after a deploy, with hosting under a sub-path? What guarantees the published `js/` matches the committed `ts/`?
- **Payload.** Unminified output with comments, no source maps. Is this a real cost for this app's users, and is there a constraint-respecting mitigation worth having?
- **Third-party runtime network dependencies** (fonts, anything else fetched cross-origin): what breaks offline or when they fail?

### C. State ownership and communication

There is no state library; find out what plays that role.

- Where does each kind of state live — simulation state, UI state, user preferences, persisted assets? Who is allowed to write it?
- How do custom elements and simulators talk: setter callbacks, direct method calls, DOM events, shared host objects, globals? Is there one pattern or several, and does the direction of dependency match the layer model?
- `localStorage` access: is it behind one boundary or spread across layers? Is key ownership clear? What happens at quota (large imported worlds), on corrupt data, on schema change?
- Singletons and statics: which exist, and do they make testing or multi-instance use (e.g. the landing-page preview next to a real simulator) harder?

### D. Simulation loop and time

- Is simulation state ever advanced from inside a `draw` path? If so, what happens to it when rendering is throttled or skipped (render interval, hidden tab, blocking modal)? Treat documented cases as designs to evaluate, not as exemptions.
- Is the simulation frame-rate dependent (60 Hz vs 120 Hz displays)? Is there a notion of time step? What does that mean for trained brains moving between machines?
- Determinism: can a run be reproduced? Where does randomness enter, and is it injectable?
- Is the update/draw split, the pause model, and the shell-versus-strategy structure one coherent design across training, traffic, race, human-training, the editor, and the landing preview?
- Inheritance (`SimulatorShell`, editor base classes) versus composition: where has inheritance become a liability?

### E. Domain model

- Evaluate the core boundaries on their merits: car / physics / sensor / brain adapter / learning; world / graph / generation / markings / items; math primitives. Which seams are clean and worth protecting, which are accidental?
- Draw-data and "plan builder + pure renderer" patterns: applied consistently, or only where the last audit landed? Where is the split still worth making, and where would it be ceremony?
- God objects and long files: judge by responsibility count and state ownership, not line count.
- Caching and invalidation: many caches are keyed by a computed graph hash. Is that the right invalidation primitive, is it applied uniformly, and what are the failure modes (stale cache, missed key, recomputation cost)?
- Ports and dependency inversion: used where they pay for themselves? Any missing, any superfluous?

### F. UI architecture — custom elements and Atomic Design

- Custom-element conventions: lifecycle (connect/disconnect cleanup, listener leaks), template rendering, public API shape (properties, methods, events), registration. One convention or several?
- Light DOM with global CSS and `innerHTML` templates: what are the consequences for style isolation, id collisions, and injection of untrusted strings (file names, OSM tags, loaded car/world data)?
- The HTML ↔ TypeScript contract: pages ship static markup that code looks up by id/selector. How large and how typed is that contract? How much markup is duplicated across the pages, and what has already drifted?
- Atomic Design: is it applied the same way in `ts/ui/` and `styles/`? Do the tier definitions in `AGENTS.md` match what the folders contain? Does it earn its keep at this scale, or would feature-oriented grouping serve better? Do not blend methodologies — recommend one classification a zero-context agent can apply without judgment calls.
- Domain logic inside UI elements, and DOM construction outside `ts/ui/`: find both.

### G. CSS and design system

- Token discipline and its enforcement (is anything checking it?).
- `@import` chains without a bundler: request waterfall and render blocking per page.
- Cascade control: specificity conventions, global element selectors that leak, absence or presence of `@layer`.
- Does each page load only the CSS it needs?

### H. Types and compiler configuration

- `tsconfig.json` against what this build actually needs: module/resolution choice, strictness gaps, ambient type leakage from `node_modules/@types`, emit-on-error, source maps, the leftover generated template.
- Type-safety escape hatches and opaque types (`Brain = unknown`): justified boundaries or missing models?
- Persisted-data types: are the on-disk shapes typed and versioned separately from the in-memory classes? Is untrusted input validated at the boundary?

### I. Persistence and data contracts

- Schema evolution for `.world`, `.car`, and each `localStorage` key: versioning, migration path, one-off migration scripts versus load-time migration.
- Serialization pattern consistency (`static load` + instance method) and where it is broken.
- What a corrupt or hostile file can do.

### J. Performance architecture

Do not re-list the performance invariants already documented; assess the structure behind them.

- Are the large-map optimizations a coherent design (shared spatial index, shared culling, one frame context) or a set of local patches with the same idea reimplemented?
- Main-thread budget: what still blocks, and is a worker boundary justified anywhere?
- Allocation and GC pressure in per-frame paths.
- What guards performance against regression? Is there any automated budget or benchmark?

### K. Testing and verification architecture

- Unit tests execute `ts/` through a different module pipeline than the browser, which executes `js/`. What classes of defect can therefore never be caught by unit tests (elided imports, load order, missing files, case sensitivity, DOM contract)?
- Visual tests mask every canvas. What, if anything, verifies that each page boots without console errors and that the simulation actually runs?
- CI: what is allowed to fail, what auto-fixes instead of failing, and what is not run at all?
- Recommend the smallest set of additional checks that would have caught the defects found in previous audits.

### L. Rules, documentation, and the agent workflow

- `AGENTS.md` is both the rulebook and a running history. Can a zero-context agent find the rule it needs? Separate, in your assessment, durable invariants from change narrative.
- Build a **rule → enforcement matrix**: every architectural rule, and whether it is enforced by the compiler, a lint rule, a test, or nothing. This is a primary deliverable.
- Documentation drift between `AGENTS.md`, `docs/*.md`, and the code — cite concrete mismatches.
- Dev toolchain versus project identity: what do the dev dependencies actually do, and does any of it form a second, divergent build of the same code?

## Method

Work in this order. Keep the review proportional to the scope you were given.

1. **Baseline.** Run `npx tsc --noEmit`, `npm run lint:log`, `npm run format:check`, `npm test`. Record observed results verbatim. Never infer a green check.
2. **Read the standards.** `AGENTS.md` in full, `tsconfig.json`, `eslint.config.mjs`, `.github/workflows/test.yml`, `package.json`, `scripts/`, `docs/Architecture.md`, and the audit files under `tasks/archive/`.
3. **Measure the module graph mechanically.** Do not estimate it from greps. Write a throwaway Node script **outside the repo** (a temp directory) that parses import/export specifiers and reports: value versus type-only edges; the transitive closure, module count and byte size per page entry; strongly connected components; and a directory-to-directory dependency matrix. Run it over `ts/`, and over `js/` if a current build exists, and diff the two to see elision. Say which build you measured and whether it was fresh.
4. **Trace seams by reading code.** For every finding, open the source on both sides of the boundary. A grep hit or a graph edge is a lead, not evidence.
5. **Check the running app where you can.** If you have a browser tool, load each page from the local server and record module request count, total transfer, and console errors. If you cannot, say so; do not guess.
6. **Write the report.**

`graphify` output, if present and fresh, is a navigation aid only.

## Rules

1. **Read-only.** Do not edit source, docs, config, or generated output. Do not run mutating commands (`npm run lint`, `npm run fix:all`, `npm run format`, `npm run rebuild`, `npm start`, `graphify update`, any git write). The single file you may create is the report (see Deliverables).
2. **Evidence is a verified `path:line`** read in this session, or the output of a command you ran. Separate **Facts** from **Assumptions** throughout.
3. **Do not re-report** findings that an archived remediation already fixed. Do report where a fix addressed a symptom and the cause remains.
4. **Every recommendation states** the problem it removes, why it beats the current implementation, what it costs, and how to verify it. If two approaches are reasonable, compare them and pick one.
5. **Stay inside the fixed constraints.** No new runtime dependency, no bundler. A new dev dependency needs an explicit case against a hand-written alternative.
6. **Prefer mechanical enforcement over prose.** When you recommend a rule, name the lint rule, compiler flag, or test that would enforce it.
7. **Behavior-preserving by default.** Flag anything that would change simulation results, saved-file formats, or trained-brain compatibility as a deliberate breaking change with its own justification.
8. **No padding.** A short report of verified findings beats a long speculative one. Do not invent findings to fill a section; write "No finding" and say what you checked.

## Finding format

For each finding:

- **Title**, area letter, and severity
- **Kind:** Rule violation · Design weakness · Documented decision, challenged · Missing enforcement · Drift
- **Evidence:** `path:line` references or command output
- **Why it matters here:** the concrete consequence in this project (load cost, evaluation order, frame time, wrong simulation result, data loss, an agent likely to repeat the mistake)
- **Recommendation:** the minimal change, with target modules/types named
- **Trade-off:** what the recommendation costs or gives up
- **Verification:** the command, test, or measurement that proves it worked

Severity:

- **Critical** — can produce wrong simulation results, lose or corrupt user data, or break a page in production without any check noticing.
- **High** — structural problem that makes a class of defects likely, or a boundary whose violation is invisible to every automated check.
- **Medium** — real maintainability or performance cost with a contained blast radius.
- **Low** — hygiene, naming, taxonomy, documentation drift.

## Deliverables

Write one report to `tasks/<YYYYMMDD>-architecture-review/architecture-review.md` (if you cannot create files, return it in full). Sections, in this order:

1. **Executive assessment** — one page: overall verdict, the three to five things that matter most, and what is good enough to leave alone.
2. **Measured baseline** — check results, per-page module/byte/depth table, cycle list, directory dependency matrix.
3. **Findings** — grouped by area A–L, most severe first, in the format above.
4. **Rule → enforcement matrix.**
5. **Cost of the fixed constraints** — what no-bundler and zero-dependency cost today, with the in-constraint mitigation for each.
6. **Target architecture** — the layer model as one canonical diagram and table; folder structure; state and communication model; frame-loop model; custom-element convention; persistence model. Show only where it differs from today, and why.
7. **Golden patterns** — short reference implementations taken from or adapted to this codebase, one each for: a pure domain module; a renderer consuming plain draw data; a molecule and an organism custom element with its template; a page entry/bootstrap; a port with its lint guard; a versioned serializable type; a keyboard binding; a time-sliced generator; and the test that accompanies each. Point to an existing file when it already is the golden example.
8. **Proposed `AGENTS.md` shape** — an outline of how the rulebook should be organized (do not rewrite it).
9. **Roadmap** — Immediate corrections · Enforcement to add · Structural changes · Long-term options. Each item sized (S/M/L), ordered by value against risk, independently shippable, and written so it can be handed to the planner as a task.
10. **Scope and confidence** — what you examined exhaustively, what you sampled, what you could not verify, and every check you skipped.

## Leads from a quick probe

Measured on 2026-12-18 at commit `b3435e9` with a crude regex-based import scan. These are **unverified leads to confirm or refute**, not findings. Re-derive every number.

- Page entries pull roughly 80–135 modules and 380–670 KB of emitted JS each; the landing page's closure includes about 30 `world/` modules and the neural network.
- Entry files carry long lists of bare side-effect imports; `ts/race/entry.ts` lists world-editor modules.
- Two value-syntax import cycles: `math/utils.ts` ↔ `math/primitives/segment.ts`, and `world/generation/buildingGenerator.ts` ↔ `world/generation/worldGenerator.ts`. They may be type-only after elision.
- Directory pairs with imports in both directions: `simulator` ↔ `ui`, `world` ↔ `ui`, plus `ui` → `landing`, `store` → `car`/`world`, `world` → `car`.
- `TrafficManager.update()` is called from `World.draw()`, and the draw pass is throttled by the render interval.
- No delta-time was found in `ts/car/` or `ts/simulator/core/`; the loop appears to step once per animation frame.
- `scripts/publish-site.sh` copies the local `js/` folder without rebuilding it.
- CI runs `npm run lint`, which is `eslint --fix`; the visual-test job is `continue-on-error`.
- `tsconfig.json` sets none of `verbatimModuleSyntax`, `isolatedModules`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `noEmitOnError`, `sourceMap`, `types`.
- Only `ts/math/**` and `ts/world/editors/**` have `no-restricted-imports` guards.
- No Shadow DOM; about 40 `innerHTML` writes; about 290 `getElementById`/`querySelector` calls; `localStorage` is referenced in about 20 files across `ui/`, `simulator/`, `world/`, `store/`, and `car/`.
- `AGENTS.md` defines atoms as having "no UI of their own", while `ts/ui/atoms/appIcon.ts` is a rendering custom element; CSS atoms (button, input, badge…) have no TypeScript counterpart.
- `docs/Architecture.md` reports different test counts and visual-spec counts than `AGENTS.md`, and `tests/visual/` holds 12 spec files where `AGENTS.md` says 7.
- Dev dependencies include Storybook, Vite, and Lit; `stories/` imports Lit.

## Mindset

The goal is not the most sophisticated architecture. It is the simplest one that keeps this codebase correct and changeable when most changes are made by agents who have read only `AGENTS.md` and the files in front of them — within constraints that rule out the usual tools. Judge every decision by that standard, including the ones this brief takes for granted.
