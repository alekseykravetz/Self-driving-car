import type { IconName } from '../atoms/iconRegistry.js';
import { menuRowContent } from './menuRow.js';

/**
 * The pieces the side panels of the simulator pages (`.side-panel`) share:
 * statistics cells, tab buttons, switches and the "edited car waits" notice.
 * The arguments are constants of the templates, never data.
 */

/** One cell of a `.stat-grid`: icon, name and a value with its own id. */
export function statCellHtml(
  icon: IconName,
  label: string,
  id: string,
  value: string,
  options: { className?: string; title?: string } = {},
): string {
  const title = options.title ? ` title="${options.title}"` : '';
  return `
    <div class="stat-cell ${options.className ?? ''}"${title}>
      <app-icon name="${icon}"></app-icon>
      <span class="stat-cell-label">${label}</span>
      <span class="stat-cell-value" id="${id}">${value}</span>
    </div>`;
}

/**
 * A tab button (behaviour: `PanelTabs`). `dot`: the tab repeats that status
 * dot of its page. A tab named `car` can carry the mark of a waiting edit.
 */
export function panelTabHtml(
  id: string,
  icon: IconName,
  label: string,
  dot = '',
): string {
  return `
  <button type="button" class="panel-tab" data-tab="${id}" aria-label="${label}">
    <app-icon name="${icon}"></app-icon>
    <span class="panel-tab-name">${label}</span>
    ${dot && `<span class="status-dot" data-dot-copy="${dot}"></span>`}
    ${id === 'car' ? '<app-icon class="panel-tab-mark" name="edit"></app-icon>' : ''}
  </button>`;
}

/** Closes the panel where it is a sheet; not shown on a computer. */
export const SHEET_CLOSE_HTML = `
  <button type="button" class="sheet-close" aria-label="Close">
    <app-icon name="close"></app-icon>
  </button>`;

/**
 * A row with an on/off switch. A button and not a checkbox: a focused
 * `<input>` keeps the page's keyboard shortcuts from working.
 */
export function panelSwitchHtml(
  id: string,
  icon: IconName,
  name: string,
  hint: string,
): string {
  return `
  <button type="button" id="${id}" class="menu-row" data-mark="switch" role="switch" aria-checked="false">
    ${menuRowContent(icon, name, hint)}
  </button>`;
}

/**
 * A `panelSwitchHtml` row. A click only asks for the other state: the owner
 * decides, and shows the result with `set`.
 */
export class PanelSwitch {
  #button: HTMLElement | null;
  #on = false;

  constructor(host: HTMLElement, id: string, onAsk: (on: boolean) => void) {
    this.#button = host.querySelector<HTMLElement>(`#${id}`);
    this.#button?.addEventListener('click', () => onAsk(!this.#on));
  }

  set(on: boolean): void {
    this.#on = on;
    this.#button?.classList.toggle('active', on);
    this.#button?.setAttribute('aria-checked', String(on));
  }
}

/**
 * The notice above a car form whose edits wait for a button. It is always
 * there, so that a first edit does not move the form under the pointer; its
 * buttons work only while an edit waits.
 */
export function carPendingHtml(applyLabel: string, applyTitle: string): string {
  return `
  <div class="car-pending">
    <span class="car-pending-text" id="carPendingText" role="status"></span>
    <div class="car-pending-actions">
      <button type="button" id="applyCarConfigBtn" class="btn-sm btn-success-outline" title="${applyTitle}">
        <app-icon name="restart"></app-icon> ${applyLabel}
      </button>
      <button type="button" id="undoCarConfigBtn" class="btn-sm" title="Go back to the car that is running">
        Undo
      </button>
    </div>
  </div>`;
}

/** Behaviour of `carPendingHtml` and of the mark on the Car tab. */
export class CarPendingNotice {
  #host: HTMLElement;
  #idleText: string;

  constructor(
    host: HTMLElement,
    idleText: string,
    onApply: () => void,
    onUndo: () => void,
  ) {
    this.#host = host;
    this.#idleText = idleText;
    host.querySelector('#applyCarConfigBtn')?.addEventListener('click', () => {
      onApply();
    });
    host.querySelector('#undoCarConfigBtn')?.addEventListener('click', () => {
      onUndo();
    });
    this.set(false);
  }

  /** Whether the form shows another car than the one that is running. */
  set(pending: boolean): void {
    const text = this.#host.querySelector('#carPendingText');
    if (text) {
      text.textContent = pending
        ? 'Your changes are not running yet.'
        : this.#idleText;
    }
    this.#host
      .querySelectorAll<HTMLButtonElement>('.car-pending-actions button')
      .forEach((button) => (button.disabled = !pending));
    const tab = this.#host.querySelector('[data-tab="car"]');
    tab?.classList.toggle('pending', pending);
    tab?.setAttribute(
      'aria-label',
      pending ? 'Car, changes not running yet' : 'Car',
    );
  }
}
