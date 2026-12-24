# Simulator UI redesign — more map, fewer toolbars, same behaviour

**Date:** 2026-12-23
**Slug:** simulator-ui-redesign
**Status:** done. Stages 1 to 9 are merged (#68 to #71, #73 to #75, #77, #78), and the unused layout code went in #79.
**Entry points affected:** `html/simulator.html` (world and `?mode=simple`), `html/traffic.html`, `html/world.html`, `html/race.html`, `html/human-training.html`, `html/gallery.html`. Not the landing page.
**Save-file impact:** none
**Backward compat:** preserved. No new or changed `localStorage` key, no change to `.car` / `.world` files or to brain inputs.

## Goal

The five floating toolbars and three side columns take most of the screen: at 1918×913 the map gets 58% of the width. Replace them with one slim tool rail, one playback bar and one 320 px side panel, in the same style on every simulator page, with a real phone layout. The app works today and the code is sensitive, so this is a change of layout and styling only. The single behaviour change is stage 5, which is separate so that it can be dropped.

## Design source

- Clickable mockup (private to the user): https://claude.ai/artifact/27vwXxFVBsA95fqbhrvFeH
- Pictures of it, in [`screens/`](screens/):

| Page           | Computer                                                                                                                              | Phone                                                                      |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Training       | `training.jpg`, `training-menu.jpg` (Settings open), `training-car-tab.jpg`, `training-brain-tab.jpg`, `training-controls-hidden.jpg` | `phone-training.jpg`, `phone-training-tools.jpg`, `phone-training-car.jpg` |
| Simple road    | `simple-road.jpg`                                                                                                                     | `phone-simple-road.jpg`                                                    |
| Traffic        | `traffic.jpg`                                                                                                                         | `phone-traffic.jpg`                                                        |
| World editor   | `world-editor.jpg`                                                                                                                    | `phone-world-editor.jpg`                                                   |
| Race           | `race.jpg`                                                                                                                            | `phone-race.jpg`                                                           |
| Human training | `human-training.jpg`                                                                                                                  | none: its landing card is hidden on phones today and stays hidden          |

The pictures decide the look; this file decides the behaviour. Numbers and names in the pictures are samples.

**Where this task deliberately differs from the mockup** (the mockup invented something the app does not do):

1. Traffic has no Follow menu and no previous / next picker. A car is followed by selecting it in the Cars tab, as today.
2. Simple road keeps the congestion heatmap under Layers (the only entry there), not under View.
3. The training panel's third action keeps the name "New training" (the pictures say "Restart"), because it opens the start dialog as today.
4. Menus say what the app does: "Collision" stays the third border mode. Do not add options that have no code behind them.

## Rules for every stage

1. One stage = one branch from an up-to-date `master` = one pull request. Do not start a stage before the previous one is merged.
2. `npm run fix:all`, then `npm run check` (`PW_CHANNEL=chrome npm run check` without a downloaded Chromium) passes at the end of every stage.
3. **No existing test is edited to make it pass.** Allowed: adding cases, adding a method to a mock, adding a new element to the `ELEMENTS` list in `tests/unit/panels/customElements.test.ts`. If another change looks necessary, stop and ask.
4. **Every existing element id, tag name, class name used by TypeScript, `data-group` name and public method stays.** 17 `ts/` files and about 15 test files refer to the toolbars, and more tests look controls up by id.
5. Do not touch: `ts/car/`, `ts/neural-network/`, `ts/simulation/`, `ts/store/`, `ts/storage/`, `ts/world/` except `ts/world/page/` and `ts/world/entry.ts`, `ts/camera/`, `ts/math/`.
6. When a control gets a new home but tests pin the old one, the old control stays in the DOM as the holder of the value and is hidden with CSS. This happens for `#idleRange`, `#renderInterval` and `#wepPathToolsSection`. Stage 9 lists them for the user to decide.
7. `AGENTS.md` applies in full, in particular: UI tiers, `setXListener` API, `setHtml`, no raw colour outside `styles/tokens.css`, no selector in two stylesheets, no `#id` selector in atoms or molecules, KeyboardManager for keys.
8. Icons are only `<app-icon>` from `ts/ui/atoms/iconRegistry.ts`. `styles/atoms/_icon.css` already animates an icon when its button is hovered; add the `animate` attribute to the icon of an active entry. No emoji, no new icon set.

## Traps (read before writing code)

- **Canvas CSS size must equal its bitmap size.** `ts/viewport/viewport.ts` (`getMouse`) and `ts/mini-map/miniMap.ts` read `offsetX/offsetY` without scaling. Never size these canvases with CSS only, and frame them with `outline`, not `border`.
- **Setting `canvas.width` clears the canvas.** Keep the "nothing changed → return" cache in `ts/simulator/rendering/layoutManager.ts` and add every new input to it.
- `layoutManager.ts` sets `viewport.center` from `innerHeight / 2`. The map can now be shorter than the window: use `gameCanvas.height / 2`.
- `layoutManager.ts` falls back to a 200 px panel when it measures width 0. With hidden controls the width really is 0: pass it explicitly.
- **Mini-map colours.** Four files compute `floatingMiniMap = showMiniMap && !showVisualizer` (`worldModeBehavior.ts`, `simpleModeBehavior.ts`, `trafficSimulator.ts`, `humanBackpropSimulator.ts`). In the new layout the Brain tab decides `showVisualizer`, so opening it would flip the colours. The docked mini-map always uses the black palette (white roads, see `training.jpg`). Replace all four with one getter on `SimulatorShell`.
- **Stored collapsed toolbars.** `makeToolbarCollapsible` restores `toolbar-collapsed:*` from storage. A user who collapsed a toolbar would get an empty menu. The toolbars must stop calling it in stage 2.
- **`innerHTML = template` deletes children.** An element that receives children from the page HTML must take them out first and put them into its slots after rendering.
- A click on the map pauses training and human training, and places a car in traffic. A menu therefore never closes on a click on the map. It closes with its own rail button, with another rail button, or with its ✕.
- `#saveBtn` exists twice on `html/simulator.html` (hidden in `<world-setup>`, visible in `<training-panel>`). Look it up inside its element, never with `getElementById`, on that page.
- `ShortcutsToolbarElement.flash()` and `setActive()` use `document.getElementById`. A second view of the same shortcuts must not reuse their ids.
- `hideGroups('…-sep')` is called for separators: keep the `*-sep` nodes; they become the dividers inside a menu.
- The scale label is drawn on the map bottom-left, exactly where the new mini-map sits.
- App pages (`body:not(.main-page)` in `styles/atoms/_base.css`) set no `font-family`, so some text (start dialogs, hints) falls back to a serif font. Stage 2 fixes it.

## Context (read first)

- `AGENTS.md`, `docs/Architecture.md` (UI tiers, page contract), `docs/DesignSystem.md`
- Pages: the five `html/*.html` files above, from `<body>` down
- Shell and layout: `ts/simulator/core/simulatorShell.ts`, `ts/simulator/rendering/layoutManager.ts`, `ts/simulator/views/simulatorPageHost.ts`
- Toolbars: `ts/ui/organisms/worldSetup.ts` + `worldSetupTemplate.ts`, `ts/ui/organisms/assetSelectors.ts`, and in `ts/ui/molecules/`: `modeControls.ts`, `collapsibleToolbar.ts`, `layoutToolbar.ts`, `animationLoopToolbar.ts`, `worldLayersToolbar.ts`, `shortcutsToolbar.ts`, `editorToolbar.ts`
- Panels: `ts/ui/organisms/trainingPanel.ts`, `poolTable.ts`, `trafficPanel.ts`, `humanTrainingPanel.ts`, `worldEditorPanel.ts` and their templates; `ts/ui/molecules/carConfigPanel.ts`, `carConfigForm.ts`
- Page code: `ts/simulator/training/trainingSimulator.ts` and `modes/`, `ts/simulator/traffic/trafficSimulator.ts`, `ts/simulator/humanTraining/humanBackpropSimulator.ts`, `ts/simulator/racing/racePanel.ts`, `ts/race/entry.ts`, `ts/world/page/worldEditorPage.ts`, `ts/world/entry.ts`
- Styles: `styles/organisms/_toolbar-panel.css`, `styles/organisms/_training-panel.css`, `styles/molecules/_controls-group.css`, `styles/templates/_simulator-layout.css`, `_race-layout.css`, `_world-editor.css`, `styles/pages/_mobile.css`

## Scope

- **In scope:** the tool rail and its menus, the playback bar, the side panel with tabs, the floating mini-map, Hide controls with the floating pool, the phone layout, icons in menus, the gallery exhibits and docs of all of these.
- **Out of scope:** the landing page, the content of the start dialogs (they only get the right font), the 3D view, physics, training, storage, keyboard shortcuts (same keys, same meaning), new features in the editor.

## Measurements

| Piece                 | Computer (900 px and wider)                                                   | Phone (up to 899 px)                               |
| --------------------- | ----------------------------------------------------------------------------- | -------------------------------------------------- |
| Edge gap              | 16 px                                                                         | 10 px                                              |
| World / car buttons   | top-left, 44 px high, at most 240 px wide                                     | same height, at most 178 px                        |
| Tool rail             | 72 px from the top; buttons 60×54 px, icon 22 px above an 11 px label         | not shown; its menus open from the Tools sheet     |
| Menu                  | 296 px wide, 96 px from the left, scrolls inside, rows at least 44 px high    | bottom sheet, at most 72% of the map height        |
| Playback bar          | bottom centre, 16 px up, buttons 36–44 px                                     | full-width row above the bottom navigation         |
| Side panel            | 320 px wide, full height: 3D view 180 px, statistics, tabs, content, actions  | bottom sheet                                       |
| Mini-map              | 180×180 px, bottom-left                                                       | hidden (as today)                                  |
| Small second view     | in the side panel; simple road: a 200 px strip at the right; race: 320×200 px | 140×88 px under the top row; simple road 92×210 px |
| Smallest touch target | 36 px                                                                         | 44 px                                              |

Add the missing sizes and the glass surface as tokens in `styles/tokens.css`. Reuse existing colour tokens first; green marks only what is active and the main action.

---

## Implementation

### Stage 1 — Safety net (tests only, on today's UI)

Branch `ui-redesign-1-safety-net`. No change in `ts/`, `html/` or `styles/`.

- New `tests/e2e/ui-controls.spec.ts`: use the real pages and check the effect, not the look. All lookups by today's ids. Open a control through one helper, `openControl(page, id)`, which today does nothing; later stages change only that helper, so the assertions stay the same through the whole redesign.
- Cover at least:
  - Training: pause and resume (`#loopPauseBtn`, and a click on the map), reset time, draw interval, each border mode, each tracking mode, previous / next best car, both scroll modes, each layer, heatmap, the three view toggles, both layouts, idle on / off with a changed distance (`#stat-frozen` follows), Next Gen (`#stat-gen` grows), Save and Clear (the three status dots change), a changed car parameter.
  - Simple road: the world and border groups are absent, 3D is large.
  - Traffic: spawn, select, unselect, remove, clear, delete crashed, search, the R and G keys.
  - World editor: every editing mode, save, clear, OSM dialog open and close, O / H / T from the panel and from the keyboard, S / E / C.
  - Race: restart, tracking, borders; `?mode=phone` shows no toolbar.
  - Human training: L and P keys, save, clear, new brain, restart drive.
- New `tests/e2e/canvas-pointer.spec.ts`: a click at a known point of the map and of the mini-map gives the expected world point, in both layouts. This guards the first trap.
- Record a performance baseline in the pull request text: Chrome performance panel, 10 s, 1918×913, `Ashkelon_city`, 500 cars, then simple road and traffic with 1,000 cars: median and 95th percentile frame time.

### Stage 2 — Rail, menus and playback bar (all pages, computer)

Branch `ui-redesign-2-rail`. Canvases and side panels keep today's sizes and places.

**Idea.** `<world-setup>` stays the element that owns these controls and becomes their frame. The other toolbars become its children in the page HTML, and it places each in a slot. All lookups inside `<world-setup>`, `ToolbarModeControls` and `ToolbarAssetSelectors` keep working, because everything is still inside the same element.

- `html/*.html`: move the toolbars into `<world-setup>` with a `data-slot`:

  ```html
  <div id="simulatorToolbar">
    <world-setup>
      <world-layers-toolbar data-slot="layers"></world-layers-toolbar>
      <layout-toolbar data-slot="view"></layout-toolbar>
      <shortcuts-toolbar data-slot="keys"></shortcuts-toolbar>
      <animation-loop-toolbar data-slot="playback"></animation-loop-toolbar>
    </world-setup>
  </div>
  ```

  Each page lists only the toolbars it has today. `<editor-toolbar>` stays where it is.

- New atom `ts/ui/atoms/slots.ts`: `takeChildren(host): Element[]` and `fillSlots(host, children): void`. A child whose slot does not exist throws an error naming it.
- `ts/ui/organisms/worldSetupTemplate.ts`, new structure (all existing ids and `data-group` names inside it):
  - top row: world button (`#loadWorldBtn`, with `#selectedWorldName` in it), car button (`#loadCarBtn`, with `#selectedCarNames`), and in the editor `#saveBtn` "Save world" and `#disposeBtn` "Clear". `#openOsmPanelBtn` moves into the world popover as its first row. Keep `data-selected-row` on the two names.
  - rail: one `<button class="rail-btn" data-menu="follow|borders|layers|view|keys|settings">` per menu, icons `trophy`, `shield`, `map`, `video`, `keyboard`, `gear`.
  - one `<section class="tool-menu" data-menu="…" hidden>` per rail button, with a title and a ✕. `tracking`, `borders`, `viewport` and `debug` groups go into Follow, Borders, Settings, Settings. The slots go into Layers, View and Keys.
  - playback bar: the `playback` slot, then the car picker (`#bestTrackingCarPicker` with its three children), then room for the stage 4 button.
- New molecule `ts/ui/molecules/toolRail.ts`, `class ToolRail` (a helper with a `host`, like `ToolbarModeControls`): opens one menu at a time, sets `aria-expanded`, closes with ✕, returns the focus to the button. `sync()` hides a rail button whose menu has nothing visible in it.
- `ts/ui/organisms/worldSetup.ts`: take the children, render, fill the slots, create the `ToolRail`; call `toolRail.sync()` at the end of `hideGroups`, `showOnlyGroups` and `hideCameraDebug`. No public method changes.
- `worldLayersToolbar.ts`, `layoutToolbar.ts`, `shortcutsToolbar.ts`, `animationLoopToolbar.ts`, `editorToolbar.ts`, `worldSetup.ts`: remove the `makeToolbarCollapsible` call. Do not delete the helper yet.
- Icon buttons become menu rows with an icon, a visible name and, where useful, one line of explanation. Add the text inside the existing `<button>` elements; ids and `.active` logic stay. In the Keys menu each row is the key cap (`.key-indicator`, same id) and the text of `def.title` after the dash.
- Settings gets a new group `data-group="performance"`: "Draw every N frames", `numInputRowHtml({ id: 'settingRenderInterval', … })`. `SimulatorShell` owns the value already: add `setRenderIntervalListener` / `setRenderInterval` to `<world-setup>` and wire it in `#wireLoopToolbar()` next to the toolbar, both views following `loopState`. Hide the old Frames group in the bar (rule 6). The group is hidden on a page without a loop toolbar.
- Playback bar order: Pause / Play with its name, elapsed time, FPS right beside it, reset (icon `restart` instead of `⟲`), then the car picker.
- `ts/simulator/racing/racePanel.ts`: `#racePanel` still goes into `#simulatorToolbar`; style it as the bottom bar.
- `styles/organisms/_toolbar-panel.css`: `#simulatorToolbar` covers the map area with `pointer-events: none`; its visible pieces get `pointer-events: auto`. New `styles/molecules/_tool-rail.css` and `_tool-menu.css`, added to `styles/index.css` and in the right cascade layer.
- `styles/atoms/_base.css`: `body:not(.main-page)` gets `font-family: var(--font-ui)`; form controls inherit it.
- Phones until stage 8: every control a phone can reach today stays reachable. Change `styles/pages/_mobile.css` only as far as that needs.
- Tests: `tests/unit/panels/toolRail.test.ts` (one menu at a time, ✕, focus, empty menu hides its button), `tests/unit/panels/slots.test.ts`, new cases in `worldSetup.test.ts` (children land in their slots; a reconnect keeps them; a stored `toolbar-collapsed:*` value has no effect), `openControl` now opens the right menu.
- Gallery: exhibits for `<world-setup>` with its slots filled.

### Stage 3 — Side panel and canvas layout (training, both modes)

Branch `ui-redesign-3-side-panel`. The riskiest stage: only the training page switches; traffic and human training keep the old geometry through the same file.

- `ts/simulator/rendering/layoutManager.ts`:

  - Split it into a pure `computeSimulatorLayout(input): SimulatorLayout` (numbers in, one rectangle or `null` per canvas out, no DOM) and the function that applies it.
  - `LayoutPanelState` gets `arrangement: 'columns' | 'docked'`. `'columns'` is today's result, unchanged to the pixel. `'docked'` is the new one. `SimulatorShell` has a protected field for it, `'columns'` by default; `TrainingSimulator` sets `'docked'`.
  - Docked rectangles for a window W×H and a panel width P (320, or 0 when the panel is hidden), `M = W − P`:

    | Layout                | Map (`gameCanvas`)                   | 3D (`cameraCanvas`)             |
    | --------------------- | ------------------------------------ | ------------------------------- |
    | Map large             | 0, 0, M, H                           | M, 0, P, 180; `null` when P = 0 |
    | 3D large, world mode  | M, 0, P, 180; `null` when P = 0      | 0, 0, M, H                      |
    | 3D large, simple road | M − 216, 16, 200, H − 32 (the strip) | 0, 0, M, H                      |
    | 3D view switched off  | 0, 0, M, H                           | `null`                          |

    Mini-map: 16, H − 196, 180, 180. A `null` canvas gets `display: none`. When the map would be `null` but 3D is large, the map is not drawn; it must not get size 0, since that breaks `Viewport`: keep its last size and hide it.

  - Apply with `position: absolute` and `left / top` in `#simulatorLayout`. Fix `viewport.center` as in Traps.

- `html/simulator.html`: remove `#rightPanel`'s role as a column: `#networkCanvas` becomes a child of `<training-panel>` (`data-slot="brain"`), `#miniMapCanvas` stays in `#simulatorLayout`. `#rightPanel` stays, empty, until stage 9 because `layoutManager` addresses it for `'columns'`.
- New molecule `ts/ui/molecules/panelTabs.ts`, `class PanelTabs(host)`: buttons `[data-tab]` and sections `[data-tab-panel]`, `selected`, `select(id)`, `setChangeListener`. Tabs have `role="tablist"` semantics and arrow keys only through the native focus order (no key listener).
- `ts/ui/organisms/trainingPanelTemplate.ts`, same ids, new order: room for the 3D view, statistics as a 3×2 grid (Generation, Alive, Dead, Idle, Best, km/h), tabs **Train** (training parameters, pool), **Brain** (the network canvas), **Car** (the car form, open), and fixed actions at the bottom (Next generation, Save, Clear, New training).
  - The Idle cell stays `#stat-frozen-row`: a click toggles idle, as today; show "Off" when it is off.
  - The car form is always open in its tab: hide `#carConfigToggle`'s arrow and the summary with CSS, and make sure `.collapsed` does not hide the fields there.
  - Visible storage state: next to each existing dot (`#dot-storage`, `#dot-pool`, `#dot-car-config`) a short text: "Saved 5 of 5", "Saved 5, size is 4", "Not saved"; "Same as saved", "Differs from saved", "Nothing saved". `PoolTable.updateStatusDots` writes both; the dot classes and titles stay. The Train and Car tabs repeat the colour as a small dot.
- Settings menu: group `data-group="freeze"` with a switch and "Distance from best" (`#settingIdleRange`, 200–20000, step 200, shown while the switch is on). `<world-setup>` gets `setFreezeListener(cb: (state: { enabled: boolean; range: number }) => void)` and `setFreeze(state)`. `TrainingSimulator` owns the value: it updates `session.idleEnabled`, calls `panel.setIdleEnabled(...)` and `panel.setTrainingParams({ idleRange })`, then `session.setSettings(panel.getSettings())`. A click on the Idle cell updates the menu the same way, and so does the start dialog. `#idleRange` stays in the panel, hidden (rule 6). Other pages hide the group.
- View menu: "Map large" / "3D large", "Second view", "Mini-map", and a new "Side panel" switch. The swap button on the small view calls the same code.
  - `<layout-toolbar>` gets `showSidePanel`, `setVisualizerShown(on)` and `setLayoutMode(mode)`. The network is drawn only while the Brain tab is open: the tab listener calls `setVisualizerShown`. The old `#showVisualizer` button goes away on docked pages: the tab replaces it, and no test uses it. The `showVisualizer` getter stays.
- `SimulatorShell`: one getter `miniMapGreenPalette` (`false` when docked, otherwise today's formula) used by the four files named in Traps.
- `ts/viewport/viewport.ts`: `drawScaleIndicator` gets an optional left inset; docked pages pass 212 while the mini-map is shown. The default is today's position.
- Tests: `tests/unit/simulator/rendering/layoutManager.test.ts` — `'columns'` equals today's numbers for 1918, 1280, 768 and 390 px (record them from the old code first), every row of the docked table, nothing is written to a canvas when nothing changed; `panelTabs.test.ts`; storage texts in `trainingPanel.test.ts`; the freeze round trip; the mini-map keeps its colours when the Brain tab opens.
- Compare frame times with the stage 1 baseline. The map is 43% wider, so a few percent are expected. If the median grows by more than 10%, stop and report before merging.

### Stage 4 — Hide controls and the floating pool (training)

Branch `ui-redesign-4-hide-controls`.

- `<world-setup>`: a "Hide controls" / "Show controls" button at the end of the playback bar (`#hideControlsBtn`, `aria-pressed`), `setControlsHiddenListener(cb)`, `controlsHidden`. Not stored: a reload shows everything.
- Hidden: the top row, rail, menus, tabs, statistics and panel actions disappear; the panel width passed to the layout is 0, so the map gets the full width. The playback bar stays, and so does the mini-map if it was on (it was off when `training-controls-hidden.jpg` was taken). An open menu closes.
- The bar gets the page's main action while hidden: `setQuickAction(icon, label)` and `setQuickActionListener(cb)`, `#quickActionBtn`. Training: "Next gen", the same function as `#nextGenBtn`.
- The pool stays visible as a floating card at the top right. Do not build a second table: `<training-panel>` itself becomes the card. A class on the panel hides everything except the pool section and positions it absolutely, so rows, selection and the storage text keep their state.
- Resize: a handle at the card's bottom-left corner, and a "Larger" / "Smaller" button for keyboard and touch. Start 300×236 px, limits 230–560 × 130–560 px and never outside the map. Use pointer events with `setPointerCapture` on the handle, so no listener is added to `window`. The size is kept until the page closes.
- "Show controls" restores the tab, the panel and the second view as they were.
- Tests: hide and show keep the selected tab, the picked pool rows and the pool size; Next gen from the bar raises `#stat-gen`; limits of the card; the map width equals the window width while hidden.

### Stage 5 — Car changes run on a button (behaviour change, can be dropped)

Branch `ui-redesign-5-car-apply`.

Today every committed car parameter restarts the training at once (`trainingSimulator.ts`, `panel.setCarConfigChangeListener(() => this.#newTraining())`), so one wrong click loses a run. New: edits wait until the user presses a button.

- `<training-panel>`: while the form differs from the running car, the Car tab shows "Your changes are not running yet." with **Restart with this car** (`#applyCarConfigBtn`) and **Undo** (`#undoCarConfigBtn`), and the Car tab carries a mark. `setCarConfigApplyListener(cb)`, `setCarConfigPending(on)`. `setCarConfigChangeListener` keeps firing on every edit.
- `TrainingSimulator`:
  - The change listener only compares the form with `session.carConfig` and sets the pending state.
  - The apply listener calls `#newTraining()`. Undo writes `session.carConfig` back into the form.
  - **Important:** `#syncSettingsFromPanel()` copies the car form into the session, and Next Gen, Save and the start dialog all call it. With pending edits that would mix old brains with a new car. Split it: the training parameters are always copied, the car config only in `#newTraining()`.
  - The start dialog opens with the edited values, and starting it applies them.
  - The car status dot and text compare the stored car with the form, so an edit shows "Differs from saved" at once, as today.
- Human training: same buttons ("Rebuild the car" / "Undo") around `#applyInlineConfig()`, built in stage 6 together with its tabs.
- Tests: an edit alone does not restart; Next Gen with pending edits keeps the running car; Save stores the running car; apply restarts with the new car; Undo restores; the start dialog applies.

If the user prefers today's behaviour, skip this stage. Nothing later depends on it.

### Stage 6 — Traffic and human training

Branch `ui-redesign-6-traffic-human`. Both pages switch to `'docked'`.

- `<traffic-panel>`: statistics (cars, speed and distance of the selected car), tabs **Spawn**, **Cars**, **Brain**; actions "Spawn N cars", Clear all, Delete crashed. All ids stay, `#trafficCount` included.
  - Switches "Turn new cars around" and "All lights green" in the Spawn tab. The `KeyboardManager` owns their state: a click calls `setToggleActive('keyR' | 'keyG', on)`, and the bindings' `onActivate` / `onDeactivate` update the switch. The R and G keys work as before.
  - Clicking the map still places a car; the quick action while controls are hidden is "Add cars".
- `<human-training-panel>`: statistics (speed, frames, accuracy), tabs **Learn**, **Brain**, **Car**; actions Restart drive, Save, Clear, Download, New brain. Switches for learning and autopilot work through the `keyLearn` / `keyAutopilot` bindings in the same way. The autopilot banner stays visible in every tab. The brain storage dot gets a text like the pool's.
  - `connectedCallback` collects `.ht-key` with `document.querySelectorAll`: keep exactly one set of those elements on the page.
- `ts/simulator/rendering/layoutManager.ts`: when no page uses `'columns'` any more, delete it with its constants and tests' old-geometry cases (these cases were added by stage 3, so rule 3 allows it).

### Stage 7 — World editor and race

Branch `ui-redesign-7-editor-race`.

- World editor:
  - `<editor-toolbar>` becomes the labelled tool bar at the bottom centre, with a one-line hint above it. Ids, `data-mode` and `.editor-mode-btn` stay.
  - `<world-editor-panel>` becomes the 320 px side panel with tabs **Road** and **Names**. All `wep*` ids stay. `ts/world/entry.ts` sizes the canvas to the window minus the panel, and on resize as today; the mini-map is 180 px at the bottom left.
  - New molecule `ts/ui/molecules/toolOptions.ts`, `<tool-options>`: the options of the active tool above the bar — Draw: One-way (O), Hard separation (H), Path start (S), Path end (E), Clear path (C); Corridor: Open tunnel (T). `setOptions(options)`, `setActive(id, on)`, `setPressListener(cb)`; ids inside it are `data-option`, not `id` (see Traps).
  - A toggle calls `keyboardManager.setToggleActive(...)`; S, E and C need a new `KeyboardManager.trigger(id)` that runs the momentary binding's handler. The active state follows the callbacks that already call `worldEditorPanel.setToggleOActive(...)` and its H / T siblings. The panel's Path Tools section is hidden (rule 6).
  - Save stays "to file and storage"; Clear stays as it is, with no new question.
- Race, default mode only: 3D fills the window, the map is the 320×200 px inset with the swap button, the round rotating mini-map keeps its place and shape, `#statistics` becomes the order list under the inset. `ts/race/entry.ts` stops splitting the height in half and uses `computeSimulatorLayout` with a race row (panel width 0), called from `RaceSimulator.draw()` so a resized window follows. `<layout-toolbar>` starts in `'camera-big'` and appears in the View menu.
- `?mode=camera` and `?mode=phone` keep their own sizes and hidden parts exactly as today.
- Tests: `toolOptions.test.ts`, `KeyboardManager.trigger`, race rows in `layoutManager.test.ts`, the stage 1 browser tests of both pages.

### Stage 8 — Phone layout

Branch `ui-redesign-8-phone`.

- New atom `ts/ui/atoms/breakpoint.ts`: `PHONE_MAX_WIDTH = 899` and `isPhoneLayout()`. Use it in `layoutManager.ts`, `simulatorShell.ts`, `trafficSimulator.ts` and `modeControls.ts` instead of the four copies of 768. In CSS the app pages use 899 px; the landing-page rules keep 768 px. A unit test reads the stylesheets and fails when the app-page breakpoint differs from the constant.
- Structure from top to bottom: world and car buttons, map with the small second view, one line of statistics, playback row, bottom navigation. The map gets the window minus the measured height of the bottom part, the full width, and `env(safe-area-inset-bottom)` is respected.
- New molecule `ts/ui/molecules/phoneNav.ts`, `<phone-nav>`: `setItems(items)`, `setSelectListener(cb)`, `setSelected(id)`. Training: Train, Brain, Next gen (green, runs at once), Car, Tools. Traffic: Spawn, Cars, Add cars, Brain, Tools. Editor: Draw, Inspect, Save, Road, Tools. Race: Follow, Restart, Tools.
- A tab opens the side panel as a bottom sheet showing that tab. Tools opens the list of rail menus; a menu opens in the same sheet with "All tools" to go back. One sheet at a time; the same button or Close closes it. The panel and menu elements are the same ones as on a computer, positioned by CSS.
- The editor keeps only Draw and Inspect on phones, as today. "My car" and the keyboard menu stay hidden. Borders, layers, scroll mode, draw interval and freeze become reachable, which they are not today.
- `applyMobileDefaults()` keeps the mini-map and network off. The small 3D view is on; if stage 1's frame times on a real phone get more than 10% worse, leave it off by default and keep the switch.
- Crossing 899 px while the page is open (rotation, window resize) changes the layout without a reload and without losing the run, the open tab or the pool size. `TrafficSimulator` reads the width once at start today: make its bindings independent of it, and let CSS hide what a phone does not need.
- `?mode=phone` in the race page stays untouched.
- Tests: `tests/e2e/phone-layout.spec.ts` at 390×844 and 820×1180 — no horizontal scroll, touch targets at least 44 px, each sheet opens and closes, pinch and drag on the map still work, resize from 1280 to 390 and back; phone rows in `layoutManager.test.ts`.

### Stage 9 — Clean-up, pictures and docs

Branch `ui-redesign-9-cleanup`.

- Remove what is now unused: `styles/molecules/_collapsible-toolbar.css`, dead rules in `_toolbar-panel.css`, `_controls-group.css` and `_mobile.css`, the empty `#rightPanel`. Then `npm run check:repo -- --update-baseline` if debts disappeared.
- **Ask the user before each of these**, because they need a changed or removed test: deleting `ts/ui/molecules/collapsibleToolbar.ts` with its exception in `scripts/layers.mjs`, `AGENTS.md` and the storage prefix; deleting the hidden old controls of rule 6.
- `npm run test:visual:update`, and look at every new picture before committing it. The visual tests are not part of the gate, so also run `npm run test:visual` at the end of stages 2 to 8 and mention the expected differences.
- Docs, see below. `npm run rebuild`.

## Brain / persistence considerations

None. No key, file format, brain input or default value changes. Hidden controls, the open tab and the size of the pool card are not stored. Old `toolbar-collapsed:*` keys in a user's browser are ignored.

## Acceptance criteria

- At 1918×913 the map on `html/simulator.html` is about 1,598 px wide (1,118 px today) and 1,918 px with hidden controls.
- Every control in the stage 1 list still has the same effect, on every page. The assertions of `tests/e2e/ui-controls.spec.ts` are the same in stage 9 as in stage 1.
- Every rail button and menu row has an icon from the registry and a readable name, and the icon moves on hover.
- With freeze on, the statistics show the number of idle cars, and the distance can be changed in Settings.
- It is always visible whether the pool and the car setup are saved, different from what is saved, or not saved.
- Time and FPS stand together, followed by the choice of car.
- With hidden controls, Next gen and the pool are still there, the pool can be resized, and Show controls restores the previous state.
- At 390 px no page scrolls sideways and every tool a phone has today is reachable.
- Pages work at 1918, 1280, 1024, 900, 820 and 390 px, and with a zoomed browser (200%).
- Everything can be reached with the keyboard alone, with a visible focus ring, and `prefers-reduced-motion` stops the icons as it does today.
- The median frame time is at most 10% above the stage 1 baseline.
- Bundled worlds, saved `.world` / `.car` files, a saved pool and a human-trained brain load as before.
- `npm run fix:all`, `npm run check` and `npm test` pass in every stage.

## If something goes wrong

Each stage is one squash commit, so reverting that commit returns the previous UI. Stage 3 keeps the old geometry in the code until stage 6, so setting `'columns'` in `TrainingSimulator` brings back the old canvas layout without a revert.

## Docs to update

Update each doc in the stage that changes its subject, not at the end.

- `docs/DesignSystem.md`: rail, menu, bar, tabs, sheet, new tokens, icon use in menus (stages 2, 3, 8)
- `docs/Architecture.md`: `<world-setup>` with slots, `computeSimulatorLayout`, page contract (2, 3)
- `docs/Simulators.md`: panel tabs, freeze setting, hidden controls, car changes, the mobile toolbar section (3–6, 8)
- `docs/Viewport.md`: scale label inset, floating mini-map (3)
- `docs/Performance.md`: the network is drawn only in its open tab; new frame times (3)
- `docs/WorldEditor.md`, `docs/OSMImport.md`: tool bar, options, side panel, where the import button is (2, 7)
- `docs/Race.md`: 3D large with the map inset (7)
- `docs/Keyboard.md`, `docs/Controls.md`: `KeyboardManager.trigger`, the Keys menu, phone breakpoint (7, 8)
- `docs/Store.md`, `docs/SaveLoad.md`: where the pickers and the storage state are (2, 3)
- `docs/Testing.md`: the new browser tests (1)
- `AGENTS.md` (at most 150 lines): one tagged line for "one phone breakpoint, `ts/ui/atoms/breakpoint.ts`" and one for "canvas CSS size equals bitmap size"; remove the collapsible-toolbar exception only if stage 9 deletes the helper
