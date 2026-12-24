import type { PhoneNavElement, PhoneNavItem } from '../molecules/phoneNav.js';
import type { WorldSetupElement } from './worldSetup.js';

/** A navigation button: it opens a tab or a menu as a sheet, or runs at once. */
export type PhoneNavEntry = PhoneNavItem &
  ({ tab: string } | { menu: string } | { run: () => void });

/** The side panel of the page, which is one of the sheets. */
export interface SheetPanel {
  /** The `.side-panel` element. */
  element: HTMLElement;
  selectTab(tab: string): void;
}

const TOOLS: PhoneNavItem = { id: 'tools', icon: 'gear', label: 'Tools' };

/**
 * PhoneSheets — what the buttons of <phone-nav> open. The sheets are the side
 * panel, the tool rail and its menus: the same elements as on a computer, put
 * at the bottom by the stylesheet (`.sheet-open`). One is open at a time; its
 * own button or its ✕ closes it. In a wide window the class changes nothing.
 */
export class PhoneSheets {
  #nav: PhoneNavElement;
  #setup: WorldSetupElement;
  #entries: readonly PhoneNavEntry[];
  #panel: SheetPanel | null;
  /** The button that opened the panel; `null` = the panel is closed. */
  #panelItem: string | null = null;
  /** What is selected while no sheet is open (the editor's active tool). */
  #resting: string | null = null;
  #onPanelChange: () => void = () => {};

  constructor(
    nav: PhoneNavElement,
    setup: WorldSetupElement,
    entries: readonly PhoneNavEntry[],
    panel: SheetPanel | null = null,
  ) {
    this.#nav = nav;
    this.#setup = setup;
    this.#entries = entries;
    this.#panel = panel;
    nav.setItems([...entries, TOOLS]);
    nav.setSelectListener((id) => this.#press(id));
    setup.setToolsChangeListener(() => {
      const { openMenu, toolsOpen, controlsHidden } = setup;
      if (openMenu || toolsOpen || controlsHidden) this.#setPanel(null);
      this.#show();
    });
    panel?.element
      .querySelector('.sheet-close')
      ?.addEventListener('click', () => this.#setPanel(null));
  }

  get panelOpen(): boolean {
    return this.#panelItem !== null;
  }

  /** The side panel was opened or closed as a sheet. */
  setPanelChangeListener(listener: () => void): void {
    this.#onPanelChange = listener;
  }

  setResting(id: string | null): void {
    this.#resting = id;
    this.#show();
  }

  close(): void {
    this.#setPanel(null);
    this.#setup.closeTools();
  }

  #press(id: string): void {
    const setup = this.#setup;
    if (id === TOOLS.id) {
      if (this.#selected() === id) setup.closeTools();
      else setup.openTools();
      return;
    }
    const entry = this.#entries.find((e) => e.id === id);
    if (!entry) return;
    if ('run' in entry) {
      entry.run();
    } else if ('menu' in entry) {
      if (setup.openMenu === entry.menu) setup.closeTools();
      else setup.openTools(entry.menu);
    } else if (this.#panelItem === id) {
      this.#setPanel(null);
    } else {
      setup.closeTools();
      this.#panel?.selectTab(entry.tab);
      this.#setPanel(id);
    }
  }

  #setPanel(item: string | null): void {
    if (this.#panelItem === item) return;
    this.#panelItem = item;
    this.#panel?.element.classList.toggle('sheet-open', item !== null);
    this.#show();
    this.#onPanelChange();
  }

  #selected(): string | null {
    const { openMenu, toolsOpen } = this.#setup;
    if (this.#panelItem) return this.#panelItem;
    if (openMenu) {
      const own = this.#entries.find((e) => 'menu' in e && e.menu === openMenu);
      return own?.id ?? TOOLS.id;
    }
    return toolsOpen ? TOOLS.id : this.#resting;
  }

  #show(): void {
    this.#nav.setSelected(this.#selected());
  }
}
