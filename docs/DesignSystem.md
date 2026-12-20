# Design System & CSS Architecture

The project uses an **Atomic Design** (Brad Frost) methodology for CSS, structured
as a layered design system with design tokens at the foundation.

---

## Overview

```
styles/
  tokens.css              ← Design tokens (CSS custom properties)
  index.css               ← Shared entry: imports tokens + atoms + molecules + common organisms
  atoms/                  ← Smallest reusable styles
  molecules/              ← Compound groups
  organisms/              ← Full feature panels
  templates/              ← Page-level layouts
  pages/                  ← Page-specific overrides
  simulator.css           ← Simulator page entry (training, traffic, human-training)
  landing.css             ← Landing page entry (index.html)
  race.css                ← Race page entry
  world.css               ← World editor page entry
  gallery.css             ← Component gallery page entry
```

Each page HTML loads a page-specific entry CSS (e.g. `/styles/simulator.css`),
which `@import`s `index.css` (the shared core) plus its template. No page
loads raw atom/molecule files individually — the import chain is always
`page.css → index.css → tokens + atoms + molecules + organisms + pages`.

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

All three font families are loaded from Google Fonts CDN via a `<link>` in each
HTML page. This ensures identical rendering across macOS, Linux, and CI — without
the CDN link, pages fall back to system fonts which differ per platform.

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

---

## Atoms (`styles/atoms/`)

Smallest reusable styles — single-element rules and base resets.

| File                 | Scope                                                                                           |
| -------------------- | ----------------------------------------------------------------------------------------------- |
| `_base.css`          | Global reset, body, scrollbar, label, button, file-input defaults                               |
| `_button.css`        | Button base styles (`.btn`, `.btn-icon`, `.btn-*`)                                              |
| `_input.css`         | Input field styles (`input[type=number]`, `.input`, `.input-number`)                            |
| `_label.css`         | Label styles (`.label`, `.label-*`)                                                             |
| `_badge.css`         | Status badge / indicator dot styles                                                             |
| `_key-indicator.css` | Keyboard shortcut indicator caps                                                                |
| `_toolbar-btn.css`   | Toolbar-specific button sizing and appearance                                                   |
| `_icon.css`          | `<app-icon>` sizing, colour, and idle/hover SVG animations                                      |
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

| File                       | Components / Usage                                                                                                                  |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `_stat-row.css`            | Label + value rows (training panel stats)                                                                                           |
| `_toggle-row.css`          | Label + toggle switch rows                                                                                                          |
| `_num-input-row.css`       | Label + number input rows (parameter editors)                                                                                       |
| `_btn-group.css`           | Button groups (radio-style toolbar groups, mode selectors)                                                                          |
| `_param-grid.css`          | Grid layout for parameter columns                                                                                                   |
| `_controls-group.css`      | Control group wrappers (border/tracking mode groups + best-car picker)                                                              |
| `_asset-picker.css`        | World/car asset picker popovers                                                                                                     |
| `_collapsible.css`         | Collapsible section (`.collapsible-header`, `.collapsible-body`)                                                                    |
| `_collapsible-toolbar.css` | Collapse button / body wrapper / collapsed summary injected by `makeToolbarCollapsible()` (`ts/ui/molecules/collapsibleToolbar.ts`) |
| `_view-toggles.css`        | Viewport mode toggles (mouse vs touchpad)                                                                                           |
| `_shortcuts-keys.css`      | Shortcut key cap display (keyboard toolbar)                                                                                         |
| `_world-layers-keys.css`   | World layer visibility key indicators                                                                                               |
| `_generation-progress.css` | `<generation-progress>` — full-screen progress overlay for OSM import / Regenerate items                                            |

---

## Organisms (`styles/organisms/`)

Full feature panel styles — complex compositions with their own layout and state.

| File                      | Tag / Component                                            |
| ------------------------- | ---------------------------------------------------------- |
| `_toolbar-panel.css`      | `<world-setup>` — the shared floating toolbar              |
| `_modals.css`             | `<training-init-modal>`, `<human-training-config-modal>`   |
| `_training-panel.css`     | `<training-panel>` — full training UI                      |
| `_traffic-panel.css`      | `<traffic-panel>` — Live Traffic Jam stats panel           |
| `_store-panel.css`        | `<store-panel>` — landing page asset viewer                |
| `_human-training.css`     | `<human-training-panel>` — human backprop panel            |
| `_world-layers.css`       | `<world-layers-toolbar>` — layer visibility controls       |
| `_world-editor-panel.css` | `<world-editor-panel>` — road-type / metadata brush panel  |
| `_preview-simulator.css`  | `<preview-simulator>` — landing-page live-preview showcase |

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

| File          | Scope                                     |
| ------------- | ----------------------------------------- |
| `_mobile.css` | Mobile-responsive overrides for all pages |

---

## Page Entry Points

Each page loads a single entry CSS that imports the shared core plus its template:

| Entry CSS       | Page(s)                       | Imports                                                                |
| --------------- | ----------------------------- | ---------------------------------------------------------------------- |
| `simulator.css` | simulator.html, traffic.html, | `index.css` + `_simulator-layout.css`                                  |
|                 | human-training.html           |                                                                        |
| `landing.css`   | index.html                    | `index.css` + landing template, preview organism, and mobile overrides |
| `race.css`      | race.html                     | `index.css` + `_race-layout.css`                                       |
| `world.css`     | world.html                    | `index.css` + `_world-editor.css`                                      |
| `gallery.css`   | gallery.html                  | `index.css` + preview molecule + `_gallery.css`                        |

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
3. **Never import atom/molecule files directly** — always go through `index.css`
4. **Add new CSS files to the correct layer** — atom for single elements, molecule
   for compound groups, organism for full panels, template for page layout,
   pages for page-specific overrides
5. **Register new CSS files in `index.css`** — add the `@import` in the
   appropriate section so all pages pick it up
6. **Template CSS is page-specific** — only import it from the page entry, not
   from `index.css`

---

## Reference notes

Detailed notes that used to live in `AGENTS.md`. `AGENTS.md` keeps the rule each one supports as one line; the reasoning, the names and the history are here.

### CSS Hierarchy (`styles/`)

```
styles/
  index.css              ← page-specific entry point (e.g. simulator.css @import 'index.css')
  tokens.css              ← design tokens (CSS custom properties for colors, spacing, typography, radii, shadows)
  atoms/                  ← smallest reusable: _base.css, _button.css, _input.css, _label.css, _badge.css,
  │                          _key-indicator.css, _toolbar-btn.css, _icon.css, _tooltip.css, _page-error.css
  molecules/              ← compound groups: _stat-row.css, _toggle-row.css, _num-input-row.css, _btn-group.css,
  │                          _param-grid.css, _controls-group.css, _asset-picker.css, _collapsible.css,
  │                          _collapsible-toolbar.css, _view-toggles.css, _shortcuts-keys.css,
  │                          _world-layers-keys.css, _generation-progress.css, _preview-simulator.css
  organisms/              ← full feature panels: _toolbar-panel.css, _modals.css, _training-panel.css,
  │                          _traffic-panel.css, _store-panel.css, _human-training.css, _world-layers.css,
  │                          _world-editor-panel.css
  templates/              ← page layouts: _simulator-layout.css, _landing-page.css, _race-layout.css, _world-editor.css
  pages/                  ← page-specific overrides: _mobile.css
  simulator.css           ← simulator entry (training, traffic, human-training)
  landing.css             ← landing page entry (index.html)
  race.css                ← race page entry
  world.css               ← world editor entry
```

- **Never use raw hex/rgba values** — use `var(--color-*)` tokens from `tokens.css`
- **Never use raw px for spacing/fonts/radii** — use `var(--space-*)`, `var(--text-*)`, `var(--radius-*)` tokens
- Each HTML page loads its page-specific CSS entry (`/styles/simulator.css`, `/styles/landing.css`, etc.)

### Google Fonts CDN required for font rendering

all six HTML pages must include a `<link>` to `fonts.googleapis.com` loading Space Grotesk (weights 300–700) and JetBrains Mono (weights 400, 700). Without this link, pages fall back to system fonts (Arial/Courier New) which render differently on macOS vs Linux, breaking cross-platform visual tests. When adding a new HTML page, copy the `<link>` from any existing simulator page.
