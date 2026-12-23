/** Size limits of a card, in CSS pixels. */
export interface CardSizes {
  start: CardSize;
  /** What the size button switches to. */
  large: CardSize;
  min: CardSize;
  max: CardSize;
}

export interface CardSize {
  width: number;
  height: number;
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/**
 * ResizableCard — lets the user resize a card that is fixed at its top-right
 * corner: a handle at its bottom-left corner to drag, and a button that
 * switches between the start size and a large one, for keyboard and touch.
 *
 * The size is kept while the card is closed. How much room the page has is the
 * stylesheet's part (`max-width`, `max-height`), so a smaller window needs no
 * listener here.
 */
export class ResizableCard {
  #host: HTMLElement;
  #button: HTMLElement;
  #sizes: CardSizes;
  #size: CardSize;
  #open = false;

  constructor(
    host: HTMLElement,
    handle: HTMLElement,
    button: HTMLElement,
    sizes: CardSizes,
  ) {
    this.#host = host;
    this.#button = button;
    this.#sizes = sizes;
    this.#size = sizes.start;
    button.addEventListener('click', () =>
      this.#resize(this.#isLarger ? sizes.start : sizes.large),
    );
    this.#initHandle(handle);
    this.#showButton();
  }

  /** Give the host the size of the card, or its own size back. */
  setOpen(open: boolean): void {
    this.#open = open;
    this.#apply();
  }

  get #isLarger(): boolean {
    const { start } = this.#sizes;
    return this.#size.width > start.width || this.#size.height > start.height;
  }

  #initHandle(handle: HTMLElement): void {
    // The pointer is captured, so the drag goes on outside the handle and
    // nothing is registered on the window.
    let from: { x: number; y: number; size: CardSize } | null = null;
    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      // What is on the screen: the window may allow less than the kept size.
      const { width, height } = this.#host.getBoundingClientRect();
      from = { x: e.clientX, y: e.clientY, size: { width, height } };
    });
    handle.addEventListener('pointermove', (e) => {
      if (!from) return;
      this.#resize({
        width: from.size.width + from.x - e.clientX,
        height: from.size.height + e.clientY - from.y,
      });
    });
    const end = (): void => {
      from = null;
    };
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  }

  #resize({ width, height }: CardSize): void {
    const { min, max } = this.#sizes;
    this.#size = {
      width: clamp(width, min.width, max.width),
      height: clamp(height, min.height, max.height),
    };
    this.#apply();
    this.#showButton();
  }

  #apply(): void {
    const { style } = this.#host;
    style.width = this.#open ? `${this.#size.width}px` : '';
    style.height = this.#open ? `${this.#size.height}px` : '';
  }

  #showButton(): void {
    this.#button.textContent = this.#isLarger ? 'Smaller' : 'Larger';
  }
}
