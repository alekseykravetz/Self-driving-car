import type { IconName } from '../atoms/iconRegistry.js';
import { html, setHtml } from '../atoms/html.js';

/** One button of the bottom navigation. */
export interface PhoneNavItem {
  id: string;
  icon: IconName;
  label: string;
  /** The page's main action: green, and never shown as selected. */
  primary?: boolean;
}

/**
 * <phone-nav> — the bottom navigation of a phone. The stylesheet shows it only
 * in the phone layout, and makes it as high as everything at the bottom of the
 * page (statistics, playback, buttons): its height is what the map leaves free.
 */
export class PhoneNavElement extends HTMLElement {
  #onSelect: ((id: string) => void) | null = null;

  /** Rendered once: a reconnect keeps the DOM, state and listeners. */
  #rendered = false;

  connectedCallback(): void {
    if (this.#rendered) return;
    this.#rendered = true;
    setHtml(this, html`<nav class="phone-nav" aria-label="Page"></nav>`);
    this.addEventListener('click', (e) => {
      const button = (e.target as Element).closest<HTMLElement>('[data-nav]');
      if (button) this.#onSelect?.(button.dataset.nav ?? '');
    });
  }

  setItems(items: readonly PhoneNavItem[]): void {
    const nav = this.querySelector<HTMLElement>('.phone-nav');
    if (!nav) return;
    setHtml(
      nav,
      html`${items.map(
        ({ id, icon, label, primary }) =>
          html`<button
            type="button"
            class="phone-nav-btn ${primary ? 'phone-nav-btn--primary' : ''}"
            data-nav="${id}"
          >
            <app-icon name="${icon}"></app-icon>
            <span>${label}</span>
          </button>`,
      )}`,
    );
    this.setSelected(null);
  }

  /** Mark the button whose sheet or tool is open; `null` for none. */
  setSelected(id: string | null): void {
    this.querySelectorAll<HTMLElement>(
      '.phone-nav-btn:not(.phone-nav-btn--primary)',
    ).forEach((button) =>
      button.setAttribute('aria-pressed', String(button.dataset.nav === id)),
    );
  }

  /** A button was pressed. The owner decides what is selected then. */
  setSelectListener(listener: (id: string) => void): void {
    this.#onSelect = listener;
  }
}

customElements.define('phone-nav', PhoneNavElement);
