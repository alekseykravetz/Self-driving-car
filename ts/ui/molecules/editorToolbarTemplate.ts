import type { EditorType } from '../../world/types.js';
import type { IconName } from '../atoms/iconRegistry.js';

/** What the pointer does with each tool, in one line above the bar. */
export const EDITOR_HINTS: Record<EditorType, string> = {
  graph:
    'Click to add or connect points, drag to move, right-click to stop or remove',
  inspect: 'Click a road to see and edit it in the panel',
  marking: 'Click a road to place a marking, right-click one to remove it',
  start: 'Click a road to place where the cars start, right-click to remove',
  target: 'Click a road to place where the race ends, right-click to remove',
  stop: 'Click a road to place a stop line, right-click one to remove it',
  crossing: 'Click a road to place a crossing, right-click one to remove it',
  yield: 'Click a road to place a yield sign, right-click one to remove it',
  parking: 'Click a road to place a parking spot, right-click one to remove it',
  light:
    'Click a road to place a light, or a light to change it, right-click to remove',
  corridor:
    'Click the start, then the end, right-click a corridor to remove it',
};

/** The same on a phone, which has these two tools and no mouse. */
export const EDITOR_PHONE_HINTS: Partial<Record<EditorType, string>> = {
  graph: 'Tap the map to draw roads',
  inspect: 'Tap a road to see and edit it',
};

function toolHtml(
  mode: EditorType,
  icon: IconName,
  name: string,
  title: string,
): string {
  return `
      <button type="button" id="${mode}Btn" class="toolbar-btn editor-mode-btn" data-mode="${mode}" aria-label="${name}" data-tooltip="${title}">
        <app-icon name="${icon}"></app-icon>
        <span class="tool-name">${name}</span>
      </button>`;
}

export const EDITOR_TOOLBAR_TEMPLATE = `
    <p class="editor-hint" role="status"></p>
    <div class="editor-tools">
      ${toolHtml(
        'graph',
        'graph',
        'Draw',
        'Graph Editor — Add/remove road points and segments (Left-click: add and connect, Right-click: stop or remove, Drag: move)',
      )}
      ${toolHtml(
        'inspect',
        'inspect',
        'Inspect',
        'Inspect — Click a road segment to view and edit its metadata (road type, lanes, name, etc.)',
      )}
      <div class="controls-separator" id="editorMarkingsDivider"></div>
      <div class="editor-tools-group" id="editorMarkingsGroup">
      ${toolHtml(
        'marking',
        'marking',
        'Marking',
        'Marking Editor — Place generic road markings (Left-click: place, Right-click: remove)',
      )}
      ${toolHtml(
        'start',
        'car',
        'Start',
        'Start — Place car spawn point (Left-click on road)',
      )}
      ${toolHtml(
        'target',
        'target',
        'Target',
        'Target — Place race destination (Left-click on road)',
      )}
      ${toolHtml(
        'stop',
        'stop',
        'Stop',
        'Stop — Place stop line marking (Left-click on road)',
      )}
      ${toolHtml(
        'crossing',
        'crossing',
        'Crossing',
        'Crossing — Place pedestrian crosswalk (Left-click on road)',
      )}
      ${toolHtml(
        'yield',
        'yield',
        'Yield',
        'Yield — Place yield sign marking (Left-click on road)',
      )}
      ${toolHtml(
        'parking',
        'parking',
        'Parking',
        'Parking — Place parking spot (Left-click on road)',
      )}
      ${toolHtml(
        'light',
        'traffic-light',
        'Light',
        'Traffic Light — Place traffic light (Left-click on road)',
      )}
      ${toolHtml(
        'corridor',
        'corridor',
        'Corridor',
        'Corridor — Build a corridor between two graph points (Left-click start, then end). Hold/latch T for an open tunnel.',
      )}
      </div>
    </div>
`;
