import type { UnifiedWorldEntry } from '../../store/types.js';
import { StoreManager } from '../../store/storeManager.js';
import type { CarInfo } from '../../car/car.js';
import { readCarFile } from '../../car/loader/carLoader.js';
import { stripFileExtension } from '../../math/serialization.js';
import { html, setHtml } from '../atoms/html.js';

/** Shown when a loaded file does not fit in browser storage. */
function sessionOnlyMessage(fileName: string): string {
  return (
    `"${fileName}" is too large to keep in browser storage. ` +
    'You can use it now, but it will be gone when this page reloads.'
  );
}
import { readWorldFile } from '../../world/loader/worldLoader.js';

export class ToolbarAssetSelectors {
  #carSelectMode: 'multi' | 'single' = 'multi';
  #selectOnWorldFileLoad = false;
  #selectorsReady = false;
  #onWorldSelected: ((entry: UnifiedWorldEntry | null) => void) | null = null;
  #onCarsSelected: ((cars: CarInfo[]) => void) | null = null;

  #host: HTMLElement;
  #bound = false;
  #closePickers = (): void => {
    this.#host.querySelectorAll<HTMLElement>('.asset-popover').forEach((p) => {
      p.hidden = true;
    });
  };

  constructor(host: HTMLElement) {
    this.#host = host;
  }

  configureSelectors(opts: {
    carMode?: 'multi' | 'single';
    selectOnWorldFileLoad?: boolean;
    onWorldSelected?: (entry: UnifiedWorldEntry | null) => void;
    onCarsSelected?: (cars: CarInfo[]) => void;
  }): void {
    this.#carSelectMode = opts.carMode ?? 'multi';
    this.#selectOnWorldFileLoad = opts.selectOnWorldFileLoad ?? false;
    this.#onWorldSelected = opts.onWorldSelected ?? null;
    this.#onCarsSelected = opts.onCarsSelected ?? null;
    this.#selectorsReady = true;

    const selected = this.#host.querySelector('[data-group="selected"]');
    if (selected) (selected as HTMLElement).style.display = '';

    // Bound once: a second configure call only changes the options above.
    if (!this.#bound) {
      this.#bound = true;
      this.#bindPicker('loadWorldBtn', 'worldPicker');
      this.#bindPicker('loadCarBtn', 'carPicker');
      this.#bindWorldFileInput();
      this.#bindCarFileInput();
      this.connect();
    }

    this.refreshWorldList();
    this.refreshCarList();
    this.#updateSelectedDisplay();
  }

  /**
   * Start closing the pickers on a click anywhere on the page — the one
   * listener registered outside the host. Safe to call again (the host does
   * so on every connect); a no-op until the pickers are configured.
   */
  connect(): void {
    if (this.#bound) document.addEventListener('click', this.#closePickers);
  }

  /** Remove the page-level listener (the host left the document). */
  disconnect(): void {
    document.removeEventListener('click', this.#closePickers);
  }

  setCarSelectorMode(mode: 'multi' | 'single'): void {
    this.#carSelectMode = mode;
    if (this.#selectorsReady) this.refreshCarList();
  }

  /** Hide the "Selected car(s)" row (e.g. in the world editor). */
  hideSelectedCarRow(): void {
    const row = this.#host.querySelector<HTMLElement>(
      '[data-selected-row="car"]',
    );
    if (row) row.style.display = 'none';
  }

  /** Hide the "Selected world" row (e.g. in simple-mode training). */
  hideSelectedWorldRow(): void {
    const row = this.#host.querySelector<HTMLElement>(
      '[data-selected-row="world"]',
    );
    if (row) row.style.display = 'none';
  }

  getSelectedCars(): CarInfo[] {
    return StoreManager.getActiveCars();
  }

  refreshWorldList(): void {
    const list = this.#host.querySelector('#worldPickerList');
    if (!list) return;
    const worlds = StoreManager.getAllWorlds();
    const activeId = StoreManager.getActiveWorldId();

    if (worlds.length === 0) {
      list.innerHTML = '<div class="asset-empty">No worlds</div>';
      return;
    }

    setHtml(
      list,
      html`${worlds.map(
        (w) =>
          html` <label class="asset-item">
            <input
              type="radio"
              name="wt-world"
              value="${w.id}"
              ${w.id === activeId ? 'checked' : ''}
            />
            <span class="asset-item-name" title="${w.name}"
              >${stripFileExtension(w.name)}</span
            >
            <span class="asset-item-src">${w.source}</span>
          </label>`,
      )}`,
    );

    list
      .querySelectorAll<HTMLInputElement>('input[name="wt-world"]')
      .forEach((radio) => {
        radio.addEventListener('change', () => {
          if (radio.checked) void this.#selectWorld(radio.value);
        });
      });
  }

  refreshCarList(): void {
    const list = this.#host.querySelector('#carPickerList');
    if (!list) return;
    const cars = StoreManager.getAllCars();
    const activeIds = new Set(StoreManager.getActiveCarIds());
    const inputType = this.#carSelectMode === 'single' ? 'radio' : 'checkbox';

    if (cars.length === 0) {
      list.innerHTML = '<div class="asset-empty">No cars</div>';
      return;
    }

    setHtml(
      list,
      html`${cars.map(
        (c) =>
          html` <label class="asset-item">
            <input
              type="${inputType}"
              name="wt-car"
              value="${c.id}"
              ${activeIds.has(c.id) ? 'checked' : ''}
            />
            <span class="asset-item-name" title="${c.name}"
              >${stripFileExtension(c.name)}</span
            >
            <span class="asset-item-src">${c.source}</span>
          </label>`,
      )}`,
    );

    list
      .querySelectorAll<HTMLInputElement>('input[name="wt-car"]')
      .forEach((input) => {
        input.addEventListener('change', () => this.#onCarInputChange(input));
      });
  }

  /**
   * Select a world. A bundled world's body is fetched on first use, so the
   * page is told (`onWorldSelected`) once the body is there. If it cannot be
   * loaded the previous selection is restored and the user is told.
   */
  async #selectWorld(id: string): Promise<void> {
    const mgr = StoreManager.getInstance();
    const previousId = StoreManager.getActiveWorldId();
    mgr?.setActiveWorldId(id);
    this.#updateSelectedDisplay();

    const entry = await StoreManager.loadWorldEntry(id);
    // A later pick made while this one was loading wins.
    if (StoreManager.getActiveWorldId() !== id) return;

    if (!entry) {
      const name =
        StoreManager.getAllWorlds().find((w) => w.id === id)?.name ?? id;
      if (previousId && previousId !== id) mgr?.setActiveWorldId(previousId);
      this.refreshWorldList();
      this.#updateSelectedDisplay();
      alert(`"${name}" could not be loaded.`);
      return;
    }
    if (this.#onWorldSelected) this.#onWorldSelected(entry);
  }

  #onCarInputChange(input: HTMLInputElement): void {
    const mgr = StoreManager.getInstance();
    if (!mgr) return;
    if (this.#carSelectMode === 'single') {
      mgr.setActiveCarIds(input.checked ? [input.value] : []);
    } else {
      mgr.toggleActiveCarId(input.value);
    }
    this.#updateSelectedDisplay();
    if (this.#onCarsSelected) this.#onCarsSelected(mgr.getActiveCars());
  }

  #updateSelectedDisplay(): void {
    const worldEl = this.#host.querySelector('#selectedWorldName');
    if (worldEl) {
      const rawName = StoreManager.getActiveWorldName() ?? null;
      worldEl.textContent = rawName ? stripFileExtension(rawName) : 'No world';
    }
    const carEl = this.#host.querySelector<HTMLElement>('#selectedCarNames');
    if (carEl) {
      const names = StoreManager.getActiveCarNames();
      if (names.length === 0) {
        carEl.textContent = 'No car';
        carEl.removeAttribute('title');
      } else if (names.length === 1) {
        carEl.textContent = stripFileExtension(names[0]);
        carEl.removeAttribute('title');
      } else {
        carEl.textContent = `${names.length} car selected`;
        carEl.title = names.map(stripFileExtension).join('\n');
      }
    }
  }

  #bindPicker(buttonId: string, popoverId: string): void {
    const btn = this.#host.querySelector(`#${buttonId}`) as HTMLElement | null;
    const popover = this.#host.querySelector(
      `#${popoverId}`,
    ) as HTMLElement | null;
    if (!btn || !popover) return;

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const isOpen = !popover.hidden;
      this.#host
        .querySelectorAll<HTMLElement>('.asset-popover')
        .forEach((p) => {
          p.hidden = true;
        });
      popover.hidden = isOpen;
    });

    popover.addEventListener('click', (e) => e.stopPropagation());
  }

  #bindWorldFileInput(): void {
    const input = this.#host.querySelector(
      '#loadWorldInput',
    ) as HTMLInputElement | null;
    if (!input) return;
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const parsed = readWorldFile(reader.result as string);
        if (!parsed.ok) {
          alert(`"${file.name}" was not loaded: ${parsed.error}.`);
        } else {
          const entry = StoreManager.getInstance()?.addLoadedWorld(
            file.name,
            parsed.value,
          );
          this.refreshWorldList();
          if (entry?.persisted === false) alert(sessionOnlyMessage(file.name));
          if (entry && this.#selectOnWorldFileLoad) {
            void this.#selectWorld(entry.id);
          }
        }
        input.value = '';
      };
      reader.readAsText(file);
    });
  }

  #bindCarFileInput(): void {
    const input = this.#host.querySelector(
      '#loadCarInput',
    ) as HTMLInputElement | null;
    if (!input) return;
    input.addEventListener('change', () => {
      const files = Array.from(input.files ?? []);
      if (files.length === 0) return;
      let pending = files.length;
      for (const file of files) {
        const reader = new FileReader();
        reader.onload = () => {
          const parsed = readCarFile(reader.result as string);
          if (!parsed.ok) {
            alert(`"${file.name}" was not loaded: ${parsed.error}.`);
          } else {
            const entry = StoreManager.getInstance()?.addLoadedCar(
              file.name,
              parsed.value,
            );
            if (entry?.persisted === false)
              alert(sessionOnlyMessage(file.name));
          }
          if (--pending === 0) {
            this.refreshCarList();
            input.value = '';
          }
        };
        reader.readAsText(file);
      }
    });
  }
}
