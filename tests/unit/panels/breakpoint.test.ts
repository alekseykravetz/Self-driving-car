import { afterEach, describe, expect, it, vi } from 'vitest';
import { readSource } from '../../../scripts/sources.mjs';
import {
  PHONE_MAX_WIDTH,
  isPhoneLayout,
  onPhoneLayoutChange,
} from '../../../ts/ui/atoms/breakpoint.js';

/** The `@media (max-width: Npx)` blocks of a stylesheet: width and content. */
function mediaBlocks(css: string): { width: number; body: string }[] {
  return [...css.matchAll(/@media \(max-width: (\d+)px\) \{/g)].map((match) => {
    const start = match.index + match[0].length;
    let depth = 1;
    let end = start;
    while (depth > 0) {
      const char = css[end++];
      if (char === '{') depth++;
      else if (char === '}') depth--;
      else if (char === undefined) throw new Error('Unclosed @media');
    }
    return { width: Number(match[1]), body: css.slice(start, end) };
  });
}

describe('the phone breakpoint', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is the same number in the stylesheet and in the script', () => {
    const blocks = mediaBlocks(readSource('styles/pages/_mobile.css'));
    const isApp = ({ body }: { body: string }) =>
      /#simulatorLayout|#topControls|phone-nav|\.side-panel|#editorDock/.test(
        body,
      );
    const isLanding = ({ body }: { body: string }) =>
      /\.landing-|store-panel/.test(body);
    expect(blocks.filter(isApp).map((b) => b.width)).toEqual([PHONE_MAX_WIDTH]);
    // The landing page keeps its own, so the two must not share a block.
    expect(blocks.filter(isLanding).map((b) => b.width)).toEqual([1150, 768]);
  });

  it('asks the browser with that number', () => {
    const matchMedia = vi.fn(() => ({ matches: true }));
    vi.stubGlobal('window', { matchMedia });
    expect(isPhoneLayout()).toBe(true);
    expect(matchMedia).toHaveBeenCalledWith(
      `(max-width: ${PHONE_MAX_WIDTH}px)`,
    );
  });

  it('is off, and silent, where there is no matchMedia', () => {
    vi.stubGlobal('window', {});
    expect(isPhoneLayout()).toBe(false);
    expect(() => onPhoneLayoutChange(vi.fn())).not.toThrow();
  });

  it('tells when the layout changes', () => {
    let change: (e: { matches: boolean }) => void = () => {};
    vi.stubGlobal('window', {
      matchMedia: () => ({
        matches: false,
        addEventListener: (_: string, cb: typeof change) => (change = cb),
      }),
    });
    const listener = vi.fn();
    onPhoneLayoutChange(listener);
    change({ matches: true });
    expect(listener).toHaveBeenCalledWith(true);
  });
});
