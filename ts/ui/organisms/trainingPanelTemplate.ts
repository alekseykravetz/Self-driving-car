import type { IconName } from '../atoms/iconRegistry.js';
import { carConfigFieldsHtml } from '../molecules/carConfigForm.js';
import { numInputRowHtml } from '../molecules/numInputRow.js';

const statCell = (
  icon: IconName,
  label: string,
  id: string,
  value: string,
  className = '',
): string => `
    <div class="stat-cell ${className}">
      <app-icon name="${icon}"></app-icon>
      <span class="stat-cell-label">${label}</span>
      <span class="stat-cell-value" id="${id}">${value}</span>
    </div>`;

/** `dot`: the tab repeats this status dot of its page (see `PoolTable`). */
const tab = (id: string, icon: IconName, label: string, dot = ''): string => `
  <button type="button" class="panel-tab" data-tab="${id}" aria-label="${label}">
    <app-icon name="${icon}"></app-icon>
    <span class="panel-tab-name">${label}</span>
    ${dot && `<span class="status-dot" data-dot-copy="${dot}"></span>`}
    ${id === 'car' ? '<app-icon class="panel-tab-mark" name="edit"></app-icon>' : ''}
  </button>`;

const IDLE_TITLE =
  'Cars farther than this distance from the best car are frozen (idle) to save performance';

export const TRAINING_PANEL_TEMPLATE = `
<!-- ── Statistics ──────────────────────────────────── -->
<div id="statsPanel" class="stat-grid">
  ${statCell('dna', 'Generation', 'stat-gen', '0')}
  ${statCell('alive', 'Alive', 'stat-alive', '0', 'stat-cell--alive')}
  ${statCell('skull', 'Dead', 'stat-dead', '0')}
  <button type="button" class="stat-cell stat-cell--toggle" id="stat-frozen-row" title="Freeze the cars far behind the best one: click to switch on or off">
    <app-icon name="frozen"></app-icon>
    <span class="stat-cell-label">Idle</span>
    <span class="stat-cell-value stat-cell-off">Off</span>
    <span class="stat-cell-value" id="stat-frozen">0</span>
  </button>
  ${statCell('road', 'Best', 'stat-dist', '0')}
  ${statCell('dash', 'Speed', 'stat-speed', '0 km/h')}
</div>
<!-- Set in the Settings menu; this field holds the value. -->
<div class="idle-range-wrap" id="idleRangeWrap" title="${IDLE_TITLE}">
  ${numInputRowHtml({ id: 'idleRange', small: true, value: 1000, min: 200, max: 20000, step: 200, title: IDLE_TITLE })}
</div>

<div class="panel-tabs">
  ${tab('train', 'graduation', 'Train', 'pool')}
  ${tab('brain', 'brain', 'Brain')}
  ${tab('car', 'car', 'Car', 'car-config')}
</div>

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
  <!-- Always there, so that a first edit does not move the form under the
       pointer; its buttons work only while an edit waits. -->
  <div class="car-pending">
    <span class="car-pending-text" id="carPendingText" role="status"></span>
    <div class="car-pending-actions">
      <button type="button" id="applyCarConfigBtn" class="btn-sm btn-success-outline" title="Start again from generation 0 with this car">
        <app-icon name="restart"></app-icon> Restart with this car
      </button>
      <button type="button" id="undoCarConfigBtn" class="btn-sm" title="Go back to the car that is running">
        Undo
      </button>
    </div>
  </div>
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
