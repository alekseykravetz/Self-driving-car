import type { IconName } from '../atoms/iconRegistry.js';
import { menuRowContent } from '../molecules/menuRow.js';
import { panelTabHtml, SHEET_CLOSE_HTML } from '../molecules/sidePanelParts.js';

/**
 * An on/off property of a road: a whole row that can be clicked. `key` turns it
 * on while held, when drawing (see `setKeysShown`).
 */
function switchRow(
  id: string,
  icon: IconName,
  name: string,
  { checked = false, key = '' } = {},
): string {
  const keyHtml = key
    ? ` <kbd aria-hidden="true" data-tooltip="Hold ${key} while you draw">${key}</kbd>`
    : '';
  return `
        <label class="menu-row">
          ${menuRowContent(icon, name + keyHtml)}
          <input type="checkbox" class="menu-switch" id="${id}"${checked ? ' checked' : ''}>
        </label>`;
}

export const WORLD_EDITOR_PANEL_TEMPLATE = `
  <div class="wep-panel side-panel">
    <div class="panel-tabs">
      ${panelTabHtml('road', 'road', 'Road')}
      ${panelTabHtml('names', 'edit', 'Names')}
    </div>
${SHEET_CLOSE_HTML}

    <div class="panel-tab-body" data-tab-panel="road">
      <div class="wep-section" id="wepRoadTypeSection">
        <div class="section-title section-title-toggle" id="wepRoadTypeToggle">
          <span class="section-title-text">Road type</span>
          <span class="collapse-caret">▶</span>
        </div>
        <div class="wep-section-content">
          <select id="wepRoadType" class="wep-select" aria-label="Road type">
            <option value="">Default (Residential)</option>
          </select>
          <span id="wepAutoSetHint" class="wep-auto-hint">Auto-set: —</span>
        </div>
      </div>

      <div class="wep-section" id="wepPropertiesSection">
        <div class="section-title section-title-toggle" id="wepPropertiesToggle">
          <span class="section-title-text">Properties</span>
          <span class="collapse-caret">▶</span>
        </div>
        <div class="wep-section-content">
          <div class="ctrl">
            <label class="ctrl-label" for="wepLanes">Lanes</label>
            <div class="num-input-row">
              <button type="button" class="num-btn" id="wepLanesDec" aria-label="Fewer lanes"><app-icon name="minus"></app-icon></button>
              <input type="number" id="wepLanes" value="2" min="1" max="8" step="1">
              <button type="button" class="num-btn" id="wepLanesInc" aria-label="More lanes"><app-icon name="plus"></app-icon></button>
            </div>
          </div>
          <div class="ctrl">
            <label class="ctrl-label" for="wepMaxSpeed">Max speed</label>
            <div class="num-input-row">
              <button type="button" class="num-btn wep-clear-btn" id="wepMaxSpeedClear" title="Clear max speed (unset)" aria-label="Clear max speed"><app-icon name="close"></app-icon></button>
              <button type="button" class="num-btn" id="wepMaxSpeedDec" aria-label="Slower"><app-icon name="minus"></app-icon></button>
              <input type="number" id="wepMaxSpeed" min="0" step="any" placeholder="km/h">
              <button type="button" class="num-btn" id="wepMaxSpeedInc" aria-label="Faster"><app-icon name="plus"></app-icon></button>
            </div>
          </div>
          ${switchRow('wepOneWay', 'road', 'One-way', { key: 'O' })}
          ${switchRow('wepSeparated', 'dash', 'Hard separation', { key: 'H' })}
          ${switchRow('wepBridge', 'corridor', 'Bridge')}
          ${switchRow('wepLaneMarkings', 'marking', 'Lane markings', { checked: true })}
          ${switchRow('wepParkingLeft', 'parking', 'Parking on the left')}
          ${switchRow('wepParkingRight', 'parking', 'Parking on the right')}
        </div>
      </div>

      <!-- O and H are the switches above; T is in <tool-options>. -->
      <div class="wep-section" id="wepPathToolsSection" hidden>
        <div class="section-title section-title-toggle" id="wepPathToolsToggle">
          <span class="section-title-text">Path Tools</span>
          <span class="collapse-caret">▶</span>
        </div>
        <div class="wep-section-content">
          <div class="wep-key-indicators">
            <span class="key-indicator clickable" id="wepKeyO" data-tooltip="O — One-way road mode">O</span>
            <span class="key-indicator clickable" id="wepKeyH" data-tooltip="H — Hard-separation road mode">H</span>
            <span class="key-indicator clickable" id="wepKeyT" data-tooltip="T — Tunnel (open-ended) corridor mode">T</span>
          </div>
        </div>
      </div>
    </div>

    <div class="panel-tab-body" data-tab-panel="names">
        <div class="ctrl">
          <label class="ctrl-label" for="wepName">Name</label>
          <input type="text" id="wepName" placeholder="Street name">
        </div>
        <div class="ctrl">
          <label class="ctrl-label" for="wepRef">Road number</label>
          <input type="text" id="wepRef" placeholder="Road ref (e.g. A1)">
        </div>
        <div class="wep-subsection" id="wepLocalizedNamesSection">
          <div class="section-title section-title-toggle" id="wepLocalizedNamesToggle">
            <span class="section-title-text">Localized names</span>
            <span class="collapse-caret">▶</span>
          </div>
          <div class="wep-subsection-content">
        <div class="ctrl">
          <label class="ctrl-label" for="wepNameEn">English</label>
          <input type="text" id="wepNameEn" placeholder="name:en">
        </div>
        <div class="ctrl">
          <label class="ctrl-label" for="wepNameHe">Hebrew</label>
          <input type="text" id="wepNameHe" placeholder="name:he">
        </div>
        <div class="ctrl">
          <label class="ctrl-label" for="wepNameAr">Arabic</label>
          <input type="text" id="wepNameAr" placeholder="name:ar">
        </div>
        <div class="ctrl">
          <label class="ctrl-label" for="wepNameRu">Russian</label>
          <input type="text" id="wepNameRu" placeholder="name:ru">
        </div>
          </div>
        </div>
        <div class="ctrl">
          <label class="ctrl-label" for="wepSignageLang">Names on the map</label>
          <select id="wepSignageLang" class="wep-select">
            <option value="native">Native</option>
            <option value="en">English</option>
            <option value="he">Hebrew</option>
            <option value="ar">Arabic</option>
            <option value="ru">Russian</option>
          </select>
        </div>
    </div>
  </div>
`;
