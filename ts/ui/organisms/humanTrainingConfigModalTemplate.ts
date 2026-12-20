import { carConfigFieldsHtml } from '../molecules/carConfigForm.js';

export const HUMAN_TRAINING_CONFIG_MODAL_TEMPLATE = `
<div class="ti-overlay">
  <div class="ti-dialog" role="dialog" aria-modal="true" aria-labelledby="htcTitle">
    <div class="ti-header">
      <h3 class="ti-title" id="htcTitle">Car Configuration</h3>
      <p class="ti-subtitle" id="htcSubtitle">Configure the car you want to train.</p>
    </div>

    <div class="ti-section">
      <div class="ti-section-title">
        <app-icon class="ti-section-icon" name="car"></app-icon> Car config
        <span class="ti-config-note" id="htcConfigNote"></span>
      </div>
      <div class="ti-param-grid" id="htcCarConfigGrid">
        ${carConfigFieldsHtml({ prefix: 'htcCar', layout: 'dialog' })}
      </div>
    </div>

    <div class="ti-actions">
      <button id="htcCancelBtn" class="btn-lg btn-danger-outline" type="button">
        <app-icon name="close"></app-icon> Cancel
      </button>
      <button id="htcStartBtn" class="btn-lg btn-primary" type="button">
        <app-icon name="play"></app-icon> Start
      </button>
    </div>
  </div>
</div>
`;
