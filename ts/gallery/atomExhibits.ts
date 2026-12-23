import { html } from '../ui/atoms/html.js';
import type { IconName } from '../ui/atoms/iconRegistry.js';
import type { Exhibit } from './exhibit.js';
import { addSample } from './sample.js';

const TOOLBAR_ICONS: IconName[] = [
  'graph',
  'inspect',
  'marking',
  'regenerate',
  'gear',
  'road',
];

/** Atoms that are plain CSS classes: static markup styled by `styles/atoms/`. */
export const ATOM_EXHIBITS: Exhibit[] = [
  {
    id: 'buttons',
    group: 'Atoms',
    title: 'Buttons',
    note: 'Every button variant. The last toolbar button shows the .active (selected) state.',
    mount(stage) {
      addSample(
        stage,
        html`
          <h3 class="gallery-section-title">Large action buttons (.btn-lg)</h3>
          <div class="gallery-column">
            <button class="btn-lg btn-primary">
              <app-icon name="play"></app-icon> Start
            </button>
            <button class="btn-lg">
              <app-icon name="save"></app-icon> Save
            </button>
            <button class="btn-lg btn-danger">
              <app-icon name="trash"></app-icon> Clear
            </button>
          </div>

          <h3 class="gallery-section-title">Small buttons (.btn-sm)</h3>
          <div class="gallery-column">
            <button class="btn-sm">Default</button>
            <button class="btn-sm btn-success-outline">
              <app-icon name="save"></app-icon> Save
            </button>
            <button class="btn-sm btn-warning-outline">
              <app-icon name="regenerate"></app-icon> Discard
            </button>
            <button class="btn-sm btn-danger-outline">
              <app-icon name="trash"></app-icon> Delete
            </button>
          </div>

          <h3 class="gallery-section-title">Toolbar buttons (.toolbar-btn)</h3>
          <div class="gallery-row gallery-icon-row">
            ${TOOLBAR_ICONS.map(
              (name) =>
                html`<button class="toolbar-btn">
                  <app-icon name="${name}"></app-icon>
                </button>`,
            )}
            <button class="toolbar-btn active">
              <app-icon name="graph"></app-icon>
            </button>
          </div>

          <h3 class="gallery-section-title">Number steppers (.num-btn)</h3>
          <div class="gallery-row">
            <button class="num-btn"><app-icon name="minus"></app-icon></button>
            <button class="num-btn"><app-icon name="plus"></app-icon></button>
          </div>

          <h3 class="gallery-section-title">
            Main action of the bottom bar (.race-panel-btn)
          </h3>
          <div class="gallery-row">
            <button class="race-panel-btn">
              <app-icon name="car"></app-icon> Load car(s)
            </button>
          </div>
        `,
      );
    },
  },
  {
    id: 'labels',
    group: 'Atoms',
    title: 'Labels and titles',
    note: 'Control labels, a panel section title with its status dot, and a toolbar group label.',
    mount(stage) {
      addSample(
        stage,
        html`
          <h3 class="gallery-section-title">Control label (.ctrl-label)</h3>
          <div class="gallery-column">
            <span class="ctrl-label">Max speed</span>
            <span class="ctrl-label"
              >Population
              <span class="ctrl-label secondary">optional</span></span
            >
          </div>

          <h3 class="gallery-section-title">Section title (.section-title)</h3>
          <div class="gallery-column">
            <div class="section-title">
              <span class="status-dot green"></span>
              <span>Storage</span>
            </div>
          </div>

          <h3 class="gallery-section-title">
            Controls group label (.controls-group-label)
          </h3>
          <span class="controls-group-label">Graph</span>
        `,
      );
    },
  },
  {
    id: 'badges',
    group: 'Atoms',
    title: 'Badges, chips and status dots',
    note: 'Status dots: idle, green (ok), orange (stale), red (error). Chips summarise a car config; the selected row names the active asset.',
    mount(stage) {
      addSample(
        stage,
        html`
          <h3 class="gallery-section-title">Status dots (.status-dot)</h3>
          <div class="gallery-row">
            <span class="status-dot"></span>
            <span class="status-dot green"></span>
            <span class="status-dot orange"></span>
            <span class="status-dot red"></span>
          </div>

          <h3 class="gallery-section-title">Config chips (.cfg-chip)</h3>
          <div class="gallery-row">
            <span class="cfg-chip">
              <span class="cfg-chip-emoji"
                ><app-icon name="car"></app-icon
              ></span>
              <span class="cfg-chip-value">4</span>
            </span>
            <span class="cfg-chip">
              <span class="cfg-chip-emoji"
                ><app-icon name="brain"></app-icon
              ></span>
              <span class="cfg-chip-value">6,6</span>
            </span>
          </div>

          <h3 class="gallery-section-title">Selected asset (.selected-*)</h3>
          <div class="selected-row">
            <span class="selected-tag"><app-icon name="globe"></app-icon></span>
            <span class="selected-name">Ashkelon OSM</span>
          </div>
        `,
      );
    },
  },
  {
    id: 'key-indicators',
    group: 'Atoms',
    title: 'Key indicators',
    note: 'Keyboard-shortcut chips driven by the KeyboardManager: default, .active (latched: L) and .flash (momentary: S).',
    mount(stage) {
      addSample(
        stage,
        html`
          <div class="gallery-row">
            <span class="key-indicator">V</span>
            <span class="key-indicator">G</span>
            <span class="key-indicator active">L</span>
            <span class="key-indicator flash">S</span>
            <span class="key-indicator">Ctrl</span>
            <span class="key-indicator">↑</span>
          </div>
        `,
      );
    },
  },
  {
    id: 'tooltip',
    group: 'Atoms',
    title: 'Tooltip',
    note: 'One .app-tooltip element on <body> is shared by every [data-tooltip] target, so a hint is never clipped by a scrolling panel. It shows after a short hover, or at once on keyboard focus; a native title attribute is adopted automatically.',
    mount(stage) {
      addSample(
        stage,
        html`
          <div class="gallery-row">
            <button class="btn-sm" data-tooltip="Runs the training simulation">
              Hover me
            </button>
            <button class="toolbar-btn" data-tooltip="Graph editor (G)">
              <app-icon name="graph"></app-icon>
            </button>
            <span
              class="key-indicator"
              data-tooltip="Toggle the network visualizer"
              tabindex="0"
              >V</span
            >
            <button
              class="btn-sm"
              title="Adopted from a native title attribute"
            >
              Native title
            </button>
          </div>
        `,
      );
    },
  },
];
