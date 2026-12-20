import { html, setHtml } from '../ui/atoms/html.js';
import { groupExhibits, resolveExhibit, type Exhibit } from './exhibit.js';

export interface GalleryPageParts {
  nav: HTMLElement;
  title: HTMLElement;
  note: HTMLElement;
  stage: HTMLElement;
}

/**
 * The component gallery: a list of exhibits and a stage showing one of them.
 * The exhibit is chosen by `?show=<id>`; a click in the list swaps it in
 * place (and removes the previous one, which is how an element's
 * `disconnectedCallback` gets exercised).
 */
export class GalleryPage {
  #parts: GalleryPageParts;
  #exhibits: readonly Exhibit[];
  #current: Exhibit | null = null;
  #cleanup: (() => void) | null = null;

  constructor(parts: GalleryPageParts, exhibits: readonly Exhibit[]) {
    this.#parts = parts;
    this.#exhibits = exhibits;
  }

  get current(): Exhibit | null {
    return this.#current;
  }

  start(): void {
    this.#renderNav();
    this.#parts.nav.addEventListener('click', (event) => {
      const link =
        event.target instanceof Element
          ? event.target.closest<HTMLAnchorElement>('a[data-exhibit]')
          : null;
      if (!link || event.ctrlKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      history.pushState(null, '', link.href);
      this.show(resolveExhibit(window.location.search, this.#exhibits));
    });
    window.addEventListener('popstate', () =>
      this.show(resolveExhibit(window.location.search, this.#exhibits)),
    );
    this.show(resolveExhibit(window.location.search, this.#exhibits));
  }

  show(exhibit: Exhibit): void {
    const { nav, title, note, stage } = this.#parts;
    this.#cleanup?.();
    this.#cleanup = null;
    stage.replaceChildren();

    this.#current = exhibit;
    title.textContent = exhibit.title;
    note.textContent = exhibit.note;
    stage.classList.toggle(
      'gallery-stage--canvas',
      exhibit.backdrop === 'canvas',
    );
    stage.dataset.exhibit = exhibit.id;
    stage.dataset.tag = exhibit.tag ?? '';
    for (const link of nav.querySelectorAll('a[data-exhibit]')) {
      if (link.getAttribute('data-exhibit') === exhibit.id) {
        link.setAttribute('aria-current', 'page');
      } else {
        link.removeAttribute('aria-current');
      }
    }
    document.title = `${exhibit.title} — Component gallery`;

    this.#cleanup = exhibit.mount(stage) ?? null;
  }

  #renderNav(): void {
    setHtml(
      this.#parts.nav,
      html`${groupExhibits(this.#exhibits).map(
        ({ group, exhibits }) => html`
          <h2>${group}</h2>
          ${exhibits.map(
            (e) =>
              html`<a href="?show=${e.id}" data-exhibit="${e.id}"
                >${e.title}</a
              >`,
          )}
        `,
      )}`,
    );
  }
}
