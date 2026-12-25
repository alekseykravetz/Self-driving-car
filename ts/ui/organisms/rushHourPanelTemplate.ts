import { numInputRowHtml } from '../molecules/numInputRow.js';
import {
  SHEET_CLOSE_HTML,
  panelTabHtml,
  statCellHtml,
} from '../molecules/sidePanelParts.js';

const timeRowHtml = (id: string, label: string, title: string): string => `
  <div class="ctrl rush-time-row">
    <label class="ctrl-label" for="${id}">${label}</label>
    <input type="time" id="${id}" class="rush-time" title="${title}" />
  </div>`;

const speedButtonHtml = (factor: number, title: string): string => `
    <button type="button" class="btn-sm rush-speed" data-speed="${factor}" aria-pressed="false" title="${title}">
      ×${factor}
    </button>`;

/** One of a group of buttons, of which one is pressed. */
const choiceHtml = (
  group: string,
  id: string,
  name: string,
  title: string,
): string => `
    <button type="button" class="btn-sm rush-${group}" data-${group}="${id}" aria-pressed="false" title="${title}">
      ${name}
    </button>`;

export const RUSH_HOUR_PANEL_TEMPLATE = `
<!-- ── Statistics ──────────────────────────────────── -->
<div class="stat-grid rush-stats">
  ${statCellHtml('flag', 'City time', 'rushClock', '—', { title: 'The time in the city' })}
  ${statCellHtml('car', 'On the road', 'rushDriving', '0', { className: 'stat-cell--alive', title: 'Cars on their way out of the city' })}
  ${statCellHtml('building', 'Stuck at home', 'rushWaiting', '0', { title: 'Cars that want to leave, but the street in front of the house is full' })}
  ${statCellHtml('check', 'Left the city', 'rushArrived', '0', { title: 'Cars that have reached a city exit' })}
</div>

<div class="panel-tabs">
  ${panelTabHtml('morning', 'building', 'Settings')}
  ${panelTabHtml('jams', 'heatmap', 'Jams')}
  ${panelTabHtml('legend', 'car', 'Colours')}
</div>
${SHEET_CLOSE_HTML}

<!-- ── Settings: how many cars, and when ───────────── -->
<section class="panel-tab-body" data-tab-panel="morning">
  <p class="rush-plan" id="rushPlan" role="status"></p>
  <p class="rush-plan rush-plan--problem" id="rushFreed" hidden></p>
  <fieldset class="rush-settings" id="rushSettings">
    ${numInputRowHtml({ id: 'rushAreaPerCar', label: 'm² per car', icon: 'building', min: 50, max: 5000, step: 20, title: 'Square metres of building that send one car. Fewer = more cars' })}
    ${timeRowHtml('rushWindowStart', 'First car leaves', 'When the first cars leave their houses')}
    ${timeRowHtml('rushWindowEnd', 'Last car leaves', 'When the last cars leave their houses')}
    ${timeRowHtml('rushWindowPeak', 'Busiest at', 'When the most cars leave their houses')}
    <div class="panel-actions-row" role="group" aria-label="Shape of the peak">
      ${choiceHtml('peak', 'even', 'Even', 'The same number of cars every minute')}
      ${choiceHtml('peak', 'normal', 'Peak', 'More and more cars up to the busiest moment, then fewer')}
      ${choiceHtml('peak', 'sharp', 'Sharp peak', 'Most cars leave close to the busiest moment')}
    </div>

    <h3 class="rush-heading" id="rushExitsName">City exits</h3>
    <div class="panel-actions-row" role="group" aria-labelledby="rushExitsName">
      ${choiceHtml('exits', 'nearest', 'Nearest', 'Each car takes the exit it reaches first')}
      ${choiceHtml('exits', 'shares', 'Shares', 'You say how many of the cars go to each exit')}
    </div>
    <ol class="rush-exit-list" id="rushExits"></ol>
    <p class="panel-hint" id="rushSharesHint" hidden>
      Each car takes a near exit, as far as the shares allow. They need not
      add up to 100.
    </p>

    <h3 class="rush-heading">Closed roads</h3>
    <div class="panel-actions-row">
      <button type="button" id="rushPickRoad" class="btn-sm" aria-pressed="false" title="Then press a road on the map">
        <app-icon name="no-entry"></app-icon> <span id="rushPickLabel"></span>
      </button>
    </div>
    <p class="panel-hint" id="rushPickHint" role="status"></p>
    <ul class="rush-closed" id="rushClosed"></ul>
  </fieldset>
  <p class="panel-hint" id="rushSettingsHint"></p>
</section>

<!-- ── Where the time is lost ──────────────────────── -->
<section class="panel-tab-body" data-tab-panel="jams">
  <h3 class="rush-heading" id="rushOverlayName">Colour the map by</h3>
  <div class="panel-actions-row" role="group" aria-labelledby="rushOverlayName">
    ${choiceHtml('overlay', 'none', 'Nothing', 'Only the cars')}
    ${choiceHtml('overlay', 'speed', 'Speed', 'The average speed on every road since the start')}
    ${choiceHtml('overlay', 'lost', 'Lost time', 'Where the cars lost the most time since the start')}
    ${choiceHtml('overlay', 'change', 'Change', 'Where the cars lose more or less time than in the kept run')}
  </div>
  <ul class="rush-change-legend" id="rushChangeLegend" hidden>
    <li><span class="rush-swatch rush-swatch--less"></span>Less time lost than in the kept run</li>
    <li><span class="rush-swatch rush-swatch--more"></span>More time lost</li>
  </ul>
  <h3 class="rush-heading">Worst places</h3>
  <p class="panel-hint" id="rushPlacesHint"></p>
  <ol class="rush-places" id="rushPlaces"></ol>
  <time-chart id="rushChart" label="Cars on the road"></time-chart>
  <h3 class="rush-heading">Compare two runs</h3>
  <p class="panel-hint" id="rushCompareHint" role="status"></p>
  <table class="rush-compare" id="rushCompare" hidden></table>
  <dl class="rush-compare-settings" id="rushCompareSettings" hidden>
    <dt>Kept</dt>
    <dd id="rushKeptSettings"></dd>
    <dt>This run</dt>
    <dd id="rushThisSettings"></dd>
  </dl>
  <div class="panel-actions-row">
    <button type="button" id="rushKeepBtn" class="btn-sm" title="Remember this run, to compare the next one with it">
      Keep this run
    </button>
    <button type="button" id="rushForgetBtn" class="btn-sm" title="Stop comparing" hidden>
      Forget it
    </button>
  </div>
</section>

<!-- ── What the colours mean ───────────────────────── -->
<section class="panel-tab-body" data-tab-panel="legend">
  <ul class="rush-legend" id="rushLegend"></ul>
  <p class="panel-hint">
    The colour compares a car with the speed of its road, so a car that drives
    30 in a 30 street is driving freely.
  </p>
  <p class="panel-hint">
    Cars obey traffic lights, give way at junctions, overtake, and get into the
    lane they need. The map has no turn lanes, so the left lane turns left, the
    right one right, and all that go on go straight.
  </p>
</section>

<!-- ── Actions ─────────────────────────────────────── -->
<div class="panel-actions">
  <div class="panel-actions-row" role="group" aria-label="Speed of time">
    ${speedButtonHtml(1, 'Real time')}
    ${speedButtonHtml(10, 'An hour in six minutes')}
    ${speedButtonHtml(60, 'An hour in one minute')}
  </div>
  <button type="button" id="rushStartBtn" class="btn-lg btn-primary">
    <app-icon name="play"></app-icon> <span id="rushStartLabel">Start</span>
  </button>
  <div class="panel-actions-row">
    <button
      type="button"
      id="rushResetBtn"
      class="btn-sm"
      title="Put every car back into its house"
    >
      <app-icon name="restart"></app-icon> Reset
    </button>
  </div>
</div>
`;
