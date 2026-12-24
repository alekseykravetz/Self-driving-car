/**
 * The one width below which the app pages use their phone layout. The media
 * queries of `styles/pages/_mobile.css` repeat the number, because CSS cannot
 * read it (tests/unit/panels/breakpoint.test.ts compares them). The landing page
 * has a breakpoint of its own.
 */
export const PHONE_MAX_WIDTH = 899;

const phoneQuery = (): MediaQueryList | undefined =>
  window.matchMedia?.(`(max-width: ${PHONE_MAX_WIDTH}px)`);

/** Whether the page shows its phone layout now; a rotation can change it. */
export function isPhoneLayout(): boolean {
  return phoneQuery()?.matches ?? false;
}

/** Hear of every change between the two layouts, for the life of the page. */
export function onPhoneLayoutChange(listener: (phone: boolean) => void): void {
  phoneQuery()?.addEventListener('change', (e) => listener(e.matches));
}
