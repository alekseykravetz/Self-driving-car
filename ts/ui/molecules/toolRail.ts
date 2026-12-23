/**
 * ToolRail — the behaviour of a rail of menu buttons inside `host`.
 *
 * A `.rail-btn[data-menu=x]` opens the `.tool-menu[data-menu=x]` beside it,
 * one menu at a time. A menu closes with its own rail button, with another
 * rail button or with its ✕, and with nothing else: a click on the map means
 * something to the page (pause, place a car), so it must not also close one.
 */
export class ToolRail {
  #host: HTMLElement;

  constructor(host: HTMLElement) {
    this.#host = host;
  }

  /** The open menu's name, or null. */
  get openMenu(): string | null {
    return this.#menus().find((menu) => !menu.hidden)?.dataset.menu ?? null;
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
    }
    this.#show(null);
  }

  open(name: string): void {
    this.#show(name);
  }

  close(): void {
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
    for (const menu of this.#menus()) menu.hidden = menu.dataset.menu !== name;
    for (const button of this.#buttons()) {
      const open = button.dataset.menu === name;
      button.setAttribute('aria-expanded', String(open));
      button.querySelector('app-icon')?.toggleAttribute('animate', open);
    }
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
