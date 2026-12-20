import { carConfigFieldsHtml } from '../molecules/carConfigForm.js';
import { numInputRowHtml } from '../molecules/numInputRow.js';

export const TRAINING_PANEL_TEMPLATE = `
<!-- ── Storage ─────────────────────────────────────── -->
<div class="panel-section">
  <div class="section-title">
    <span class="status-dot" id="dot-storage"></span>
    <span>Storage</span>
  </div>
  <div class="btn-row">
    <button
      id="saveBtn"
      class="btn-sm btn-success-outline"
      title="Save pool to localStorage and download .car files"
    >
      <app-icon name="save"></app-icon> Save
    </button>
    <button
      id="discardBtn"
      class="btn-sm btn-danger-outline"
      title="Delete saved brain from localStorage"
    >
      <app-icon name="trash"></app-icon> Clear
    </button>
  </div>
</div>

<!-- ── Stats ───────────────────────────────────────── -->
<div class="panel-section">
  <div class="section-title">Statistics</div>
  <div id="statsPanel">
    <div class="stat-row">
      <span class="stat-emoji"><app-icon name="dna"></app-icon></span>
      <span class="stat-label">Gen</span>
      <span class="stat-value" id="stat-gen">0</span>
    </div>
    <div class="stat-row">
      <span class="stat-emoji"><app-icon name="road"></app-icon></span>
      <span class="stat-label">Dist</span>
      <span class="stat-value" id="stat-dist">0</span>
    </div>
    <div class="stat-row">
      <span class="stat-emoji"><app-icon name="dash"></app-icon></span>
      <span class="stat-label">Speed</span>
      <span class="stat-value" id="stat-speed">0 km/h</span>
    </div>
    <div class="stat-row">
      <span class="stat-emoji"><app-icon name="alive"></app-icon></span>
      <span class="stat-label">Alive</span>
      <span class="stat-value" id="stat-alive">0</span>
    </div>
    <div class="stat-row">
      <span class="stat-emoji"><app-icon name="skull"></app-icon></span>
      <span class="stat-label">Dead</span>
      <span class="stat-value" id="stat-dead">0</span>
    </div>
    <div class="stat-row stat-row-toggle" id="stat-frozen-row" title="Click to toggle idle (freeze far cars)">
      <span class="stat-emoji"><app-icon name="frozen"></app-icon></span>
      <span class="stat-label">Idle</span>
      <span class="stat-value" id="stat-frozen">0</span>
    </div>
    <div class="idle-range-wrap" id="idleRangeWrap" title="Cars farther than this distance from the best car are frozen (idle) to save performance">
      ${numInputRowHtml({ id: 'idleRange', small: true, value: 1000, min: 200, max: 20000, step: 200, title: 'Cars farther than this distance from the best car are frozen (idle) to save performance' })}
    </div>
  </div>
</div>

<!-- ── Car Config (collapsible) ────────────────────── -->
<div class="panel-section car-config-section collapsed" id="carConfigSection">
  <div class="section-title section-title-toggle car-config-toggle" id="carConfigToggle" title="Click to expand / collapse car configuration">
    <span class="status-dot" id="dot-car-config"></span>
    <span>Car Config</span>
    <span class="cfg-collapse-btn">▾</span>
  </div>
  <div class="car-config-summary" id="carConfigSummary"></div>
  <div class="car-config-grid">
    ${carConfigFieldsHtml({ prefix: 'car', layout: 'panel' })}
  </div>
</div>

<!-- ── Parameters ──────────────────────────────────── -->
<div class="panel-section">
  <div class="section-title">Training Params</div>
  <div class="param-grid">
    ${numInputRowHtml({ id: 'carCount', label: 'Cars', value: 500, min: 0, max: 5000, step: 500, title: 'Number of AI cars in the population' })}
    ${numInputRowHtml({ id: 'threshold', label: 'Mutation', value: 0.2, min: 0.001, max: 1, step: 0.05, title: 'Mutation amount applied each generation' })}
    ${numInputRowHtml({ id: 'poolCount', label: 'Pool', value: 1, min: 1, max: 20, step: 1, title: 'Number of top cars kept in the best pool' })}
  </div>
</div>

<!-- ── Simulation Controls ─────────────────────────── -->
<div class="panel-section">
  <div class="section-title">Simulation</div>
  <div class="btn-group-large">
    <button
      id="nextGenBtn"
      class="btn-lg btn-primary"
      title="Start next generation (keeps best brains)"
    >
      <app-icon name="dna"></app-icon> Next Gen
    </button>
    <button
      id="newTrainingBtn"
      class="btn-lg btn-danger"
      title="Start fresh training (no brains carried over)"
    >
      <app-icon name="restart"></app-icon> New Training
    </button>
  </div>
</div>

<!-- ── Pool Statistics ──────────────────────────────── -->
<div class="panel-section">
  <div class="section-title">
    <span class="status-dot" id="dot-pool"></span>
    <span>Pool</span>
  </div>
  <div id="poolStatsPanel">
    <table class="pool-table">
      <thead>
        <tr>
          <th>#</th>
          <th>Name</th>
          <th>Speed</th>
          <th>Fitness</th>
        </tr>
      </thead>
      <tbody id="poolTableBody">
      </tbody>
    </table>
  </div>
</div>
`;
