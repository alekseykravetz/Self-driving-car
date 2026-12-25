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

const stepHtml = (
  id: string,
  number: string,
  name: string,
  text: string,
): string => `
      <li class="ht-step" data-step="${id}">
        <span class="ht-step-number">${number}</span>
        <span class="ht-step-name">${name}</span>
        <span class="ht-step-text">${text}</span>
      </li>`;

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
    <ol class="ht-steps">
      ${stepHtml('show', '1', 'Show', 'Drive with the arrow keys or WASD. Turn the same way at every junction.')}
      ${stepHtml('drive', '2', 'It drives', 'Let go of the keys: the car drives itself.')}
      ${stepHtml('correct', '3', 'Correct', 'It goes wrong? Press an arrow key, then let go. It learns from that.')}
    </ol>
    <progress id="htShown" class="ht-shown" max="100" value="0" aria-label="How much you have shown"></progress>
    <button type="button" id="htHandOver" class="btn-sm btn-success-outline ht-hand-over">Let it drive now</button>
    <p id="htSolo" class="ht-solo"></p>
    <p id="htHint" class="ht-hint" role="status"></p>
    <div class="ht-state-row">
      <span id="htLearningState" class="ht-learning-state learning">LEARNING</span>
      <span id="htMode" class="ht-mode-badge">World</span>
      <span class="ht-activity" title="Lights up when the brain changes">
        Brain activity <span id="htWeightIndicator" class="ht-weight-dot"></span>
      </span>
    </div>

    <details class="ht-howto ht-more">
      <summary>More controls</summary>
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
    </details>

    <details class="ht-howto">
      <summary>How it works</summary>
      <div class="ht-howto-content">
        <p><strong>Showing</strong> \u2014 the brain remembers what its sensors saw and which keys you pressed, and trains on the whole drive again and again (backpropagation). After 30 seconds of driving the car takes the wheel.</p>
        <p><strong>Junctions</strong> \u2014 the brain sees only the distances to the road edges. It cannot know that you want to go left this time and right the next, so pick one rule, for example \u201calways right\u201d.</p>
        <p><strong>Correcting</strong> \u2014 your keys win over the brain. The arrows left and right are enough: the car keeps its speed. After a crash the car goes back a few seconds, so that you can show it the turn it missed.</p>
        <p><strong>Saving</strong> \u2014 the brain is saved in this browser every second. Use <em>.car</em> to download it, <em>New brain</em> to start again.</p>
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
    The car drives. Arrow keys correct it.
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
