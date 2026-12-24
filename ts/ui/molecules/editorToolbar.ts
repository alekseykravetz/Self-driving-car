import { isPhoneLayout } from '../atoms/breakpoint.js';
import type { EditorType } from '../../world/types.js';
import {
  EDITOR_HINTS,
  EDITOR_PHONE_HINTS,
  EDITOR_TOOLBAR_TEMPLATE,
} from './editorToolbarTemplate.js';

export class EditorToolbarElement extends HTMLElement {
  #mode: EditorType = 'graph';
  #onModeChange: ((mode: EditorType) => void) | null = null;

  /** Rendered once: a reconnect keeps the DOM, state and listeners. */
  #rendered = false;

  connectedCallback(): void {
    if (this.#rendered) return;
    this.#rendered = true;
    this.id = 'editorToolbar';
    this.innerHTML = EditorToolbarElement.template;
    this.querySelectorAll<HTMLButtonElement>('.editor-mode-btn').forEach(
      (btn) => {
        btn.addEventListener('click', () => {
          this.#setActiveMode(btn.dataset.mode as EditorType);
        });
      },
    );
    this.highlightMode('graph');
  }

  #setActiveMode(mode: EditorType): void {
    this.highlightMode(mode);
    this.#onModeChange?.(mode);
  }

  setMode(mode: EditorType): void {
    this.#setActiveMode(mode);
  }

  /**
   * Highlight the active-mode button WITHOUT firing the mode-change listener.
   * Used when the mode is switched from elsewhere (e.g. a keyboard shortcut)
   * so the toolbar reflects state without re-triggering the switch.
   */
  highlightMode(mode: EditorType): void {
    this.#mode = mode;
    this.querySelectorAll<HTMLButtonElement>('.editor-mode-btn').forEach(
      (btn) => {
        const active = btn.dataset.mode === mode;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
        btn.querySelector('app-icon')?.toggleAttribute('animate', active);
      },
    );
    this.showHint(null);
  }

  /** Say something else above the bar; `null`: what the active tool does. */
  showHint(text: string | null): void {
    const hint = this.querySelector('.editor-hint');
    if (!hint) return;
    const phoneHint = isPhoneLayout() ? EDITOR_PHONE_HINTS[this.#mode] : null;
    hint.textContent = text ?? phoneHint ?? EDITOR_HINTS[this.#mode];
  }

  setModeChangeListener(listener: (mode: EditorType) => void): void {
    this.#onModeChange = listener;
  }

  static readonly template = EDITOR_TOOLBAR_TEMPLATE;
}

customElements.define('editor-toolbar', EditorToolbarElement);
