import { html, setHtml } from '../atoms/html.js';

/** One option of the active tool; it stays on until pressed again. */
export interface ToolOption {
  /** Id of the keyboard binding that does the same. */
  id: string;
  label: string;
  /** The key, as printed on it. */
  key: string;
  title: string;
}

/**
 * The options of the active tool, as a row of buttons above the tool bar.
 *
 * A press only asks: the owner decides, and shows the result with `setActive`.
 * The buttons carry `data-option`, not `id`: the Keys menu uses the binding
 * ids as element ids.
 */
export class ToolOptionsElement extends HTMLElement {
  #onPress: ((id: string, on: boolean) => void) | null = null;

  /** Rendered once: a reconnect keeps the DOM, state and listeners. */
  #rendered = false;

  connectedCallback(): void {
    if (this.#rendered) return;
    this.#rendered = true;
    setHtml(
      this,
      html`<div
        class="tool-options"
        role="group"
        aria-label="Options of the tool"
      ></div>`,
    );
    this.addEventListener('click', (e) => {
      const button = (e.target as Element).closest<HTMLElement>(
        '[data-option]',
      );
      if (!button) return;
      this.#onPress?.(
        button.dataset.option ?? '',
        !button.classList.contains('active'),
      );
    });
  }

  /** Replace the options; all start switched off. An empty list hides the row. */
  setOptions(options: ToolOption[]): void {
    this.hidden = options.length === 0;
    const row = this.querySelector<HTMLElement>('.tool-options');
    if (!row) return;
    setHtml(
      row,
      html`${options.map(
        (option) =>
          html`<button
            type="button"
            class="tool-option"
            data-option="${option.id}"
            aria-pressed="false"
            data-tooltip="${option.title}"
          >
            ${option.label} <kbd>${option.key}</kbd>
          </button>`,
      )}`,
    );
  }

  setActive(id: string, on: boolean): void {
    const button = this.#button(id);
    button?.classList.toggle('active', on);
    button?.setAttribute('aria-pressed', String(on));
  }

  /** `on` is the state the press asks for. */
  setPressListener(listener: (id: string, on: boolean) => void): void {
    this.#onPress = listener;
  }

  #button(id: string): HTMLElement | null {
    return this.querySelector<HTMLElement>(`[data-option="${id}"]`);
  }
}

customElements.define('tool-options', ToolOptionsElement);
