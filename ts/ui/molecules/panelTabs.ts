/**
 * PanelTabs — the behaviour of the tabs of a side panel inside `host`.
 *
 * A `[data-tab=x]` button shows the `[data-tab-panel=x]` section and hides the
 * others. The host writes the markup; this class adds the tab semantics, so
 * the two cannot disagree. Every tab stays in the Tab-key order: pages use the
 * arrow keys to drive.
 */
export class PanelTabs {
  #tabs: HTMLButtonElement[];
  #panels: HTMLElement[];
  #selected = '';
  #changeListener: (id: string) => void = () => {};

  /** Selects the first tab. Build it after the host has rendered. */
  constructor(host: HTMLElement) {
    this.#tabs = [...host.querySelectorAll<HTMLButtonElement>('[data-tab]')];
    this.#panels = [...host.querySelectorAll<HTMLElement>('[data-tab-panel]')];

    for (const tab of this.#tabs) {
      const id = tab.dataset.tab ?? '';
      const panel = this.#panels.find((p) => p.dataset.tabPanel === id);
      if (!panel) throw new Error(`Tab "${id}" has no [data-tab-panel]`);
      tab.id = `panelTab-${id}`;
      panel.id = `panelTabPanel-${id}`;
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-controls', panel.id);
      tab.parentElement?.setAttribute('role', 'tablist');
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', tab.id);
      tab.addEventListener('click', () => this.select(id));
    }
    const first = this.#tabs[0]?.dataset.tab;
    if (first) this.#show(first);
  }

  get selected(): string {
    return this.#selected;
  }

  /** Open a tab; the listener hears of it only when it was not open yet. */
  select(id: string): void {
    if (id === this.#selected) return;
    if (!this.#tabs.some((tab) => tab.dataset.tab === id)) return;
    this.#show(id);
    this.#changeListener(id);
  }

  setChangeListener(listener: (id: string) => void): void {
    this.#changeListener = listener;
  }

  #show(id: string): void {
    this.#selected = id;
    for (const tab of this.#tabs) {
      const open = tab.dataset.tab === id;
      tab.setAttribute('aria-selected', String(open));
      tab.querySelector('app-icon')?.toggleAttribute('animate', open);
    }
    for (const panel of this.#panels) {
      panel.hidden = panel.dataset.tabPanel !== id;
    }
  }
}
