# Design System & CSS Architecture

The project uses an **Atomic Design** (Brad Frost) methodology for CSS, structured
as a layered design system with design tokens at the foundation.

---

## Overview

```
styles/
  tokens.css              ← Design tokens (CSS custom properties)
  index.css               ← Shared entry: imports tokens + atoms + molecules + organisms, each into its layer
  atoms/                  ← Smallest reusable styles (`_base.css` = element defaults)
  molecules/              ← Compound groups
  organisms/              ← Full feature panels
  templates/              ← Page-level layouts, one per page
  pages/                  ← `_mobile.css`: responsive overrides
```

Each page links three stylesheets, in this order (the component gallery has
no mobile overrides, so it links two):

```html
<link rel="stylesheet" href="/styles/index.css" />
<link rel="stylesheet" href="/styles/templates/_simulator-layout.css" />
<link rel="stylesheet" href="/styles/pages/_mobile.css" />
```

`index.css` is the only file with `@import`; a template and `_mobile.css` are
linked directly, which saves one request level. `npm run check:repo` refuses
a page that links anything else.

---

## Cascade layers

Every stylesheet is in exactly one cascade layer, named after its folder:

```css
@layer tokens, base, atoms, molecules, organisms, templates, pages;
```

| Layer       | Files                                | How it gets its layer                    |
| ----------- | ------------------------------------ | ---------------------------------------- |
| `tokens`    | `tokens.css`                         | `@import … layer(tokens)` in `index.css` |
| `base`      | `atoms/_base.css` (element defaults) | `@import … layer(base)`                  |
| `atoms`     | the other `atoms/*.css`              | `@import … layer(atoms)`                 |
| `molecules` | `molecules/*.css`                    | `@import … layer(molecules)`             |
| `organisms` | `organisms/*.css`                    | `@import … layer(organisms)`             |
| `templates` | `templates/*.css`                    | the file wraps its rules in `@layer`     |
| `pages`     | `pages/_mobile.css`                  | the file wraps its rules in `@layer`     |

What this means when you write CSS:

- **A later layer always wins**, whatever the specificity. An organism
  restyles an atom with a plain class selector; there is no need to add an
  `#id` or repeat a class to "win". Inside one layer the usual rules apply
  (specificity, then source order).
- **A rule in no layer beats every layer.** One unlayered stylesheet would
  silently override the whole design system, so the check refuses it: an
  import without `layer(…)`, a rule outside the `@layer` block of a template
  or of `_mobile.css`, a stylesheet outside the tier folders.
- **A linked file starts with the order statement** (the line above), so the
  order holds even if the link order changes.
- **A template may add element defaults to `base`** with a second block,
  `@layer base { … }`. The world editor's `* { margin: 0; padding: 0 }` reset
  and the gallery's sample scaffolding (`.gallery-row`, `.gallery-column`) are
  there: they must lose to every component style, as they did before layers.
- **`!important` reverses the layer order** (an important declaration in an
  earlier layer beats one in a later layer). Do not add one; the only two are
  the reduced-motion rule in `atoms/_icon.css`.
- **One owner per selector.** A selector defined in two stylesheets is refused
  (`css-duplicate-selector`). When a higher tier needs a different look it
  uses its own selector, or the rule moves to the tier that owns it — a
  rule that names a panel (`.side-panel input`) lives in that
  panel's organism file, not in an atom.

The layer of each file and the page links are described once, in
`scripts/css-layers.mjs`, and tested by `tests/unit/scripts/cssLayers.test.ts`.
Browsers without `@layer` (before Chrome 99, Firefox 97, Safari 15.4, all
from early 2022) would drop the layered imports and show unstyled pages.

---

## Design Tokens (`styles/tokens.css`)

A single source of truth for every visual property. All values are CSS custom
properties on `:root` — never use raw hex, px, or literal values elsewhere.

### Colors — Backgrounds

| Token                       | Value                    | Usage                            |
| --------------------------- | ------------------------ | -------------------------------- |
| `--color-bg-app`            | `#0f0f14`                | App/page background              |
| `--color-bg-surface`        | `rgba(15,15,20,0.92)`    | Panel surface backgrounds        |
| `--color-bg-surface-raised` | `rgba(255,255,255,0.04)` | Raised card surfaces             |
| `--color-bg-hover`          | `rgba(255,255,255,0.08)` | Hover state                      |
| `--color-bg-active`         | `rgba(255,255,255,0.12)` | Active/pressed state             |
| `--color-bg-overlay`        | `rgba(0,0,0,0.6)`        | Modal overlays                   |
| `--color-bg-toolbar`        | `rgba(0,0,0,0.6)`        | Toolbar backgrounds              |
| `--color-bg-glass`          | `rgba(18,18,24,0.94)`    | Controls over the map            |
| `--color-bg-glass-hover`    | `rgba(40,40,48,0.96)`    | The same, hovered                |
| `--color-bg-dark`           | `#000`                   | Dark surfaces                    |
| `--color-bg-canvas`         | `#2a5`                   | Simulation canvas (CSS fallback) |
| `--color-bg-input`          | `rgba(255,255,255,0.07)` | Input field backgrounds          |
| `--color-bg-hover-strong`   | `rgba(255,255,255,0.22)` | Strong hover state               |
| `--color-bg-hover-subtle`   | `rgba(255,255,255,0.15)` | Subtle hover state               |
| `--color-bg-medium`         | `#555`                   | Medium-dark neutral background   |
| `--color-bg-dark-kbd`       | `#333`                   | Keyboard indicator background    |
| `--color-bg-green-hover`    | `rgba(80,180,80,0.4)`    | Green button hover               |
| `--color-bg-red-hover`      | `rgba(200,60,60,0.35)`   | Red button hover                 |
| `--color-bg-green-subtle`   | `rgba(92,184,92,0.08)`   | Subtle green background          |
| `--color-bg-red-subtle`     | `rgba(217,83,79,0.08)`   | Subtle red background            |
| `--color-bg-green-border`   | `rgba(92,184,92,0.3)`    | Green border fill                |
| `--color-bg-yellow-border`  | `rgba(240,173,78,0.3)`   | Yellow border fill               |

### Colors — Text

| Token                    | Value                   | Usage                  |
| ------------------------ | ----------------------- | ---------------------- |
| `--color-text-primary`   | `#e8e8e8`               | Primary body text      |
| `--color-text-secondary` | `#888`                  | Muted/secondary text   |
| `--color-text-muted`     | `rgba(255,255,255,0.5)` | Subtle labels          |
| `--color-text-dim`       | `rgba(255,255,255,0.4)` | Disabled/de-emphasized |
| `--color-text-inverse`   | `#000`                  | Text on light bg       |

### Colors — Accent

Semantic accent colors with background and border variants for each:

| Token                          | Value                   | Meaning              |
| ------------------------------ | ----------------------- | -------------------- |
| `--color-accent-green`         | `#7ddf7d`               | Success / OK         |
| `--color-accent-green-bg`      | `rgba(92,184,92,0.12)`  |                      |
| `--color-accent-green-border`  | `rgba(80,180,80,0.3)`   |                      |
| `--color-accent-red`           | `#d9534f`               | Error / crash        |
| `--color-accent-red-bg`        | `rgba(217,83,79,0.12)`  |                      |
| `--color-accent-red-border`    | `rgba(200,60,60,0.3)`   |                      |
| `--color-accent-yellow`        | `#f0ad4e`               | Warning              |
| `--color-accent-yellow-bg`     | `rgba(240,173,78,0.12)` |                      |
| `--color-accent-yellow-border` | `rgba(200,150,40,0.3)`  |                      |
| `--color-accent-blue`          | `#5cb8ff`               | Info / link          |
| `--color-accent-indigo`        | `#6366f1`               | Selection            |
| `--color-accent-gold`          | `rgba(255,215,0,0.7)`   | Highlight            |
| `--color-accent-orange`        | `#f5a623`               | Stale state          |
| `--color-accent-cyan`          | `#4ecdc4`               | Landing page accent  |
| `--color-accent-cyan-bg`       | `rgba(78,205,196,0.08)` | Cyan background      |
| `--color-accent-sky`           | `#8cf`                  | Sky/camera canvas bg |

### Colors — Decorative glows & gradients

| Token                             | Value/Type                | Usage                        |
| --------------------------------- | ------------------------- | ---------------------------- |
| `--gradient-card-sheen`           | Linear gradient           | Landing/store card sheen     |
| `--color-bg-link`                 | `rgba(255,255,255,0.025)` | Landing card links           |
| `--color-glow-green-radial`       | `rgba(125,223,125,0.14)`  | Main-page background glow    |
| `--color-glow-cyan-radial`        | `rgba(78,205,196,0.12)`   | Main-page background glow    |
| `--color-glow-green-radial-faint` | `rgba(92,184,92,0.08)`    | Main-page background glow    |
| `--color-glow-green-inset`        | `rgba(125,223,125,0.1)`   | Card icon inset              |
| `--color-glow-green-inset-strong` | `rgba(125,223,125,0.18)`  | Hover icon inset             |
| `--color-glow-green-outer`        | `rgba(125,223,125,0.25)`  | Hover icon glow              |
| `--color-highlight-inset`         | `rgba(255,255,255,0.14)`  | Preview pill highlight       |
| `--color-highlight-inset-strong`  | `rgba(255,255,255,0.2)`   | Preview pill hover highlight |

### Colors — Misc

| Token           | Value  | Usage          |
| --------------- | ------ | -------------- |
| `--color-black` | `#000` | Black outlines |

### Colors — Borders

| Token                        | Value                    | Usage               |
| ---------------------------- | ------------------------ | ------------------- |
| `--color-border-subtle`      | `rgba(255,255,255,0.08)` | Very faint dividers |
| `--color-border-default`     | `rgba(255,255,255,0.15)` | Standard borders    |
| `--color-border-strong`      | `rgba(255,255,255,0.2)`  | Emphasized borders  |
| `--color-border-input`       | `rgba(255,255,255,0.1)`  | Input field borders |
| `--color-border-input-focus` | `rgba(255,200,50,0.6)`   | Input focus ring    |

### Typography

| Token            | Value/Type                    | Usage                 |
| ---------------- | ----------------------------- | --------------------- |
| `--font-ui`      | `'Space Grotesk', sans-serif` | General UI text       |
| `--font-mono`    | `'JetBrains Mono', monospace` | Code/monospace        |
| `--font-display` | `'Space Grotesk', sans-serif` | Landing page headings |
| `--text-xs`      | `9px`                         | Tiny labels           |
| `--text-sm`      | `10px`                        | Small stats, tooltips |
| `--text-base`    | `11px`                        | Default body          |
| `--text-md`      | `12px`                        | Section headers       |
| `--text-lg`      | `13px`                        | Prominent labels      |
| `--text-xl`      | `14px`                        | Sub-headings          |
| `--text-2xl`     | `16px`                        | Panel titles          |
| `--text-3xl`     | `24px`                        | Page headings         |
| `--text-4xl`     | `40vmin`                      | Landing hero text     |

Weights: `--weight-normal` (400), `--weight-medium` (500),
`--weight-semibold` (600), `--weight-bold` (700), `--weight-extrabold` (800,
maps to the font's maximum weight, 700 for Space Grotesk).

Both web fonts are self-hosted: the `woff2` files are in `assets/fonts/` and
the `@font-face` rules are at the top of `styles/tokens.css`. No page loads
anything from another origin, so rendering is identical on macOS, Linux and CI
and does not depend on a CDN being reachable. See "Self-hosted fonts" below.

Letter-spacing: `--tracking-wide` (0.5px), `--tracking-wider` (1px),
`--tracking-widest` (0.05em).

### Spacing

4px base unit:

| Token          | Value |
| -------------- | ----- |
| `--space-0\.5` | 2px   |
| `--space-1`    | 4px   |
| `--space-1\.5` | 6px   |
| `--space-2`    | 8px   |
| `--space-3`    | 12px  |
| `--space-4`    | 16px  |
| `--space-2\.5` | 10px  |
| `--space-3`    | 12px  |
| `--space-3\.5` | 14px  |
| `--space-4`    | 16px  |
| `--space-4\.5` | 18px  |
| `--space-5`    | 20px  |
| `--space-6`    | 24px  |
| `--space-7`    | 28px  |
| `--space-7\.5` | 30px  |
| `--space-8`    | 32px  |
| `--space-10`   | 40px  |
| `--space-11`   | 45px  |
| `--space-12`   | 48px  |
| `--space-14`   | 56px  |

### Border Radius

| Token          | Value |
| -------------- | ----- |
| `--radius-sm`  | 3px   |
| `--radius-md`  | 5px   |
| `--radius-lg`  | 8px   |
| `--radius-xl`  | 12px  |
| `--radius-2xl` | 16px  |

### Shadows

| Token                        | Value                               |
| ---------------------------- | ----------------------------------- |
| `--shadow-sm`                | `0 0 3px rgba(92,184,92,0.6)`       |
| `--shadow-md`                | `0 6px 18px rgba(0,0,0,0.5)`        |
| `--shadow-green`             | `0 0 6px rgba(76,223,76,0.6)`       |
| `--shadow-amber`             | `0 0 6px rgba(255,176,64,0.6)`      |
| `--shadow-modal`             | `0 18px 50px rgba(0,0,0,0.55)`      |
| `--shadow-red`               | `0 0 3px rgba(217,83,79,0.6)`       |
| `--shadow-orange`            | `0 0 3px rgba(240,173,78,0.6)`      |
| `--shadow-card-hover`        | `0 12px 30px rgba(0,0,0,0.35)`      |
| `--shadow-logo-glow`         | `0 4px 14px rgba(125,223,125,0.45)` |
| `--color-accent-cyan-shadow` | `0 2px 8px rgba(78,205,196,0.35)`   |

### Transitions

| Token                 | Value |
| --------------------- | ----- |
| `--transition-fast`   | 0.15s |
| `--transition-normal` | 0.2s  |

### Sizing

| Token                 | Value |
| --------------------- | ----- |
| `--size-btn-lg`       | 38px  |
| `--size-btn-sm`       | 32px  |
| `--size-btn-icon`     | 32px  |
| `--size-indicator`    | 32px  |
| `--size-swatch`       | 12px  |
| `--size-dot`          | 7px   |
| `--size-scrollbar`    | 6px   |
| `--size-checkbox`     | 14px  |
| `--size-checkbox-lg`  | 18px  |
| `--size-input-height` | 32px  |
| `--size-btn-num`      | 22px  |

Controls over the map: `--size-edge-gap` 16px (distance from the edge),
`--size-control` 44px and `--size-control-md` 40px (picker and bar buttons),
`--size-touch-target` 36px (small buttons), `--size-rail-btn-width` / `-height`
60 × 54px, `--size-menu-width` 296px, `--size-menu-row` 44px, `--size-rail-top`
and `--size-bar-space` (the room kept above and below a menu).

---

## Atoms (`styles/atoms/`)

Smallest reusable styles — single-element rules and base resets.

| File                 | Scope                                                                                           |
| -------------------- | ----------------------------------------------------------------------------------------------- |
| `_base.css`          | Global reset, body, scrollbar, label, button, file-input defaults                               |
| `_button.css`        | Button base styles (`.btn`, `.btn-icon`, `.btn-*`)                                              |
| `_label.css`         | Label styles (`.label`, `.label-*`)                                                             |
| `_badge.css`         | Status badge / indicator dot styles                                                             |
| `_key-indicator.css` | Keyboard shortcut indicator caps                                                                |
| `_toolbar-btn.css`   | Toolbar-specific button sizing and appearance                                                   |
| `_icon.css`          | `<app-icon>` sizing, colour, and idle/hover SVG animations; the `.card-icon` chip               |
| `_tooltip.css`       | Appearance of the single shared `.app-tooltip` element (positioned by `ts/ui/atoms/tooltip.ts`) |

> **Colour inheritance note:** App pages set `body:not(.main-page)` to
> `--color-text-primary`, and every icon-hosting `<button>` (`.toolbar-btn`,
> `.num-btn`, `.store-action-btn`, …) sets an explicit light `color`. This
> matters because inline SVG icons paint with `currentColor` — a native
> `<button>` otherwise falls back to the UA default (black) and the icon
> disappears on the dark panels.

### Icons (`<app-icon>`)

Every icon in the app is a custom line-icon rendered by the `<app-icon>` atom
(`ts/ui/atoms/appIcon.ts`), which inlines SVG markup from a central registry
(`ts/ui/atoms/iconRegistry.ts`). Emoji glyphs and `assets/*.svg` `<img>` icons
have been replaced by this single, coherent set.

**Usage:**

```html
<!-- decorative icon next to text (aria-hidden) -->
<app-icon name="save"></app-icon>

<!-- standalone, accessible icon with idle animation -->
<app-icon name="brain" animate label="AI brain"></app-icon>
```

| Attribute | Purpose                                                                |
| --------- | ---------------------------------------------------------------------- |
| `name`    | Required. An `IconName` from the registry (`car`, `brain`, `road`, …). |
| `animate` | Optional. Enables the icon's idle/looping animation.                   |
| `label`   | Optional. Accessible label (`role="img"`); omit for decorative icons.  |

**Conventions:**

- **24×24 viewBox, ~2px round strokes** — one consistent line-icon style.
- **Size** follows the inherited `font-size` (the SVG is `1em`); override with
  CSS `width`/`height`.
- **Monochrome icons** paint with `currentColor`, so they inherit the
  surrounding text colour (keep icon-hosting elements on a light `color`).
- **Multi-colour icons** (`traffic-light`, `stop`, `alive`, `bolt`, …) read
  `--icon-a` / `--icon-b` / `--icon-c`, each falling back to an accent token, so
  callers can recolour them.
- **Animations** live in `_icon.css`, keyed off `.ic-*` part classes: an idle
  loop when `animate` is present, plus hover animations on the icon or its
  enclosing `button`/`.toolbar-btn`/`.card`. All looping motion is disabled
  under `prefers-reduced-motion`.

---

## Molecules (`styles/molecules/`)

Compound groups — composed from atoms to form reusable UI patterns.

| File                       | Components / Usage                                                                                                                                 |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `_stat-row.css`            | Label + value rows (training panel stats)                                                                                                          |
| `_toggle-row.css`          | Label + toggle switch rows                                                                                                                         |
| `_num-input-row.css`       | Label + number input rows (parameter editors)                                                                                                      |
| `_btn-group.css`           | Button groups (radio-style toolbar groups, mode selectors)                                                                                         |
| `_param-grid.css`          | Grid layout for parameter columns                                                                                                                  |
| `_controls-group.css`      | Control group wrappers and the parts of the playback bar (time, FPS, best-car picker, `.bar-btn` text buttons)                                     |
| `_asset-picker.css`        | World/car asset picker popovers                                                                                                                    |
| `_collapsible.css`         | Collapsible section (`.collapsible-header`, `.collapsible-body`)                                                                                   |
| `_collapsible-toolbar.css` | Collapse button / body wrapper / collapsed summary of `makeToolbarCollapsible()` (`ts/ui/molecules/collapsibleToolbar.ts`); no toolbar uses it now |
| `_view-toggles.css`        | Viewport mode toggles (mouse vs touchpad)                                                                                                          |
| `_shortcuts-keys.css`      | Shortcut key cap display (keyboard toolbar)                                                                                                        |
| `_tool-rail.css`           | The tool rail: labelled icon buttons that open menus                                                                                               |
| `_tool-menu.css`           | A tool menu and its rows (`.menu-row`)                                                                                                             |
| `_tool-options.css`        | `<tool-options>` — the options of the editor's active tool, with their keys                                                                        |
| `_phone-nav.css`           | `<phone-nav>` — the buttons at the bottom of a phone                                                                                               |
| `_swap-views-btn.css`      | `#swapViewsBtn` — the button on a small view that makes it the large one                                                                           |
| `_generation-progress.css` | `<generation-progress>` — full-screen progress overlay for OSM import / Regenerate items                                                           |

### Controls over the map

`<world-setup>` draws four pieces over the canvases of a simulator page:

- **Top row** — the world and car buttons (name and chevron, each opens its
  picker) and, in the editor, "Save world" and "Clear".
- **Tool rail** (`.tool-rail` > `.rail-btn[data-menu]`) — an icon over a short
  label. The open menu's button is green and its icon is animated.
- **Tool menu** (`.tool-menu[data-menu]`) — a title, a ✕, and a list of rows.
  One menu is open at a time (`ts/ui/molecules/toolRail.ts`). A click on the
  map does not close it: there it pauses or places a car.
- **Playback bar** (`.playback-bar`) — Pause / Play, time, FPS, reset, and the
  best-car picker; on the training page also "Hide controls". The race page puts
  "Restart race" (`#racePanel`) there.

`#simulatorToolbar` covers the map area with `pointer-events: none`; only the
pieces take clicks. They have a nearly opaque background instead of a backdrop
blur, which the browser would repaint with every frame of the canvas.

### On a phone

Up to 899 px the pieces move to the bottom (`_mobile.css`, the block of the app
pages): `<phone-nav>` is an opaque block with the statistics and the playback bar
laid over it, and the rail, its menus and the side panel are sheets on top of it,
at most 72% of the map high. The rail is a grid of tiles there. Its menus have
"All tools" to go back, and a side panel shows its open tab as the title.

- `--size-touch-target` and `--size-control-md` are 44 px there, so use them for
  the height of anything that is tapped.
- The landing page has its own breakpoint, 768 px, in its own block.
- In that block `--phone-buttons`, `--phone-bar`, `--phone-stats` and their sum
  `--phone-bottom` are the heights of the rows; `--phone-sheet` limits a sheet.

### Side panel

`.side-panel` (`_training-panel.css`: `<training-panel>`, `<traffic-panel>` and
the boxes in `<human-training-panel>` and `<world-editor-panel>`) is `--size-side-panel` (320 px) wide
and as high as the window. Only the open tab scrolls; the statistics
(`.stat-grid` > `.stat-cell`), the tabs (`.panel-tabs` > `.panel-tab`, behaviour
in `ts/ui/molecules/panelTabs.ts`) and the actions (`.panel-actions`) stay in
place. The shared pieces are built by `ts/ui/molecules/sidePanelParts.ts`. The small view covers its top `--size-panel-view` (180 px). A
`.status-dot` never stands alone: a `.status-text` beside it says the same in
words. `--size-side-panel` and `--size-panel-view` repeat constants of
`ts/simulator/rendering/layoutManager.ts`; change both.

While the controls are hidden (`#topControls.controls-hidden`) the panel is a
`.pool-card`: a glass card at the top right with the pool alone. Its size is
inline (`ts/ui/molecules/resizableCard.ts`); `max-width` and `max-height` keep
it on the map and above the playback bar.

### Menu rows

A **menu row** (`.menu-row`) is a button with `menuRowContent(icon, name, hint)`
(`ts/ui/molecules/menuRow.ts`) inside. The name is always visible, so a row has
no tooltip. `data-mark="radio"` (one of a group) or `data-mark="switch"` (on or
off) draws the mark on the right from the `.active` class.

Icons come only from `iconRegistry.ts`. One icon keeps one meaning: `trophy` the
best car, `shield` borders, `map` layers and the map view, `video` the 3D view,
`keyboard` keys, `gear` settings.

---

## Organisms (`styles/organisms/`)

Full feature panel styles — complex compositions with their own layout and state.

| File                      | Tag / Component                                                                     |
| ------------------------- | ----------------------------------------------------------------------------------- |
| `_toolbar-panel.css`      | `<world-setup>` — the frame of the controls over the map: top row, rail, menus, bar |
| `_modals.css`             | `<training-init-modal>`, `<human-training-config-modal>`                            |
| `_training-panel.css`     | `.side-panel`, the frame of the side panels, and `<training-panel>`                 |
| `_traffic-panel.css`      | `<traffic-panel>` — the Spawn and Cars tabs of the traffic panel                    |
| `_store-panel.css`        | `<store-panel>` — landing page asset viewer                                         |
| `_human-training.css`     | `<human-training-panel>` — the Learn and Brain tabs of the human-training panel     |
| `_world-layers.css`       | `<world-layers-toolbar>` — layer visibility controls                                |
| `_world-editor-panel.css` | `<world-editor-panel>` — the Road and Names tabs of the editor's panel              |
| `_preview-simulator.css`  | (in `molecules/`) `<preview-simulator>` and its splash                              |

---

## Templates (`styles/templates/`)

Page-level layout shells — define the grid/flex arrangement for each page type.

| File                    | Used by             | Layout                                           |
| ----------------------- | ------------------- | ------------------------------------------------ |
| `_simulator-layout.css` | simulator, traffic, | Canvases + toolbar + side panels                 |
|                         | human-training      |                                                  |
| `_landing-page.css`     | index.html          | Centered hero with mode cards and landing layout |
| `_race-layout.css`      | race.html           | Canvases + toolbar + race HUD                    |
| `_world-editor.css`     | world.html          | Full-screen canvas + editor toolbar              |
| `_gallery.css`          | gallery.html        | Header + exhibit list + one-exhibit stage        |

---

## Pages (`styles/pages/`)

Page-specific overrides and responsive rules.

| File          | Scope                                                                      |
| ------------- | -------------------------------------------------------------------------- |
| `_mobile.css` | The landing page up to 768 px, and the phone layout of the app pages (899) |

---

## Page stylesheets

| Page(s)                                           | Template                                 | Mobile overrides |
| ------------------------------------------------- | ---------------------------------------- | ---------------- |
| simulator.html, traffic.html, human-training.html | `styles/templates/_simulator-layout.css` | yes              |
| index.html                                        | `styles/templates/_landing-page.css`     | yes              |
| race.html                                         | `styles/templates/_race-layout.css`      | yes              |
| world.html                                        | `styles/templates/_world-editor.css`     | yes              |
| gallery.html                                      | `styles/templates/_gallery.css`          | no               |

Every page links `styles/index.css` first: tokens, then all atoms, molecules
and organisms. The landing page's scroll-linked preview scene (track, scene,
card) is page layout and lives in `_landing-page.css`; only the
`<preview-simulator>` element itself is a molecule.

--------------- | ----------------------------- | ---------------------------------------------------------------------- |
| `simulator.css` | simulator.html, traffic.html, | `index.css` + `_simulator-layout.css` |
| | human-training.html | |
| `landing.css` | index.html | `index.css` + landing template, preview organism, and mobile overrides |
| `race.css` | race.html | `index.css` + `_race-layout.css` |
| `world.css` | world.html | `index.css` + `_world-editor.css` |
| `gallery.css` | gallery.html | `index.css` + preview molecule + `_gallery.css` |

`index.css` is the shared core — it imports tokens (first), then all atoms,
all molecules, all common organisms, and page overrides. The template CSS is
loaded separately by each page entry to keep layout concerns isolated.

---

## Component gallery (`html/gallery.html`)

The gallery is the place to look at a component on its own. Run `npm start`
and open `http://localhost:9090/html/gallery.html`. It is an ordinary page of
this app: it loads the same compiled modules (`/js/ui/…`) and the same
stylesheets as every other page, so what it shows is what the pages get. It
replaced Storybook, which built the sources a second way and was checked by
nothing.

- **One exhibit at a time.** The list on the left picks it; the URL is
  `gallery.html?show=<id>`. Several panels reuse the same element ids, so two
  of them cannot share a document — and one exhibit per URL is what lets a
  test visit each of them.
- **What is shown:** the design tokens (read at runtime from the `:root` rules
  of the loaded stylesheets, so the list cannot drift from `tokens.css`), every
  icon with an animation reference and a playground, the CSS-only atoms as
  static markup, and each custom element of `ts/ui/` constructed with
  `new Class()` and fed sample data through its public methods.
- **Real services.** `<store-panel>` and `<world-setup>` talk to the real
  store and `localStorage`: deleting or selecting there affects the other
  pages.
- **Code:** `ts/gallery/` (page layer). `exhibit.ts` is the `Exhibit` shape,
  `galleryPage.ts` the list and the stage, `exhibits.ts` the ordered list;
  `atomExhibits.ts`, `iconExhibits.ts` (+ `iconMeta.ts`), `tokenExhibit.ts`
  and `elementExhibits.ts` hold the exhibits. Layout: `styles/templates/_gallery.css`.

**Adding a component.** Add an `Exhibit` to the matching file: an `id`, the
`group` (the element's tier), a `title`, a `note`, the `tag` when it shows a
custom element, `backdrop: 'canvas'` for a toolbar that floats over the
simulator canvas, and `mount(stage)`, which may return a cleanup. A custom
element registered under `ts/ui/` without an exhibit fails
`tests/unit/gallery/gallery.test.ts`; `tests/e2e/gallery.spec.ts` then opens
the new exhibit in Chrome and fails on any error, failed request or empty stage.

---

## Usage Rules

1. **Never use raw hex/rgba values** — use `var(--color-*)` tokens from `tokens.css`
2. **Never use raw px for spacing, fonts, or radii** — use `var(--space-*)`,
   `var(--text-*)`, `var(--radius-*)` tokens
3. **Never link atom/molecule/organism files from a page** — they reach the
   page through `index.css`
4. **Add new CSS files to the correct tier** — atom for single elements, molecule
   for compound groups, organism for full panels, template for page layout
5. **Register a new atom, molecule or organism in `index.css`** — add
   `@import './<tier>/_name.css' layer(<tier>);` in the matching section
6. **Template CSS is page-specific** — the page links it; wrap its rules in
   `@layer templates { … }` after the layer-order statement
7. **Override with the layer, not with specificity** — see "Cascade layers"

---

## Reference notes

Detailed notes that used to live in `AGENTS.md`. `AGENTS.md` keeps the rule each one supports as one line; the reasoning, the names and the history are here.

### CSS Hierarchy (`styles/`)

```
styles/
  index.css               ← the shared entry: layered @imports of everything below except templates/ and pages/
  tokens.css              ← design tokens (CSS custom properties for colors, spacing, typography, radii, shadows)
  atoms/                  ← smallest reusable: _base.css (the `base` layer), _button.css, _label.css, _badge.css,
  │                          _key-indicator.css, _toolbar-btn.css, _icon.css, _tooltip.css, _page-error.css
  molecules/              ← compound groups: _stat-row.css, _toggle-row.css, _num-input-row.css, _btn-group.css,
  │                          _param-grid.css, _controls-group.css, _asset-picker.css, _collapsible.css,
  │                          _collapsible-toolbar.css, _view-toggles.css, _shortcuts-keys.css,
  │                          _tool-rail.css, _tool-menu.css, _tool-options.css, _phone-nav.css, _swap-views-btn.css,
  │                          _generation-progress.css, _preview-simulator.css
  organisms/              ← full feature panels: _toolbar-panel.css, _modals.css, _training-panel.css,
  │                          _traffic-panel.css, _store-panel.css, _human-training.css, _world-layers.css,
  │                          _world-editor-panel.css
  templates/              ← page layouts, linked by the page: _simulator-layout.css, _landing-page.css,
  │                          _race-layout.css, _world-editor.css, _gallery.css
  pages/                  ← _mobile.css, linked last by every page but the gallery
```

- **Never use raw hex/rgba values** — use `var(--color-*)` tokens from `tokens.css`
- **Never use raw px for spacing/fonts/radii** — use `var(--space-*)`, `var(--text-*)`, `var(--radius-*)` tokens
- Each HTML page links `/styles/index.css`, its template and `/styles/pages/_mobile.css`, in that order

### How the layering was checked

The move to cascade layers changes which rule wins wherever a lower tier had
the higher specificity, so it was verified by comparing, in Chrome, the
computed style of every element before and after, on a DOM snapshot of every
page and every gallery exhibit, at four widths, in the plain, hover, focus,
active, checked, hidden and disabled states and with every class named in the
CSS switched on. The harness was a one-off and is not in the repo; the visual
suite (`npm run test:visual`) is the standing check.

### Self-hosted fonts

Space Grotesk (weights 300–700) and JetBrains Mono (weights 400 and 700) are served from `assets/fonts/`: one variable `woff2` per family and subset (`latin`, `latin-ext`), 84 KB in all. `assets/fonts/README.md` lists the files, their licence (SIL OFL 1.1) and how to update them.

- **Rules.** The `@font-face` rules are at the top of `styles/tokens.css`, with `font-display: swap` and the `unicode-range` of each subset, so a browser fetches `latin-ext` only when a page uses such a character. Space Grotesk is declared as the range `300 700`. JetBrains Mono is declared as two fixed weights (400, 700) on the same file, because that is what the pages loaded before: a 500 still resolves to 400 and a 600 to 700.
- **Preload.** Every page has `<link rel="preload" href="/assets/fonts/space-grotesk-latin.woff2" as="font" type="font/woff2" crossorigin />`. Without it the font is found only after `index.css` and `tokens.css` have arrived. `crossorigin` is required even on the same origin, or the browser fetches the file twice. When adding a page, copy the tag from any existing page.
- **Not covered.** Characters outside `latin` and `latin-ext` (Cyrillic, Greek, Vietnamese — and Hebrew, which neither family has) fall back to the system font.
- **Checks.** `npm run check:repo` refuses a page that loads a stylesheet or font from another origin or lacks the preload, a `@font-face` outside `tokens.css`, a rule whose file is missing, and a font file no rule uses (`tests/unit/scripts/cssLayers.test.ts`). `tests/e2e/fonts.spec.ts` opens every page and asserts that no request leaves the origin, that the UI font is fetched once as a `woff2`, and that the face loads.
