# Keyboard Architecture

The project uses a centralized keyboard manager to route all keyboard shortcuts,
replacing the previous pattern of scattered `window.addEventListener('keydown', ...)`
calls across editors and simulators.

---

## Overview

```
┌──────────────────────────────────────────────────────────────┐
│                    KeyboardManager                            │
│  (ts/input/keyboardManager.ts)                               │
│                                                               │
│  - Single window keydown/keyup listener pair                  │
│  - Registry: ShortcutBinding[] (root + pushed contexts)       │
│  - LatchedToggle state machines for toggle shortcuts          │
│  - Communicates via ToolbarUpdater interface                  │
│  - Context stack via pushBindings / popBindings               │
└──────────────────────┬───────────────────────────────────────┘
                       │ delegates to (via ToolbarUpdater)
                       ▼
┌──────────────────────────────────────────────────────────────┐
│                 ShortcutsToolbarElement                       │
│  (ts/ui/molecules/shortcutsToolbar.ts)                        │
│                                                               │
│  - Purely presentational (renders key-cap indicators)         │
│  - No key listeners of its own                                │
│  - Implements ToolbarUpdater interface                        │
│  - Receives state updates from KeyboardManager                │
└──────────────────────────────────────────────────────────────┘
```

### Two kinds of indicators

| Kind          | Behavior                                 | Visual sync                                                                        |
| ------------- | ---------------------------------------- | ---------------------------------------------------------------------------------- |
| **momentary** | One-shot action (e.g., `S`, `C`)         | `flash(id)` on keydown                                                             |
| **toggle**    | Sticky mode (e.g., `O`, `R`)             | `setActive(id, bool)` via LatchedToggle — held while key pressed, latched on click |
| **display**   | Informational only (e.g., `Ctrl`, `↑/W`) | `setActive(id, bool)` while the physical key is held                               |

---

## ShortcutBinding

Each shortcut is declared as a `ShortcutBinding` object that bundles the visual
definition, the physical key, and the behavioural handlers all in one place:

```typescript
interface ShortcutBinding extends ShortcutDef {
  key: string; // KeyboardEvent.key (lowercase)
  handler?: { onKeyDown: () => void }; // for momentary
  toggle?: {
    // for toggle
    onActivate: () => void;
    onDeactivate: () => void;
  };
}
```

Example — a momentary key:

```typescript
{
  id: 'keyC',
  key: 'c',
  label: 'C',
  title: 'C — Clear computed path',
  group: 'Graph',
  kind: 'momentary',
  handler: {
    onKeyDown: () => {
      this.#startPoint = null;
      this.#endPoint = null;
      this.shortestPath = null;
    },
  },
}
```

Example — a toggle key:

```typescript
{
  id: 'keyO',
  key: 'o',
  label: 'O',
  title: 'O — One-way road mode',
  group: 'Graph',
  kind: 'toggle',
  toggle: {
    onActivate: () => { this.#isOneWay = true; },
    onDeactivate: () => { this.#isOneWay = false; },
  },
}
```

---

## Pressing a shortcut from a button

`setToggleActive(id, on)` latches a toggle on or off, for a button or switch that
offers the same mode. The world editor's panel uses it.

`offerBindings(bindings)` keeps the keys of a tool in the Keys menu, greyed out,
while the tool is not active; they answer only after `pushBindings()`. Each editor
offers its keys in `bindKeyboard()`, so the menu always lists them all.

---

## LatchedToggle (`ts/input/latchedToggle.ts`)

A reusable state machine that replaces four copies of identical held/latched
boilerplate (previously in `GraphEditor`, `CorridorEditor`, and `TrafficSimulator`).

```typescript
class LatchedToggle {
  get active(): boolean; // held || latched
  setPhysicalHold(held: boolean): void; // from keydown/keyup
  toggleLatch(): void; // from toolbar click
  reset(): void; // clear both held and latched
  setOnChange(cb): void; // notified on every state change
}
```

The `KeyboardManager` creates one `LatchedToggle` per toggle binding and wires it
to both the physical key (`setPhysicalHold`) and the toolbar click (`toggleLatch`).
The binding's `toggle.onActivate` / `onDeactivate` fire automatically when the
effective state changes.

---

## Lifecycle

### World Editor (editors use push/pop)

```
WorldEditor constructor:
  → new KeyboardManager(toolbar)
  → km.setBindings([...zoomViewBindings(), keyG, keyI])  // root: Ctrl/Shift + mode keys

GraphEditor.enable():
  → km.pushBindings([keyS, keyE, keyC, keyO, keyH])  // editor-specific
  → toolbar shows root + pushed merged

GraphEditor.disable():
  → km.popBindings()                   // restores root-only
```

The `CorridorEditor` follows the same pattern with its own `[keyT]` bindings.

`keyO`, `keyH` and `keyT` are toggles: a click on the row in the Keys menu
latches them, and the page keeps `keyO` and `keyH` in step with the switches of
`<world-editor-panel>`.

### Training Simulator (static set)

```
TrainingSimulator.#initKeyboardManager():
  → new KeyboardManager(toolbar)
  → km.setBindings([
       ...driveKeyBindings('the 🎮 user car'),
       greenWaveBinding({ group: 'Traffic', ... }),
       ...zoomViewBindings(!isSimple),
       visualizerDensityBinding(...),
     ])
```

All bindings are always-active — there is no editor context switching. The Drive
arrows, green-wave `G`, and visualizer `V` come from the shared factories in
`simulatorShortcuts.ts`; the `Ctrl` / `Shift` View indicators from
`zoomViewBindings()` (see **Shared shortcuts** below). The `Shift` fine-zoom key
is omitted in simple mode.

### Traffic Simulator (static set)

```
TrafficSimulator.#initToolbar():
  → new KeyboardManager(toolbar)
  → km.setBindings([
       keyR,
       greenWaveBinding({ group: 'Spawn', ... }),
       ...zoomViewBindings(),
       visualizerDensityBinding(...),
     ])
```

### Human Backpropagation Simulator (static set)

```
HumanBackpropSimulator.#initKeyboardManager():
  → new KeyboardManager(toolbar)
  → km.setBindings([
       keyL,                // learning on/off (latchOnly)
       keyP,                // autopilot on/off (latchOnly; DAgger corrections)
       ...driveKeyBindings(),
       ...zoomViewBindings(this.#mode !== 'simple'),
       visualizerDensityBinding(...),
     ])
```

Both `L` (learning) and `P` (autopilot) are `latchOnly` toggle bindings. `P`
replaces the old autopilot checkbox, which stole focus from the canvas and broke
the `L` shortcut. As with training, the `Shift` fine-zoom indicator is hidden in
simple mode.

---

## Shared shortcuts

Bindings that recur across pages are declared once as small factory functions
that return **fresh** `ShortcutBinding` objects (so one page's mutable bindings
are never shared with another's), then spread into each page's root set.

### View / zoom (`ts/input/viewShortcuts.ts`)

Every page with a pannable/zoomable `Viewport` shows the same two scroll-wheel
modifier indicators in the **View** group:

| Key     | Behavior                                                              |
| ------- | --------------------------------------------------------------------- |
| `Ctrl`  | Hold + scroll wheel to zoom in touchpad mode.                         |
| `Shift` | Hold + scroll wheel for slow, fine-grained zoom (default is fast).    |
| `Alt`   | Hold + scroll wheel to grow/shrink the buildings & trees render zone. |

```typescript
km.setBindings([
  ...otherBindings,
  ...zoomViewBindings(includeShift), // Ctrl (+ Shift & Alt when includeShift)
]);
```

Pass `includeShift: false` for **simple-mode** simulators (the flat,
vertically-scrolling road), where fine-zoom framing is not useful — so the
`Shift` and `Alt` indicators are hidden there (the simple road has no
buildings/trees, so the render-zone control is meaningless).

### Simulator gameplay (`ts/input/simulatorShortcuts.ts`)

The three simulators share several identical gameplay bindings, each exposed as a
factory:

| Factory                          | Produces                       | Used by                           |
| -------------------------------- | ------------------------------ | --------------------------------- |
| `driveKeyBindings(carLabel?)`    | `↑↓←→ / WASD` Drive indicators | training, human-backprop          |
| `greenWaveBinding({ group, … })` | `G` green-wave toggle          | training, traffic                 |
| `visualizerDensityBinding(cb)`   | `V` visualizer-density toggle  | training, traffic, human-backprop |

The per-instance differences (which car the keys drive, the toolbar group, and
the activate/toggle callbacks) are passed as arguments, so a wording or key
change is made in exactly one place instead of being copy-pasted across every
page.

---

## Files

| File                                                   | Role                                                                                                                                     |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `ts/input/keyboardManager.ts`                          | Central orchestrator — owns window listeners, routing, LatchedToggle management, toolbar sync                                            |
| `ts/input/viewShortcuts.ts`                            | `zoomViewBindings()` — shared Ctrl / Shift View-group zoom indicators reused by every page                                               |
| `ts/input/simulatorShortcuts.ts`                       | `driveKeyBindings()` / `greenWaveBinding()` / `visualizerDensityBinding()` — shared simulator bindings                                   |
| `ts/input/latchedToggle.ts`                            | Held/latched state machine (extracted from 4 prior copies)                                                                               |
| `ts/input/types.ts`                                    | `ShortcutDef`/`ShortcutBinding` shapes + the `KeyboardBindingManager` port (`pushBindings`/`popBindings`) that Layer-2 editors depend on |
| `ts/ui/molecules/shortcutsToolbar.ts`                  | `<shortcuts-toolbar>` custom element — purely presentational rendering of key indicators                                                 |
| `ts/ui/molecules/shortcutsToolbarTemplate.ts`          | Static HTML template for the toolbar                                                                                                     |
| `ts/world/page/worldEditorPage.ts`                     | Creates `KeyboardManager`, sets root bindings, passes it to editors (typed as `KeyboardBindingManager`)                                  |
| `ts/world/editors/graphEditor.ts`                      | Defines shortcut bindings for S/E/C/O/H keys, calls `pushBindings`/`popBindings`                                                         |
| `ts/world/editors/corridorEditor.ts`                   | Defines shortcut bindings for T key, calls `pushBindings`/`popBindings`                                                                  |
| `ts/simulator/training/trainingSimulator.ts`           | Creates `KeyboardManager` with training simulator bindings (arrows, G, Ctrl/Shift)                                                       |
| `ts/simulator/traffic/trafficSimulator.ts`             | Creates `KeyboardManager` with traffic simulator bindings (R, G, Ctrl/Shift)                                                             |
| `ts/simulator/rushHour/rushHourSimulator.ts`           | Creates `KeyboardManager` with the zoom bindings (Ctrl/Shift)                                                                            |
| `ts/simulator/humanTraining/humanBackpropSimulator.ts` | Creates `KeyboardManager` with Human Backpropagation bindings (L, P, arrows, Ctrl/Shift)                                                 |

---

## Architecture rules

1. **No direct `window` keydown/keyup.** All simulator shortcut routing goes
   through `KeyboardManager`. Sanctioned exceptions are `controls.ts` (arrow/WASD
   for car driving), `tooltip.ts` (global capture-phase Escape dismissal), and
   `landingPreview.ts` (landing-page scroll-key detection). The latter two are
   page-level accessibility/navigation behaviors, not simulator shortcuts.

2. **Toolbar is presentation-only.** `ShortcutsToolbarElement` has no key listeners
   and knows nothing about what the shortcuts do. It only renders indicators and
   exposes `flash()`, `setActive()`, and `setToggleListener()`.

3. **Bindings are self-documenting.** A `ShortcutBinding` describes everything
   about a shortcut — its visual appearance, its physical key, and its behaviour —
   in one object literal. No more wiring between `setShortcuts()`, `setClickListener()`,
   and separate keyboard handlers.

4. **Toggle state is managed centrally.** The `KeyboardManager` owns all
   `LatchedToggle` instances. Domain code only provides `onActivate`/`onDeactivate`
   callbacks and never touches `setActive` or held/latched state directly.

5. **Editors own their bindings.** `GraphEditor` and `CorridorEditor` define their
   own shortcut sets and register them via `pushBindings`/`popBindings`. The world
   editor only sets the root (always-active) bindings like Ctrl.

6. **Modal dialogs receive KeyboardManager.** `TrainingInitModalElement` and
   `HumanTrainingConfigModalElement` get a `KeyboardManager` reference via
   `setKeyboardManager()` and use `pushBindings`/`popBindings` for the Escape key
   (pushed on open, popped on close via `#start()` or `#cancel()`).

7. **`v` key is a momentary binding in simulators.** The network-visualizer density
   toggle (`visDensity`) is registered as a `momentary` binding in each simulator's
   KeyboardManager setup (`TrainingSimulator`, `HumanBackpropSimulator`,
   `TrafficSimulator`). `RaceSimulator` lacks a KeyboardManager and does not
   expose the binding. The old raw `keydown` listener in `simulatorShell.ts` was
   removed in favour of this centralised approach.

---

## Reference notes

Detailed notes that used to live in `AGENTS.md`. `AGENTS.md` keeps the rule each one supports as one line; the reasoning, the names and the history are here.

### Centralised keyboard manager

`KeyboardManager` (`ts/input/keyboardManager.ts`) owns ALL key routing. No module registers `window` keydown/keyup directly — they call `km.setBindings()`, `km.pushBindings()`, or `km.popBindings()` instead. The manager syncs toolbar state via the `ToolbarUpdater` interface (decoupling the atom from the concrete molecule): `flash()` for momentary, `setActive()` for toggle/display. Display keys (Ctrl, arrows) have `kind: 'display'` + `keys[]`; the manager lights the indicator while the physical key is held. Toggle bindings support `latchOnly: true` for press-to-toggle (keydown calls `toggleLatch()`, keyup is a no-op); default is held/latched (keydown sets physical hold, keyup releases). `LatchedToggle` is the pure state machine in `ts/input/latchedToggle.ts`.

`simulatorShell.ts` no longer registers a raw `v` key listener — the network-visualizer density toggle (`visDensity`) is a `momentary` binding in each subclass's KeyboardManager setup (`TrainingSimulator`, `HumanBackpropSimulator`, `TrafficSimulator`). `RaceSimulator` lacks a KeyboardManager and does not expose the binding.

Modal dialogs (`TrainingInitModalElement`, `HumanTrainingConfigModalElement`) use `pushBindings`/`popBindings` for the Escape key: pushed when the modal opens, popped when it closes via `#start()` or `#cancel()`. The modal receives a `KeyboardManager` reference via a `setKeyboardManager()` setter.

### On a phone

Up to 899 px wide (`ts/ui/atoms/breakpoint.ts`) the Keys menu is hidden by `styles/pages/_mobile.css`. The bindings stay registered, so a keyboard connected to a tablet works, and every action also has a button in a sheet.

### Held/latched toggle extracted

`LatchedToggle` (`ts/input/latchedToggle.ts`) replaces 4 copies of the held/latched state machine. Toggle bindings in `KeyboardManager` create a `LatchedToggle` internally; the binding's `toggle.onActivate`/`onDeactivate` fire when the effective state changes. Click-to-latch on the toolbar is wired automatically. `latchOnly` bindings call `toggleLatch()` on keydown only (no physical hold).

### Editors use push/pop lifecycle

`GraphEditor` and `CorridorEditor` call `km.pushBindings(bindings)` in `enable()` and `km.popBindings()` in `disable()`. World sets root bindings (Ctrl display) via `km.setBindings()` — editor shortcuts are registered only while active. No raw `window.addEventListener` for simulator shortcuts; sanctioned page-level exceptions are documented below.

### Known exception — keyboard controls in `Controls`

`ts/car/controls/controls.ts` retains direct `document` keydown/keyup listeners for the KEYS car's WASD/arrow controls. This is the last remaining site bypassing `KeyboardManager` — it was deferred because routing 8 keys through the manager would require either multi-key bindings (not supported by `ShortcutBinding`) or 8 separate bindings. The `Controls.frozen` flag bridges this gap for autopilot mode (the brain writes the effective controls, but the listeners still track raw human holds via `Controls.humanControls` for DAgger).

- **Sanctioned global UI exception:** `ts/ui/atoms/tooltip.ts` uses a capture-phase Escape listener for global tooltip dismissal on every page, including the landing page where no `KeyboardManager` exists. It is accessibility behavior, not a simulator shortcut.
- **Sanctioned landing-page exception:** `ts/landing/landingPreview.ts` uses a key listener to detect scroll-key input and cancel auto-slide animation. The landing page has no `KeyboardManager`, and this is not simulator shortcut routing.
- Do not add new raw listeners; route new simulator keys through `KeyboardManager`.

### `latchOnly` toggle bindings

`ShortcutBinding.latchOnly?: boolean` (default `false`) controls press-to-toggle vs held/latched behavior. When `true`, keydown calls `toggleLatch()` and keyup is a no-op (state persists after key release — used by the L learning toggle and the P autopilot toggle in Human Backpropagation). When `false` (default), keydown sets physical hold and keyup releases it (used by graph editor one-way/reverse, traffic G toggle).
