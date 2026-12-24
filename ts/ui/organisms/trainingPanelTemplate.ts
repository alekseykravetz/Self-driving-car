import { carConfigFieldsHtml } from '../molecules/carConfigForm.js';
import { numInputRowHtml } from '../molecules/numInputRow.js';
import {
  SHEET_CLOSE_HTML,
  carPendingHtml,
  panelTabHtml,
  statCellHtml,
} from '../molecules/sidePanelParts.js';

const IDLE_TITLE =
  'Cars farther than this distance from the best car are frozen (idle) to save performance';

export const TRAINING_PANEL_TEMPLATE = `
<!-- ── Statistics ──────────────────────────────────── -->
<div id="statsPanel" class="stat-grid">
  ${statCellHtml('dna', 'Generation', 'stat-gen', '0')}
  ${statCellHtml('alive', 'Alive', 'stat-alive', '0', { className: 'stat-cell--alive' })}
  ${statCellHtml('skull', 'Dead', 'stat-dead', '0')}
  <button type="button" class="stat-cell stat-cell--toggle" id="stat-frozen-row" title="Freeze the cars far behind the best one: click to switch on or off">
    <app-icon name="frozen"></app-icon>
    <span class="stat-cell-label">Idle</span>
    <span class="stat-cell-value stat-cell-off">Off</span>
    <span class="stat-cell-value" id="stat-frozen">0</span>
  </button>
  ${statCellHtml('road', 'Best', 'stat-dist', '0')}
  ${statCellHtml('dash', 'Speed', 'stat-speed', '0 km/h')}
</div>
<!-- Set in the Settings menu; this field holds the value. -->
<div class="idle-range-wrap" id="idleRangeWrap" title="${IDLE_TITLE}">
  ${numInputRowHtml({ id: 'idleRange', small: true, value: 1000, min: 200, max: 20000, step: 200, title: IDLE_TITLE })}
</div>

<div class="panel-tabs">
  ${panelTabHtml('train', 'graduation', 'Train', 'pool')}
  ${panelTabHtml('brain', 'brain', 'Brain')}
  ${panelTabHtml('car', 'car', 'Car', 'car-config')}
</div>
${SHEET_CLOSE_HTML}

<!-- ── Train: parameters and pool ──────────────────── -->
<section class="panel-tab-body" data-tab-panel="train">
  <div class="param-grid">
    ${numInputRowHtml({ id: 'carCount', label: 'Cars', icon: 'car', value: 500, min: 0, max: 5000, step: 500, title: 'Number of AI cars in the population' })}
    ${numInputRowHtml({ id: 'threshold', label: 'Mutation', icon: 'dna', value: 0.2, min: 0.001, max: 1, step: 0.05, title: 'Mutation amount applied each generation' })}
    ${numInputRowHtml({ id: 'poolCount', label: 'Pool size', icon: 'package', value: 1, min: 1, max: 20, step: 1, title: 'Number of top cars kept in the best pool' })}
  </div>

  <div class="panel-heading">
    <span class="panel-heading-name">Best pool</span>
    <span class="status-dot" id="dot-pool"></span>
    <span class="status-text" id="text-pool">Not saved</span>
  </div>
  <div id="poolStatsPanel">
    <table class="pool-table">
      <thead>
        <tr>
          <th>#</th>
          <th>Car</th>
          <th>Speed</th>
          <th>Fitness</th>
        </tr>
      </thead>
      <tbody id="poolTableBody">
      </tbody>
    </table>
  </div>
  <p class="panel-hint">Click cars to pick them: they are also downloaded when you save.</p>
</section>

<!-- ── Brain: the network canvas of the page ───────── -->
<section class="panel-tab-body panel-tab-body--canvas" data-tab-panel="brain">
  <div class="brain-slot" data-slot-name="brain"></div>
</section>

<!-- ── Car: the car form, always open here ─────────── -->
<section class="panel-tab-body panel-tab-body--car" data-tab-panel="car">
  ${carPendingHtml('Restart with this car', 'Start again from generation 0 with this car')}
  <div class="car-config-section" id="carConfigSection">
    <div class="panel-heading" id="carConfigToggle">
      <span class="panel-heading-name">Car setup</span>
      <span class="status-dot" id="dot-car-config"></span>
      <span class="status-text" id="text-car-config">Nothing saved</span>
    </div>
    <div class="car-config-summary" id="carConfigSummary"></div>
    <div class="car-config-grid">
      ${carConfigFieldsHtml({ prefix: 'car', layout: 'panel' })}
    </div>
  </div>
</section>

<!-- ── Actions ─────────────────────────────────────── -->
<div class="panel-actions">
  <button
    type="button"
    id="nextGenBtn"
    class="btn-lg btn-primary"
    title="Start next generation (keeps best brains)"
  >
    <app-icon name="dna"></app-icon> Next generation
  </button>
  <div class="panel-actions-saved">
    <span class="status-dot" id="dot-storage"></span>
    <span class="status-text" id="text-storage">No saved cars</span>
  </div>
  <div class="panel-actions-row">
    <button
      type="button"
      id="saveBtn"
      class="btn-sm"
      title="Save the pool in this browser and download the picked cars"
    >
      <app-icon name="save"></app-icon> Save
    </button>
    <button
      type="button"
      id="discardBtn"
      class="btn-sm"
      title="Delete the saved pool from this browser"
    >
      <app-icon name="trash"></app-icon> Clear
    </button>
    <button
      type="button"
      id="newTrainingBtn"
      class="btn-sm btn-danger-outline"
      title="Start fresh training (no brains carried over)"
    >
      <app-icon name="restart"></app-icon> New training
    </button>
  </div>
</div>

<!-- ── Only while the panel is the floating pool card ─ -->
<div class="pool-card-footer">
  <span class="pool-card-handle" aria-hidden="true" title="Drag to resize"></span>
  <button type="button" id="poolCardSizeBtn" class="pool-card-size">Larger</button>
</div>
`;
