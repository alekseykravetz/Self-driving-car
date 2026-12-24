import { numInputRowHtml } from '../molecules/numInputRow.js';
import {
  SHEET_CLOSE_HTML,
  panelSwitchHtml,
  panelTabHtml,
  statCellHtml,
} from '../molecules/sidePanelParts.js';

export const TRAFFIC_PANEL_TEMPLATE = `
<!-- ── Statistics ──────────────────────────────────── -->
<div class="stat-grid stat-grid--long">
  ${statCellHtml('car', 'On the road', 'trafficCount', '0 cars', { className: 'stat-cell--alive' })}
  ${statCellHtml('dash', 'Speed', 'trafficSelectedSpeed', '—', { title: 'Speed of the selected car' })}
  ${statCellHtml('road', 'Distance', 'trafficSelectedDistance', '—', { title: 'Distance the selected car has travelled' })}
</div>

<div class="panel-tabs">
  ${panelTabHtml('spawn', 'plus', 'Spawn')}
  ${panelTabHtml('cars', 'car', 'Cars')}
  ${panelTabHtml('brain', 'brain', 'Brain')}
</div>
${SHEET_CLOSE_HTML}

<!-- ── Spawn: how many, and how ────────────────────── -->
<section class="panel-tab-body" data-tab-panel="spawn">
  ${numInputRowHtml({ id: 'trafficSpawnCount', label: 'How many', icon: 'car', value: 1000, min: 1, max: 20000, step: 100, title: 'Number of cars to spawn' })}
  <div class="panel-actions-row traffic-presets">
    <button
      type="button"
      id="trafficSpawn1kBtn"
      class="btn-sm"
      title="Spawn 1,000 cars at random road positions"
    >
      Add 1,000
    </button>
    <button
      type="button"
      id="trafficSpawn2kBtn"
      class="btn-sm"
      title="Spawn 2,000 cars at random road positions"
    >
      Add 2,000
    </button>
  </div>
  ${panelSwitchHtml('trafficReverseSwitch', 'restart', 'Turn new cars around', 'Key R. For cars you place by hand')}
  ${panelSwitchHtml('trafficGreenSwitch', 'traffic-light', 'All lights green', 'Key G')}
  <p class="panel-hint">You can also click a road to place one car.</p>
</section>

<!-- ── Cars: every car on the road ─────────────────── -->
<section class="panel-tab-body" data-tab-panel="cars">
  <div class="traffic-list-tools">
    <input
      type="text"
      id="trafficCarSearch"
      class="traffic-car-search"
      placeholder="Find car by name…"
      title="Filter the list below by car name"
    />
    <button
      type="button"
      id="trafficUnselectBtn"
      class="btn-sm"
      title="Stop following the selected car"
    >
      <app-icon name="pointer"></app-icon> Unselect
    </button>
  </div>
  <div id="trafficCarsList" class="traffic-cars-list"></div>
  <div id="trafficCarsEmpty" class="traffic-empty">
    No cars yet. Pick a car at the top left, then click a road or use the
    button below.
  </div>
</section>

<!-- ── Brain: the network canvas of the page ───────── -->
<section class="panel-tab-body panel-tab-body--canvas" data-tab-panel="brain">
  <div class="brain-slot" data-slot-name="brain"></div>
</section>

<!-- ── Actions ─────────────────────────────────────── -->
<div class="panel-actions">
  <button
    type="button"
    id="trafficSpawnCustomBtn"
    class="btn-lg btn-primary"
    title="Spawn this many cars at random road positions"
  >
    <app-icon name="car"></app-icon> <span id="trafficSpawnLabel"></span>
  </button>
  <div class="panel-actions-row">
    <button
      type="button"
      id="trafficClearBtn"
      class="btn-sm btn-danger-outline"
      title="Remove all cars from the road"
    >
      <app-icon name="trash"></app-icon> Clear all
    </button>
    <button
      type="button"
      id="trafficDeleteDamagedBtn"
      class="btn-sm"
      title="Remove all crashed cars"
    >
      <app-icon name="crash"></app-icon> Delete crashed
    </button>
  </div>
</div>
`;
