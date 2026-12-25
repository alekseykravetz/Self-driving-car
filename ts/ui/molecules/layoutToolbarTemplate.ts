import { menuRowContent } from './menuRow.js';

export const LAYOUT_TOOLBAR_TEMPLATE = `
    <div class="controls-group" data-large-view>
      <span class="controls-group-label">Large view</span>
      <button type="button" id="layoutTopBig" class="menu-row active" data-mark="radio">
        ${menuRowContent('map', 'Map large', '3D view small')}
      </button>
      <button type="button" id="layoutCameraBig" class="menu-row" data-mark="radio">
        ${menuRowContent('video', '3D large', 'Map small')}
      </button>
    </div>

    <div class="controls-separator" data-large-view></div>

    <div class="controls-group">
      <span class="controls-group-label">Show</span>
      <button type="button" id="showCameraView" class="menu-row view-toggle-btn active" data-mark="switch">
        ${menuRowContent('cube', '3D view')}
      </button>
      <button type="button" id="showVisualizer" class="menu-row view-toggle-btn active" data-mark="switch">
        ${menuRowContent('brain', 'Brain', 'The neural network at work')}
      </button>
      <button type="button" id="showMiniMap" class="menu-row view-toggle-btn active" data-mark="switch">
        ${menuRowContent('compass', 'Mini-map')}
      </button>
      <button type="button" id="showSidePanel" class="menu-row view-toggle-btn active" data-mark="switch" style="display: none">
        ${menuRowContent('width', 'Side panel', 'Statistics and settings')}
      </button>
    </div>
`;
