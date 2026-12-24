/**
 * ToolRail — the behaviour of a rail of menu buttons inside `host`.
 *
 * A `.rail-btn[data-menu=x]` opens the `.tool-menu[data-menu=x]` beside it,
 * one menu at a time. A menu closes with its own rail button, with another
 * rail button or with its ✕, and with nothing else: a click on the map means
 * something to the page (pause, place a car), so it must not also close one.
 *
 * On a phone the rail itself is a sheet that is opened and closed
 * (`toolsOpen`), and a menu takes its place; "All tools" goes back to it.
 */
export class ToolRail {
  #host: HTMLElement;
  #toolsOpen = false;
  #changeListener: () => void = () => {};

  constructor(host: HTMLElement) {
    this.#host = host;
  }

  /** The open menu's name, or null. */
  get openMenu(): string | null {
    return this.#menus().find((menu) => !menu.hidden)?.dataset.menu ?? null;
  }

  /** The rail is open as a sheet. Without effect where it is always shown. */
  get toolsOpen(): boolean {
    return this.#toolsOpen;
  }

  /** Hear of every menu or tools sheet that opens or closes. */
  setChangeListener(listener: () => void): void {
    this.#changeListener = listener;
  }

  /** Wire the buttons. Call once, after the host has rendered. */
  init(): void {
    for (const button of this.#buttons()) {
      button.addEventListener('click', () => {
        const name = button.dataset.menu ?? '';
        if (this.openMenu === name) this.close();
        else this.open(name);
      });
    }
    for (const menu of this.#menus()) {
      menu.querySelector('.tool-menu-close')?.addEventListener('click', () => {
        this.close();
        this.#buttons()
          .find((button) => button.dataset.menu === menu.dataset.menu)
          ?.focus();
      });
      menu
        .querySelector('.tool-menu-back')
        ?.addEventListener('click', () => this.openTools());
    }
    this.#host
      .querySelector('.tool-rail .tool-menu-close')
      ?.addEventListener('click', () => this.close());
    this.#show(null);
  }

  open(name: string): void {
    this.#toolsOpen = false;
    this.#show(name);
  }

  /** Open the rail as a sheet, in the place of an open menu. */
  openTools(): void {
    this.#toolsOpen = true;
    this.#show(null);
  }

  close(): void {
    this.#toolsOpen = false;
    this.#show(null);
  }

  /**
   * Hide the button of every menu that has nothing to show (its groups are
   * hidden and its slot is empty on this page). Call after groups change.
   */
  sync(): void {
    for (const menu of this.#menus()) {
      const empty = !hasContent(menu);
      if (empty) menu.hidden = true;
      for (const button of this.#buttons()) {
        if (button.dataset.menu === menu.dataset.menu) button.hidden = empty;
      }
    }
    this.#show(this.openMenu);
  }

  #show(name: string | null): void {
    this.#host
      .querySelector('.tool-rail')
      ?.classList.toggle('sheet-open', this.#toolsOpen);
    for (const menu of this.#menus()) menu.hidden = menu.dataset.menu !== name;
    for (const button of this.#buttons()) {
      const open = button.dataset.menu === name;
      button.setAttribute('aria-expanded', String(open));
      button.querySelector('app-icon')?.toggleAttribute('animate', open);
    }
    this.#changeListener();
  }

  #buttons(): HTMLElement[] {
    return [...this.#host.querySelectorAll<HTMLElement>('.rail-btn')];
  }

  #menus(): HTMLElement[] {
    return [...this.#host.querySelectorAll<HTMLElement>('.tool-menu')];
  }
}

/** A group or a slotted toolbar that the page has not hidden. */
function hasContent(menu: HTMLElement): boolean {
  const parts = menu.querySelectorAll<HTMLElement>(
    '.controls-group[data-group], [data-slot-name] > *',
  );
  return [...parts].some((part) => part.style.display !== 'none');
}
