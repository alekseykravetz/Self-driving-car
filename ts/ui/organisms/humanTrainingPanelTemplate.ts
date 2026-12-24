import { carConfigFieldsHtml } from '../molecules/carConfigForm.js';
import {
  SHEET_CLOSE_HTML,
  carPendingHtml,
  panelSwitchHtml,
  panelTabHtml,
  statCellHtml,
} from '../molecules/sidePanelParts.js';

const keyCell = (key: string, arrow: string, pctId: string): string => `
      <div class="ht-key-cell">
        <span class="ht-key" data-key="${key}">${arrow}</span>
        <span id="${pctId}" class="ht-key-pct">\u2014</span>
      </div>`;

export const HUMAN_TRAINING_PANEL_TEMPLATE = `
<div id="trainingManagerPanel" class="side-panel">
  <!-- ── Statistics ─────────────────────────────────── -->
  <div id="statsPanel" class="stat-grid stat-grid--long">
    ${statCellHtml('dash', 'Speed', 'htSpeed', '0.0 km/h')}
    ${statCellHtml('video', 'Frames', 'htTrainingFrames', '0', { title: 'Frames in which the brain learned something' })}
    ${statCellHtml('target', 'Accuracy', 'htAccuracyPct', '\u2014', { title: 'How often the brain agrees with you' })}
  </div>

  <div class="panel-tabs">
    ${panelTabHtml('learn', 'graduation', 'Learn', 'storage')}
    ${panelTabHtml('brain', 'brain', 'Brain')}
    ${panelTabHtml('car', 'car', 'Car')}
  </div>
${SHEET_CLOSE_HTML}

  <!-- ── Learn ──────────────────────────────────────── -->
  <section class="panel-tab-body" data-tab-panel="learn">
    <div class="ht-state-row">
      <span id="htLearningState" class="ht-learning-state learning">LEARNING</span>
      <span id="htMode" class="ht-mode-badge">World</span>
      <span class="ht-activity" title="Lights up when the brain changes">
        Brain activity <span id="htWeightIndicator" class="ht-weight-dot"></span>
      </span>
    </div>
    ${panelSwitchHtml('htLearnSwitch', 'graduation', 'Learning', 'Key L')}
    ${panelSwitchHtml('htAutopilotSwitch', 'brain', 'Autopilot', 'Key P. The brain drives')}
    <label class="ht-slider-label">
      <app-icon name="bolt"></app-icon>
      <span>Learning rate</span>
      <input type="range" id="htLearningRate" min="0.01" max="0.5" step="0.01" value="0.1" />
      <span id="htLearningRateVal">0.10</span>
    </label>

    <div class="panel-heading">
      <span class="panel-heading-name">How often the brain agrees with you</span>
    </div>
    <div id="htAccuracy" class="ht-key-grid">
      ${keyCell('forward', '\u2191', 'htKeyForwardPct')}
      ${keyCell('left', '\u2190', 'htKeyLeftPct')}
      ${keyCell('right', '\u2192', 'htKeyRightPct')}
      ${keyCell('reverse', '\u2193', 'htKeyReversePct')}
    </div>

    <details class="ht-howto">
      <summary>How it works</summary>
      <div class="ht-howto-content">
        <p><strong>1. Drive</strong> \u2014 use arrow keys or WASD. The car\u2019s neural network watches your keypresses and the sensor readings.</p>
        <p><strong>2. Learn</strong> \u2014 each frame you press a key, the brain adjusts its weights to imitate you (backpropagation). Green = brain matches your key, red = mismatch. When learning is ON, the brain adapts within 1-2 frames, so expect mostly green once it has learned a pattern. Turn learning OFF to see the brain\u2019s actual predictions vs your input \u2014 red appears when you do something the brain hasn\u2019t learned.</p>
        <p><strong>3. Toggle learning</strong> \u2014 press <kbd>L</kbd> to pause/resume learning. Drive freely without training the brain.</p>
        <p><strong>4. Autopilot</strong> \u2014 press <kbd>P</kbd> to let the brain drive. Press a drive key any time to correct it \u2014 your correction steers the car AND trains the brain (DAgger).</p>
        <p><strong>5. Storage</strong> \u2014 the brain is saved in this browser every second (and on crash/close). The dot below is <strong>green</strong> when it is saved and <strong>orange</strong> when there are unsaved changes. Use <em>Save</em> to save now, <em>.car</em> to download a file, or <em>Clear</em> to delete the saved brain.</p>
      </div>
    </details>
  </section>

  <!-- ── Brain: the network canvas, and its numbers ─── -->
  <section class="panel-tab-body panel-tab-body--canvas ht-brain-tab" data-tab-panel="brain">
    <div class="brain-slot" data-slot-name="brain"></div>
    <details class="ht-howto ht-brain-numbers">
      <summary>Weights and biases</summary>
      <div id="htBrainInspector" class="ht-brain-inspector"></div>
    </details>
  </section>

  <!-- ── Car: the car form ──────────────────────────── -->
  <section class="panel-tab-body panel-tab-body--car" data-tab-panel="car">
    ${carPendingHtml('Rebuild the car', 'Drive the car with these settings, from the start')}
    <div class="car-config-section" id="carConfigSection">
      <div class="panel-heading" id="carConfigToggle">
        <span class="panel-heading-name">Car setup</span>
        <span class="status-dot" id="dot-car-config"></span>
        <span class="status-text" id="text-car-config"></span>
      </div>
      <div class="car-config-summary" id="carConfigSummary"></div>
      <div class="car-config-grid">
        ${carConfigFieldsHtml({ prefix: 'car', layout: 'panel', freshBrainNote: true })}
      </div>
    </div>
  </section>

  <!-- ── Autopilot banner: here it moves nothing that
       can be clicked, and every tab shows it ────────── -->
  <div id="htAutopilotBanner" class="ht-banner" style="display:none;">
    AUTOPILOT ACTIVE \u2014 brain is driving (press a drive key to correct)
  </div>

  <!-- ── Actions ────────────────────────────────────── -->
  <div class="panel-actions">
    <div class="panel-actions-row">
      <button
        type="button"
        id="htRestartDrive"
        class="btn-lg btn-primary"
        title="Move the car back to the start (keeps the trained brain)"
      >
        <app-icon name="restart"></app-icon> Restart drive
      </button>
      <button
        type="button"
        id="htNewBrain"
        class="btn-sm btn-danger-outline"
        title="Discard the trained brain and start a fresh one"
      >
        <app-icon name="brain"></app-icon> New brain
      </button>
    </div>
    <div class="panel-actions-saved">
      <span class="status-dot" id="htStorageDot"></span>
      <span class="status-text" id="htStorageText">Not saved yet</span>
      <span class="status-text ht-status" id="htStatus">Brain: fresh</span>
    </div>
    <div class="panel-actions-row">
      <button
        type="button"
        id="htSave"
        class="btn-sm"
        title="Save the brain in this browser now"
      >
        <app-icon name="save"></app-icon> Save
      </button>
      <button
        type="button"
        id="htClear"
        class="btn-sm"
        title="Delete the saved brain from this browser (keeps the live brain)"
      >
        <app-icon name="trash"></app-icon> Clear
      </button>
      <button
        type="button"
        id="htDownload"
        class="btn-sm"
        title="Download the trained brain as a .car file"
      >
        <app-icon name="export"></app-icon> .car
      </button>
    </div>
  </div>
</div>
`;
