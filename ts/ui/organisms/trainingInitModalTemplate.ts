import { carConfigFieldsHtml } from '../molecules/carConfigForm.js';
import { numInputRowHtml } from '../molecules/numInputRow.js';

export const TRAINING_INIT_MODAL_TEMPLATE = `
<div class="ti-overlay">
  <div class="ti-dialog" role="dialog" aria-modal="true" aria-labelledby="tiTitle">
    <div class="ti-header">
      <h3 class="ti-title" id="tiTitle">Start Training</h3>
      <p class="ti-subtitle" id="tiSubtitle">
        Choose where the brains come from and review the car settings.
      </p>
    </div>

    <div class="ti-body">
    <div class="ti-col">

    <!-- ── Brain source ─────────────────────────────── -->
    <div class="ti-section">
      <div class="ti-section-title"><app-icon class="ti-section-icon" name="brain"></app-icon> Brain source</div>
      <div class="ti-source-list">
        <label class="ti-source" data-source="fresh">
          <input type="radio" name="tiBrainSource" value="fresh" />
          <span class="ti-source-icon"><app-icon name="dna"></app-icon></span>
          <span class="ti-source-text">
            <span class="ti-source-name">Fresh brains</span>
            <span class="ti-source-desc">Start from random weights — no prior training.</span>
          </span>
        </label>
        <label class="ti-source" data-source="pool">
          <input type="radio" name="tiBrainSource" value="pool" />
          <span class="ti-source-icon"><app-icon name="save"></app-icon></span>
          <span class="ti-source-text">
            <span class="ti-source-name">Saved pool <span id="tiPoolCountLabel"></span></span>
            <span class="ti-source-desc" id="tiPoolDesc">Continue from the stored best pool.</span>
          </span>
        </label>
        <label class="ti-source" data-source="selected">
          <input type="radio" name="tiBrainSource" value="selected" />
          <span class="ti-source-icon"><app-icon name="car"></app-icon></span>
          <span class="ti-source-text">
            <span class="ti-source-name">Selected car(s) <span id="tiSelectedCountLabel"></span></span>
            <span class="ti-source-desc" id="tiSelectedDesc">Seed from the car(s) selected below.</span>
          </span>
        </label>
        <div class="ti-car-selector" id="tiCarSelector" hidden>
          <div class="ti-car-selector-head">
            <app-icon name="car"></app-icon> Select car(s) to seed from
          </div>
          <div class="ti-car-list asset-list" id="tiCarList"></div>
        </div>
      </div>
    </div>

    <!-- ── Training params ──────────────────────────── -->
    <div class="ti-section">
      <div class="ti-section-title"><app-icon class="ti-section-icon" name="gear"></app-icon> Training params</div>
      <div class="ti-param-grid">
        ${numInputRowHtml({ id: 'tiCarCount', label: 'Cars', icon: 'car', min: 0, max: 5000, step: 100, title: 'Number of AI cars in the population' })}
        ${numInputRowHtml({ id: 'tiMutation', label: 'Mutation', icon: 'dna', min: 0.001, max: 1, step: 0.05, title: 'Mutation rate applied to offspring' })}
        ${numInputRowHtml({ id: 'tiPoolCount', label: 'Pool', icon: 'package', min: 1, max: 20, step: 1, title: 'Number of top brains kept in the pool' })}
        ${numInputRowHtml({ id: 'tiIdleRange', label: 'Idle Range', icon: 'frozen', min: 200, max: 20000, step: 200, title: 'Cars farther than this from the best car are frozen' })}
      </div>
    </div>

    </div>
    <div class="ti-col">

    <!-- ── Car config ───────────────────────────────── -->
    <div class="ti-section">
      <div class="ti-section-title">
        <app-icon class="ti-section-icon" name="car"></app-icon> Car config
        <span class="ti-config-note" id="tiConfigNote"></span>
      </div>
      <div class="ti-param-grid" id="tiCarConfigGrid">
        ${carConfigFieldsHtml({ prefix: 'tiCar', layout: 'dialog' })}
      </div>
    </div>

    </div>
    </div>

    <div class="ti-actions">
      <button id="tiCancelBtn" class="btn-lg btn-danger-outline" type="button">
        <app-icon name="close"></app-icon> Cancel
      </button>
      <button id="tiStartBtn" class="btn-lg btn-primary" type="button">
        <app-icon name="play"></app-icon> Start Training
      </button>
    </div>
  </div>
</div>
`;
