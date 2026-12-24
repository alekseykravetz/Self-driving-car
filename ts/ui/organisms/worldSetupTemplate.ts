import type { IconName } from '../atoms/iconRegistry.js';
import { menuRowContent } from '../molecules/menuRow.js';
import { numInputRowHtml } from '../molecules/numInputRow.js';

/** The rail, top to bottom: one button and one menu each. */
const MENUS: { menu: string; icon: IconName; label: string; body: string }[] = [
  {
    menu: 'follow',
    icon: 'trophy',
    label: 'Follow',
    body: `
      <div class="controls-separator" data-group="tracking-sep"></div>
      <div class="controls-group" data-group="tracking">
        <button type="button" id="trackModeBest" class="menu-row active" data-mark="radio">
          ${menuRowContent('trophy', 'Best car', 'The view follows the leading car')}
        </button>
        <button type="button" id="trackModeKeys" class="menu-row" data-mark="radio">
          ${menuRowContent('gamepad', 'My car', 'The car you drive with the keys')}
        </button>
        <button type="button" id="trackModeNone" class="menu-row" data-mark="radio">
          ${menuRowContent('hand', 'Nothing', 'Drag the map freely')}
        </button>
      </div>`,
  },
  {
    menu: 'borders',
    icon: 'shield',
    label: 'Borders',
    body: `
      <div class="controls-separator" data-group="borders-sep"></div>
      <div class="controls-group" data-group="borders">
        <button type="button" id="borderModeDamage" class="menu-row active" data-mark="radio">
          ${menuRowContent('skull', 'Damage', 'A car that hits a border stops')}
        </button>
        <button type="button" id="borderModeCollision" class="menu-row" data-mark="radio">
          ${menuRowContent('shield', 'Collision', 'A car bounces back and drives on')}
        </button>
        <button type="button" id="borderModeNone" class="menu-row" data-mark="radio">
          ${menuRowContent('shield-off', 'No borders', 'Cars drive through borders')}
        </button>
      </div>`,
  },
  {
    menu: 'layers',
    icon: 'map',
    label: 'Layers',
    body: '<div data-slot-name="layers"></div>',
  },
  {
    menu: 'view',
    icon: 'video',
    label: 'View',
    body: '<div data-slot-name="view"></div>',
  },
  {
    menu: 'keys',
    icon: 'keyboard',
    label: 'Keys',
    body: '<div data-slot-name="keys"></div>',
  },
  {
    menu: 'settings',
    icon: 'gear',
    label: 'Settings',
    body: `
      <div class="controls-separator" data-group="viewport-sep"></div>
      <div class="controls-group" data-group="viewport">
        <span class="controls-group-label">Scrolling</span>
        <button type="button" id="viewportModeMouse" class="menu-row active" data-mark="radio">
          ${menuRowContent('mouse', 'Mouse', 'Wheel zooms')}
        </button>
        <button type="button" id="viewportModeTouchpad" class="menu-row" data-mark="radio">
          ${menuRowContent('pointer', 'Touchpad', 'Two fingers pan, Ctrl zooms')}
        </button>
      </div>
      <div class="controls-separator" data-group="performance-sep"></div>
      <div class="controls-group" data-group="performance">
        <span class="controls-group-label">Performance</span>
        ${numInputRowHtml({
          id: 'settingRenderInterval',
          label: 'Draw every N frames',
          min: 1,
          max: 60,
          step: 1,
          value: 1,
          title:
            'Higher = fewer redraws = a faster simulation with choppier visuals. Physics always runs at full rate.',
        })}
      </div>
      <div class="controls-separator" data-group="freeze-sep" style="display: none"></div>
      <div class="controls-group" data-group="freeze" style="display: none">
        <span class="controls-group-label">Idle cars</span>
        <label class="menu-row">
          ${menuRowContent('frozen', 'Freeze far cars', 'They wait, and use no computing')}
          <input type="checkbox" id="settingFreeze" class="menu-switch" />
        </label>
        <div data-freeze-range hidden>
          ${numInputRowHtml({
            id: 'settingIdleRange',
            label: 'Distance from best',
            min: 200,
            max: 20000,
            step: 200,
            value: 1000,
            title:
              'Cars farther than this from the best car are frozen, in world pixels (14 to a metre)',
          })}
        </div>
      </div>
      <div class="controls-separator" data-group="debug-sep"></div>
      <div class="controls-group" data-group="debug">
        <span class="controls-group-label">Advanced</span>
        <label class="menu-row">
          ${menuRowContent('inspect', 'Camera debug overlay')}
          <input type="checkbox" id="showCameraDebug" class="menu-switch" />
        </label>
      </div>`,
  },
];

const railButton = ({ menu, icon, label }: (typeof MENUS)[number]): string => `
      <button type="button" class="rail-btn" data-menu="${menu}" aria-controls="toolMenu-${menu}" aria-expanded="false">
        <app-icon name="${icon}"></app-icon>
        <span>${label}</span>
      </button>`;

const toolMenu = ({ menu, label, body }: (typeof MENUS)[number]): string => `
    <section class="tool-menu" id="toolMenu-${menu}" data-menu="${menu}" aria-label="${label}" hidden>
      <header class="tool-menu-header">
        <button type="button" class="tool-menu-back">&larr; All tools</button>
        <h2 class="tool-menu-title">${label}</h2>
        <button type="button" class="tool-menu-close" aria-label="Close ${label}">
          <app-icon name="close"></app-icon>
        </button>
      </header>
      <div class="tool-menu-body">${body}</div>
    </section>`;

export const WORLD_SETUP_TEMPLATE = `
    <div class="setup-top-row">
      <div class="asset-picker" data-group="world" data-picker="world">
        <button type="button" id="loadWorldBtn" class="picker-btn" aria-haspopup="true" data-tooltip="Load / select world">
          <app-icon name="globe"></app-icon>
          <span id="selectedWorldName" class="picker-btn-name" data-group="selected" data-selected-row="world">—</span>
        </button>
        <div id="worldPicker" class="asset-popover" hidden>
          <button type="button" id="openOsmPanelBtn" class="asset-load-btn world-editor-action" style="display: none">
            <app-icon name="osm-import"></app-icon> Import from OpenStreetMap
          </button>
          <label for="loadWorldInput" class="file-input-label asset-load-btn">
            <app-icon name="folder"></app-icon> Load from file
            <input type="file" id="loadWorldInput" accept=".world" />
          </label>
          <div id="worldPickerList" class="asset-list"></div>
        </div>
      </div>

      <div class="asset-picker" data-group="car" data-picker="car">
        <button type="button" id="loadCarBtn" class="picker-btn" aria-haspopup="true" data-tooltip="Load / select car(s)">
          <app-icon name="car"></app-icon>
          <span id="selectedCarNames" class="picker-btn-name" data-group="selected" data-selected-row="car">—</span>
        </button>
        <div id="carPicker" class="asset-popover" hidden>
          <label for="loadCarInput" class="file-input-label asset-load-btn">
            <app-icon name="folder"></app-icon> Load car(s) from file
            <input type="file" id="loadCarInput" accept=".car,.json" multiple />
          </label>
          <div id="carPickerList" class="asset-list"></div>
        </div>
      </div>

      <div class="controls-separator" data-group="selected-sep"></div>
      <div class="controls-separator world-editor-action" data-group="storage-sep" style="display: none"></div>
      <div class="storage-actions world-editor-action" data-group="storage" style="display: none">
        <button type="button" id="saveBtn" class="storage-btn storage-btn--save" data-tooltip="Save world to file and localStorage">
          <app-icon name="save"></app-icon> Save world
        </button>
        <button type="button" id="disposeBtn" class="storage-btn storage-btn--clear" data-tooltip="Reset all graph points and segments">
          <app-icon name="trash"></app-icon> Clear
        </button>
      </div>
    </div>

    <nav class="tool-rail" aria-label="Tools">
      <div class="tool-rail-header">
        <h2 class="tool-menu-title">Tools</h2>
        <button type="button" class="tool-menu-close" aria-label="Close the tools">
          <app-icon name="close"></app-icon>
        </button>
      </div>${MENUS.map(railButton).join('')}
    </nav>
${MENUS.map(toolMenu).join('')}

    <div class="playback-bar">
      <div class="playback-slot" data-slot-name="playback"></div>
      <div id="bestTrackingCarPicker" class="tracking-car-picker" hidden>
        <button id="bestTrackingCarPrev" class="num-btn" type="button" aria-label="Track previous best car">
          &larr;
        </button>
        <app-icon name="trophy"></app-icon>
        <span id="bestTrackingCarLabel" class="tracking-car-label">&mdash;</span>
        <button id="bestTrackingCarNext" class="num-btn" type="button" aria-label="Track next best car">
          &rarr;
        </button>
      </div>
      <button type="button" id="quickActionBtn" class="bar-btn bar-btn--primary" hidden>
        <app-icon></app-icon>
        <span></span>
      </button>
      <button type="button" id="hideControlsBtn" class="bar-btn" aria-pressed="false" hidden><span class="bar-btn-verb">Hide</span><span class="bar-btn-more"> controls</span></button>
    </div>
`;
