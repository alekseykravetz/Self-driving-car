/**
 * <store-panel> — Custom element for the main landing page.
 * Shows preloaded store assets (worlds, cars) and localStorage state.
 * Allows selecting active world/car for use by simulator, race, and world editor.
 */

import type { CarInfo } from '../../car/car.js';
import { StoreManager } from '../../store/storeManager.js';
import { STORE_PANEL_TEMPLATE } from './storePanelTemplate.js';
import { stripFileExtension } from '../../math/serialization.js';
import { html, setHtml } from '../atoms/html.js';

const CHECK_ICON = html`<app-icon
  name="check"
  style="color: var(--color-accent-green-strong)"
></app-icon>`;
const CROSS_ICON = html`<app-icon
  name="cross"
  style="color: var(--color-accent-red)"
></app-icon>`;

// File-scope helpers.

/** Format a car's hidden-layer pattern, e.g. "6" or "16,16". */
function spFormatHiddenLayers(data: CarInfo): string {
  if (data.hiddenLayers && data.hiddenLayers.length > 0) {
    return data.hiddenLayers.join(',');
  }
  const levels = (
    data.brain as { levels?: { outputs: number[] }[] } | undefined
  )?.levels;
  if (levels && levels.length > 1) {
    return levels
      .slice(0, -1)
      .map((l) => l.outputs.length)
      .join(',');
  }
  return '-';
}

/** Format a byte size from a JS string length (UTF-16). */
function spFormatSize(chars: number): string {
  const bytes = chars * 2; // JS strings are UTF-16
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export class StorePanelElement extends HTMLElement {
  #storeManager: StoreManager | null = null;

  /** Active sort column/direction per tab. `null` means unsorted. */
  #sortState: Record<string, { key: string; dir: 1 | -1 } | null> = {
    worlds: null,
    cars: null,
    localStorage: null,
  };

  /** Rendered once: a reconnect keeps the DOM, state and listeners. */
  #rendered = false;

  /** Another tab changed storage: show the new values. */
  #onStorage = (): void => {
    if (this.#storeManager) {
      this.#renderLocalStorage();
      this.#updateTabCounts();
    }
  };

  /** The user came back to this tab (same-tab navigation): refresh. */
  #onVisibilityChange = (): void => {
    if (!document.hidden) this.#onStorage();
  };

  connectedCallback(): void {
    // Registered outside this element, so they follow connect / disconnect.
    window.addEventListener('storage', this.#onStorage);
    document.addEventListener('visibilitychange', this.#onVisibilityChange);
    if (this.#rendered) return;
    this.#rendered = true;
    this.innerHTML = STORE_PANEL_TEMPLATE;
    this.#initTabs();
    this.#initSorting();
    void this.#loadData();
  }

  disconnectedCallback(): void {
    window.removeEventListener('storage', this.#onStorage);
    document.removeEventListener('visibilitychange', this.#onVisibilityChange);
  }

  async #loadData(): Promise<void> {
    this.#storeManager = await StoreManager.init();
    this.#renderWorlds();
    this.#renderCars();
    this.#renderLocalStorage();
    this.#updateTabCounts();
  }

  #initTabs(): void {
    const tabs = this.querySelectorAll<HTMLButtonElement>('.store-tab');
    tabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        tabs.forEach((t) => t.classList.remove('active'));
        tab.classList.add('active');

        const contents =
          this.querySelectorAll<HTMLElement>('.store-tab-content');
        contents.forEach((c) => c.classList.remove('active'));
        const target = this.querySelector<HTMLElement>(
          `.store-tab-content[data-content="${tab.dataset.tab}"]`,
        );
        if (target) target.classList.add('active');
      });
    });
  }

  /** Wire click-to-sort on sortable column headers (one active column per tab). */
  #initSorting(): void {
    this.querySelectorAll<HTMLTableCellElement>('th.sortable').forEach((th) => {
      th.addEventListener('click', () => {
        const tab =
          th.closest<HTMLElement>('.store-tab-content')?.dataset.content;
        const key = th.dataset.sortKey;
        if (!tab || !key) return;

        const current = this.#sortState[tab];
        if (current && current.key === key) {
          current.dir = current.dir === 1 ? -1 : 1;
        } else {
          this.#sortState[tab] = { key, dir: 1 };
        }

        if (tab === 'worlds') this.#renderWorlds();
        else if (tab === 'cars') this.#renderCars();
        else if (tab === 'localStorage') this.#renderLocalStorage();
      });
    });
  }

  /** Update the asc/desc indicator classes on a tab's sortable headers. */
  #updateSortIndicators(tab: string): void {
    const content = this.querySelector<HTMLElement>(
      `.store-tab-content[data-content="${tab}"]`,
    );
    if (!content) return;
    const state = this.#sortState[tab];
    content
      .querySelectorAll<HTMLTableCellElement>('th.sortable')
      .forEach((th) => {
        th.classList.remove('sort-asc', 'sort-desc');
        if (state && th.dataset.sortKey === state.key) {
          th.classList.add(state.dir === 1 ? 'sort-asc' : 'sort-desc');
        }
      });
  }

  /**
   * Return a sorted copy of `rows` according to the tab's sort state.
   * Numeric values compare numerically; everything else as strings.
   */
  #applySort<T>(
    rows: T[],
    tab: string,
    getValue: (row: T, key: string) => string | number,
  ): T[] {
    const state = this.#sortState[tab];
    if (!state) return rows;
    const sorted = [...rows];
    sorted.sort((a, b) => {
      const va = getValue(a, state.key);
      const vb = getValue(b, state.key);
      let cmp: number;
      if (typeof va === 'number' && typeof vb === 'number') {
        cmp = va - vb;
      } else {
        cmp = String(va).localeCompare(String(vb), undefined, {
          numeric: true,
        });
      }
      return cmp * state.dir;
    });
    return sorted;
  }

  #renderWorlds(): void {
    const mgr = this.#storeManager!;
    const worlds = mgr.getAllWorlds();
    const tbody =
      this.querySelector<HTMLTableSectionElement>('#storeWorldsBody')!;
    const empty = this.querySelector<HTMLElement>('#storeWorldsEmpty')!;

    if (worlds.length === 0) {
      empty.style.display = '';
      tbody.closest('table')!.style.display = 'none';
      return;
    }
    empty.style.display = 'none';
    tbody.closest('table')!.style.display = '';

    const activeId = mgr.getActiveWorldId();
    const sorted = this.#applySort(worlds, 'worlds', (w, key) => {
      switch (key) {
        case 'selected':
          return w.id === activeId ? 1 : 0;
        case 'filename':
          return w.name;
        case 'source':
          return w.source;
        case 'start':
          return w.hasStartMarker ? 1 : 0;
        case 'target':
          return w.hasEndMarker ? 1 : 0;
        default:
          return '';
      }
    });
    setHtml(
      tbody,
      html`${sorted.map(
        (w) =>
          html` <tr class="${w.id === activeId ? 'store-row-active' : ''}">
            <td class="store-marker">${w.id === activeId ? CHECK_ICON : ''}</td>
            <td>${stripFileExtension(w.name)}</td>
            <td class="store-source">${w.source}</td>
            <td class="store-marker">
              ${w.hasStartMarker ? CHECK_ICON : CROSS_ICON}
            </td>
            <td class="store-marker">
              ${w.hasEndMarker ? CHECK_ICON : CROSS_ICON}
            </td>
          </tr>`,
      )}`,
    );

    this.#updateSortIndicators('worlds');
  }

  #renderCars(): void {
    const mgr = this.#storeManager!;
    const cars = mgr.getAllCars();
    const tbody =
      this.querySelector<HTMLTableSectionElement>('#storeCarsBody')!;
    const empty = this.querySelector<HTMLElement>('#storeCarsEmpty')!;

    if (cars.length === 0) {
      empty.style.display = '';
      tbody.closest('table')!.style.display = 'none';
      return;
    }
    empty.style.display = 'none';
    tbody.closest('table')!.style.display = '';

    const activeIds = new Set(mgr.getActiveCarIds());
    const sorted = this.#applySort(cars, 'cars', (c, key) => {
      switch (key) {
        case 'selected':
          return activeIds.has(c.id) ? 1 : 0;
        case 'filename':
          return c.name;
        case 'source':
          return c.source;
        case 'hiddenLayers':
          return spFormatHiddenLayers(c.data);
        case 'maxSpeed':
          return c.data.maxSpeed;
        case 'acceleration':
          return c.data.acceleration;
        case 'friction':
          return c.data.friction;
        case 'rayCount':
          return c.data.sensor?.rayCount ?? 0;
        case 'rayLength':
          return c.data.sensor?.rayLength ?? 0;
        case 'raySpread':
          return c.data.sensor?.raySpread ?? 0;
        default:
          return '';
      }
    });
    setHtml(
      tbody,
      html`${sorted.map(
        (c) =>
          html` <tr class="${activeIds.has(c.id) ? 'store-row-active' : ''}">
            <td class="store-marker">
              ${activeIds.has(c.id) ? CHECK_ICON : ''}
            </td>
            <td>${stripFileExtension(c.name)}</td>
            <td class="store-source">${c.source}</td>
            <td>${spFormatHiddenLayers(c.data)}</td>
            <td>${c.data.maxSpeed}</td>
            <td>${c.data.acceleration}</td>
            <td>${c.data.friction}</td>
            <td>${c.data.sensor?.rayCount ?? '-'}</td>
            <td>${c.data.sensor?.rayLength ?? '-'}</td>
            <td>${(c.data.sensor?.raySpread ?? 0).toFixed(2)}</td>
          </tr>`,
      )}`,
    );

    this.#updateSortIndicators('cars');
  }

  #renderLocalStorage(): void {
    const mgr = this.#storeManager!;
    const entries = mgr.getLocalStorageStates();
    const tbody = this.querySelector<HTMLTableSectionElement>(
      '#storeLocalStorageBody',
    )!;
    const empty = this.querySelector<HTMLElement>('#storeLocalStorageEmpty')!;
    const table = tbody.closest('table')!;

    if (entries.length === 0) {
      empty.style.display = '';
      table.style.display = 'none';
      return;
    }

    empty.style.display = 'none';
    table.style.display = '';

    const sorted = this.#applySort(entries, 'localStorage', (e, key) => {
      switch (key) {
        case 'key':
          return e.key;
        case 'size':
          return e.size;
        case 'count':
          return e.count ?? -1;
        default:
          return '';
      }
    });
    setHtml(
      tbody,
      html`${sorted.map(
        (e) =>
          html` <tr>
            <td>${e.key}</td>
            <td>${spFormatSize(e.size)}</td>
            <td>${e.count ?? '-'}</td>
            <td class="store-actions">
              <button
                class="store-action-btn store-export-btn"
                data-key="${e.key}"
                title="Export"
              >
                <app-icon name="export"></app-icon>
              </button>
              <button
                class="store-action-btn store-delete-btn"
                data-key="${e.key}"
                title="Delete"
              >
                <app-icon name="trash"></app-icon>
              </button>
            </td>
          </tr>`,
      )}`,
    );

    tbody
      .querySelectorAll<HTMLButtonElement>('.store-export-btn')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          mgr.exportLocalStorageKey(btn.dataset.key!);
        });
      });

    tbody
      .querySelectorAll<HTMLButtonElement>('.store-delete-btn')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          if (confirm(`Delete localStorage key "${btn.dataset.key}"?`)) {
            mgr.deleteLocalStorageKey(btn.dataset.key!);
            this.#renderLocalStorage();
            this.#updateTabCounts();
          }
        });
      });
    this.#updateSortIndicators('localStorage');
  }

  /** Update the count badges in the tab buttons (selected/total, present/tracked). */
  #updateTabCounts(): void {
    const mgr = this.#storeManager;
    if (!mgr) return;

    const worlds = mgr.getAllWorlds();
    const cars = mgr.getAllCars();
    const activeWorldId = mgr.getActiveWorldId();
    const worldSel = worlds.some((w) => w.id === activeWorldId) ? 1 : 0;
    const activeCarIds = new Set(mgr.getActiveCarIds());
    const carSel = cars.filter((c) => activeCarIds.has(c.id)).length;
    const lsEntries = mgr.getLocalStorageStates();

    this.#setTabCount('worlds', `${worldSel}/${worlds.length}`);
    this.#setTabCount('cars', `${carSel}/${cars.length}`);
    this.#setTabCount(
      'localStorage',
      `${lsEntries.length}/${StoreManager.getTrackedKeyCount()}`,
    );
  }

  #setTabCount(tab: string, text: string): void {
    const span = this.querySelector<HTMLElement>(
      `.store-tab-count[data-count="${tab}"]`,
    );
    if (span) span.textContent = `(${text})`;
  }
}

customElements.define('store-panel', StorePanelElement);
