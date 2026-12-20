/**
 * What `<preview-simulator>` needs from the simulation it shows. The element
 * owns the canvas and its lifecycle; the page that declares it supplies the
 * engine, so this file imports nothing from a page directory.
 */
export interface PreviewEngine {
  /** Start (or resume) drawing. */
  activate(): Promise<void>;
  /** Stop drawing; the last frame stays on the canvas. */
  deactivate(): void;
  /** Re-fit the canvas buffer to its host box. */
  resize(): void;
}

/** Builds the engine for the element's canvas. */
export type PreviewEngineFactory = (canvas: HTMLCanvasElement) => PreviewEngine;

/**
 * Canvas lifecycle shell for the landing-page preview simulation.
 *
 * The engine is injected with {@link setEngineFactory} by the page entry
 * (`ts/landing/entry.ts`). Until then the element is an empty canvas and
 * `activate()` does nothing.
 */
export class PreviewSimulatorElement extends HTMLElement {
  #canvas: HTMLCanvasElement | null = null;
  #factory: PreviewEngineFactory | null = null;
  #engine: PreviewEngine | null = null;
  #resizeObserver: ResizeObserver | null = null;

  connectedCallback(): void {
    if (!this.#canvas) {
      this.#canvas = document.createElement('canvas');
      this.#canvas.className = 'preview-sim-canvas';
      this.appendChild(this.#canvas);
    }
    this.#createEngine();

    this.#resizeObserver ??= new ResizeObserver(() => this.#engine?.resize());
    this.#resizeObserver.observe(this);
    this.#engine?.resize();
  }

  disconnectedCallback(): void {
    this.#engine?.deactivate();
    this.#resizeObserver?.disconnect();
    this.#resizeObserver = null;
  }

  /**
   * Supplies the engine. May be called before or after the element is
   * connected; the engine is built once, for the element's one canvas.
   */
  setEngineFactory(factory: PreviewEngineFactory): void {
    this.#factory = factory;
    this.#createEngine();
    this.#engine?.resize();
  }

  activate(): Promise<void> {
    return this.#engine?.activate() ?? Promise.resolve();
  }

  deactivate(): void {
    this.#engine?.deactivate();
  }

  #createEngine(): void {
    if (this.#engine || !this.#factory || !this.#canvas) return;
    this.#engine = this.#factory(this.#canvas);
  }
}

customElements.define('preview-simulator', PreviewSimulatorElement);
