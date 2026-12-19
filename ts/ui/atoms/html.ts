/**
 * Escaping HTML template tag — the only sanctioned way to turn data into
 * markup.
 *
 * `.car` and `.world` files are shared between users, and their contents
 * (names, numbers that may really be strings) end up in tables and pickers.
 * Interpolating them into `innerHTML` would let a crafted file run script on
 * every later visit. So:
 *
 *   setHtml(tbody, html`<td>${car.name}</td>`);
 *
 * Every `${value}` is escaped unless it is itself a `SafeHtml` (a nested
 * `html` template) or an array of them. The type system does the policing:
 * `setHtml` accepts only `SafeHtml`, and a `SafeHtml` can only come from the
 * `html` tag or from `trustedHtml` (for markup that is a compile-time
 * constant of this codebase, e.g. the icon registry).
 */

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
  '`': '&#96;',
};

/** Escape a value for use in HTML text or inside a quoted attribute. */
export function escapeHtml(value: unknown): string {
  return String(value).replace(/[&<>"'`]/g, (ch) => ESCAPES[ch]);
}

/** Markup that is safe to assign to `innerHTML`. Create it with `html`. */
export class SafeHtml {
  readonly #markup: string;

  /** Use the `html` tag (or `trustedHtml`) instead of calling this. */
  constructor(markup: string) {
    this.#markup = markup;
  }

  toString(): string {
    return this.#markup;
  }
}

function render(value: unknown): string {
  if (value instanceof SafeHtml) return value.toString();
  if (Array.isArray(value)) return value.map(render).join('');
  if (value === null || value === undefined || value === false) return '';
  return escapeHtml(value);
}

/** Template tag: escapes every interpolation that is not already `SafeHtml`. */
export function html(
  strings: TemplateStringsArray,
  ...values: unknown[]
): SafeHtml {
  let out = strings[0];
  for (let i = 0; i < values.length; i++) {
    out += render(values[i]) + strings[i + 1];
  }
  return new SafeHtml(out);
}

/**
 * Wrap markup that is a constant of this codebase (never file or user data).
 * Named to stand out in review: every call site must be obviously static.
 */
export function trustedHtml(markup: string): SafeHtml {
  return new SafeHtml(markup);
}

/** Replace an element's content. The only place `innerHTML` takes data. */
export function setHtml(element: Element, content: SafeHtml): void {
  element.innerHTML = content.toString();
}
