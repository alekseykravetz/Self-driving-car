/**
 * Visible page-level failure message.
 *
 * A page that fails to boot, or whose frame loop stops on an exception, must
 * say so on screen — otherwise the only trace is one console line behind a
 * frozen canvas. One banner per page: a second call replaces the text.
 */

const BANNER_CLASS = 'page-error';

/** Message of an unknown thrown value, never empty. */
export function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  const text = String(error);
  return text || 'Unknown error';
}

/**
 * Logs `error` and shows `title` with the error's message in a banner at the
 * top of the page. Safe to call before `<body>` exists and without a DOM
 * (it then only logs).
 */
export function showPageError(title: string, error?: unknown): void {
  if (error === undefined) console.error(title);
  else console.error(title, error);
  if (typeof document === 'undefined' || !document.body) return;

  let banner = document.querySelector<HTMLElement>(`.${BANNER_CLASS}`);
  if (!banner) {
    banner = document.createElement('div');
    banner.className = BANNER_CLASS;
    banner.setAttribute('role', 'alert');
    document.body.appendChild(banner);
  }
  banner.replaceChildren();

  const heading = document.createElement('div');
  heading.className = 'page-error-title';
  heading.textContent = title;
  banner.appendChild(heading);

  if (error !== undefined) {
    const detail = document.createElement('div');
    detail.className = 'page-error-detail';
    detail.textContent = errorMessage(error);
    banner.appendChild(detail);
  }
}
