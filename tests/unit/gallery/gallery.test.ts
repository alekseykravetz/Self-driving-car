// @vitest-environment jsdom
/// <reference types="vite/client" />
/**
 * The component gallery (`html/gallery.html`): the exhibit list is complete
 * and well-formed, the page swaps exhibits cleanly, and every exhibit mounts.
 * The browser test (`tests/e2e/gallery.spec.ts`) checks the same in Chrome.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EXHIBITS } from '../../../ts/gallery/exhibits.js';
import {
  EXHIBIT_GROUPS,
  groupExhibits,
  resolveExhibit,
  type Exhibit,
} from '../../../ts/gallery/exhibit.js';
import { GalleryPage } from '../../../ts/gallery/galleryPage.js';
import { iconsByCategory } from '../../../ts/gallery/iconExhibits.js';
import { ALL_ICON_NAMES, metaFor } from '../../../ts/gallery/iconMeta.js';
import {
  readTokens,
  tokensWithPrefix,
} from '../../../ts/gallery/tokenExhibit.js';
import { AppIconElement } from '../../../ts/ui/atoms/appIcon.js';
import { ICON_REGISTRY } from '../../../ts/ui/atoms/iconRegistry.js';

const stored = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (key: string) => stored.get(key) ?? null,
  setItem: (key: string, value: string) => void stored.set(key, value),
  removeItem: (key: string) => void stored.delete(key),
  clear: () => stored.clear(),
});
vi.stubGlobal(
  'ResizeObserver',
  class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  },
);
// <store-panel> and <world-setup> start the store, which fetches manifests.
vi.stubGlobal(
  'fetch',
  vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) })),
);

/** Every tag registered by a file under `ts/ui/`, read from the source. */
const UI_SOURCES = import.meta.glob<string>('../../../ts/ui/**/*.ts', {
  query: '?raw',
  import: 'default',
  eager: true,
});
const REGISTERED_TAGS = Object.values(UI_SOURCES)
  .flatMap((source) => [
    ...source.matchAll(/customElements\.define\(\s*['"]([a-z-]+)['"]/g),
  ])
  .map((match) => match[1])
  .sort();

function exhibit(id: string, overrides: Partial<Exhibit> = {}): Exhibit {
  return {
    id,
    group: 'Atoms',
    title: `Title of ${id}`,
    note: `Note of ${id}`,
    mount: (stage) => void stage.append(document.createElement('p')),
    ...overrides,
  };
}

function pageParts(): {
  nav: HTMLElement;
  title: HTMLElement;
  note: HTMLElement;
  stage: HTMLElement;
} {
  const parts = {
    nav: document.createElement('nav'),
    title: document.createElement('h2'),
    note: document.createElement('p'),
    stage: document.createElement('div'),
  };
  document.body.replaceChildren(...Object.values(parts));
  return parts;
}

beforeEach(() => {
  stored.clear();
  document.body.replaceChildren();
  history.replaceState(null, '', '/html/gallery.html');
});

describe('the exhibit list', () => {
  it('gives every exhibit a unique, URL-safe id', () => {
    const ids = EXHIBITS.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z][a-z0-9-]*$/);
  });

  it('gives every exhibit a title, a note and a known group', () => {
    for (const e of EXHIBITS) {
      expect(e.title.trim(), e.id).not.toBe('');
      expect(e.note.trim(), e.id).not.toBe('');
      expect(EXHIBIT_GROUPS, e.id).toContain(e.group);
    }
  });

  it('shows every custom element registered under ts/ui/', () => {
    expect(REGISTERED_TAGS.length).toBeGreaterThanOrEqual(16);
    const shown = EXHIBITS.flatMap((e) => (e.tag ? [e.tag] : [])).sort();
    expect(shown).toEqual(REGISTERED_TAGS);
  });

  it('files an element exhibit under the tier its source folder names', () => {
    const tierOf = new Map<string, string>();
    for (const [path, source] of Object.entries(UI_SOURCES)) {
      const tier = /\/ui\/(atoms|molecules|organisms)\//.exec(path)?.[1];
      for (const m of source.matchAll(
        /customElements\.define\(\s*['"]([a-z-]+)['"]/g,
      )) {
        tierOf.set(m[1], tier ?? '');
      }
    }
    for (const e of EXHIBITS) {
      if (!e.tag || e.group === 'Foundations') continue;
      expect(e.group.toLowerCase(), e.tag).toBe(tierOf.get(e.tag));
    }
  });
});

describe('resolveExhibit', () => {
  const list = [exhibit('one'), exhibit('two')];

  it('returns the exhibit the URL names', () => {
    expect(resolveExhibit('?show=two', list).id).toBe('two');
  });

  it('falls back to the first exhibit', () => {
    expect(resolveExhibit('', list).id).toBe('one');
    expect(resolveExhibit('?show=nope', list).id).toBe('one');
    expect(resolveExhibit('?other=two', list).id).toBe('one');
  });
});

describe('groupExhibits', () => {
  it('orders groups as EXHIBIT_GROUPS and drops the empty ones', () => {
    const groups = groupExhibits([
      exhibit('m', { group: 'Molecules' }),
      exhibit('a', { group: 'Atoms' }),
      exhibit('m2', { group: 'Molecules' }),
    ]);
    expect(groups.map((g) => g.group)).toEqual(['Atoms', 'Molecules']);
    expect(groups[1].exhibits.map((e) => e.id)).toEqual(['m', 'm2']);
  });

  it('keeps every real exhibit exactly once', () => {
    const grouped = groupExhibits(EXHIBITS).flatMap((g) => g.exhibits);
    expect(grouped).toHaveLength(EXHIBITS.length);
    expect(new Set(grouped).size).toBe(EXHIBITS.length);
  });
});

describe('GalleryPage', () => {
  it('lists the exhibits by group and opens the one in the URL', () => {
    history.replaceState(null, '', '/html/gallery.html?show=two');
    const parts = pageParts();
    const page = new GalleryPage(parts, [
      exhibit('one'),
      exhibit('two', { group: 'Molecules', tag: 'x-two', backdrop: 'canvas' }),
    ]);
    page.start();

    expect(
      [...parts.nav.querySelectorAll('h2')].map((h) => h.textContent),
    ).toEqual(['Atoms', 'Molecules']);
    const links = [...parts.nav.querySelectorAll('a')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      '?show=one',
      '?show=two',
    ]);
    expect(page.current?.id).toBe('two');
    expect(parts.title.textContent).toBe('Title of two');
    expect(parts.note.textContent).toBe('Note of two');
    expect(parts.stage.dataset.exhibit).toBe('two');
    expect(parts.stage.dataset.tag).toBe('x-two');
    expect(parts.stage.classList.contains('gallery-stage--canvas')).toBe(true);
    expect(links.map((a) => a.getAttribute('aria-current'))).toEqual([
      null,
      'page',
    ]);
    expect(document.title).toContain('Title of two');
  });

  it('empties the stage and runs the cleanup of the exhibit it replaces', () => {
    const parts = pageParts();
    const cleanup = vi.fn();
    const first = exhibit('one', {
      backdrop: 'canvas',
      mount: (stage) => {
        stage.append(document.createElement('section'));
        return cleanup;
      },
    });
    const second = exhibit('two');
    const page = new GalleryPage(parts, [first, second]);
    page.start();
    expect(parts.stage.querySelector('section')).not.toBeNull();
    expect(cleanup).not.toHaveBeenCalled();

    page.show(second);
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(parts.stage.querySelector('section')).toBeNull();
    expect(parts.stage.children).toHaveLength(1);
    expect(parts.stage.classList.contains('gallery-stage--canvas')).toBe(false);
    expect(parts.stage.dataset.tag).toBe('');

    page.show(first);
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it('switches in place on a click and follows the back button', () => {
    const parts = pageParts();
    const page = new GalleryPage(parts, [exhibit('one'), exhibit('two')]);
    page.start();
    expect(page.current?.id).toBe('one');

    const link = parts.nav.querySelector<HTMLAnchorElement>(
      'a[data-exhibit="two"]',
    )!;
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    link.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    expect(page.current?.id).toBe('two');
    expect(window.location.search).toBe('?show=two');

    history.replaceState(null, '', '/html/gallery.html?show=one');
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(page.current?.id).toBe('one');
  });

  it('leaves a modified click to the browser (open in a new tab)', () => {
    const parts = pageParts();
    const page = new GalleryPage(parts, [exhibit('one'), exhibit('two')]);
    page.start();
    const link = parts.nav.querySelector('a[data-exhibit="two"]')!;
    // jsdom does not navigate; the page must simply not handle the click.
    link.addEventListener('click', (e) => e.preventDefault(), { once: true });
    link.dispatchEvent(
      new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        ctrlKey: true,
      }),
    );
    expect(page.current?.id).toBe('one');
    expect(window.location.search).toBe('');
  });
});

describe('every exhibit', () => {
  // The preview needs a 2D canvas and the bundled world, which jsdom lacks;
  // the browser test mounts it.
  const mountable = EXHIBITS.filter((e) => e.id !== 'preview-simulator');

  beforeEach(() => {
    // The page's entry registers <app-icon>; the tokens come from its CSS.
    expect(customElements.get('app-icon')).toBe(AppIconElement);
    const style = document.createElement('style');
    style.textContent = ':root { --color-bg-app: #0f0f14; --space-1: 4px; }';
    document.head.replaceChildren(style);
  });

  it.each(mountable.map((e) => [e.id, e] as const))(
    '%s mounts, fills the stage and unmounts',
    (_id, e) => {
      const stage = document.createElement('div');
      document.body.append(stage);
      const cleanup = e.mount(stage);
      expect(stage.childElementCount).toBeGreaterThan(0);
      if (e.tag) {
        const element = stage.querySelector(e.tag);
        expect(element).not.toBeNull();
        expect(element).toBeInstanceOf(customElements.get(e.tag)!);
      }
      cleanup?.();
      stage.remove();
    },
  );
});

describe('icon exhibits', () => {
  it('lists every registered icon exactly once across the categories', () => {
    const listed = iconsByCategory().flatMap((group) => group.names);
    expect([...listed].sort()).toEqual(Object.keys(ICON_REGISTRY).sort());
    expect(ALL_ICON_NAMES).toHaveLength(Object.keys(ICON_REGISTRY).length);
  });

  it('describes every icon', () => {
    for (const name of ALL_ICON_NAMES) {
      expect(metaFor(name).desc.trim(), name).not.toBe('');
      expect(metaFor(name).category.trim(), name).not.toBe('');
    }
  });

  it('shows one tile per icon', () => {
    const stage = document.createElement('div');
    EXHIBITS.find((e) => e.id === 'icons')!.mount(stage);
    expect(stage.querySelectorAll('.gallery-tile app-icon')).toHaveLength(
      ALL_ICON_NAMES.length,
    );
  });
});

describe('readTokens', () => {
  beforeEach(() => document.head.replaceChildren());

  function sheet(css: string): CSSStyleSheet {
    const style = document.createElement('style');
    style.textContent = css;
    document.head.append(style);
    return style.sheet!;
  }

  it('reads the custom properties declared on :root, in order', () => {
    const tokens = readTokens([
      sheet(`
        :root { --color-a: #fff; --space-1: 4px; color: red; }
        .panel { --color-local: #000; }
        :root { --radius-sm: 2px; }
      `),
    ]);
    expect(tokens).toEqual([
      { name: '--color-a', value: '#fff' },
      { name: '--space-1', value: '4px' },
      { name: '--radius-sm', value: '2px' },
    ]);
  });

  it('keeps the last value of a token declared twice', () => {
    const tokens = readTokens([
      sheet(':root { --color-a: #fff; }'),
      sheet(':root { --color-a: #000; }'),
    ]);
    expect(tokens).toEqual([{ name: '--color-a', value: '#000' }]);
  });

  it('skips a stylesheet it is not allowed to read', () => {
    const blocked = {
      get cssRules(): CSSRuleList {
        throw new DOMException('cross-origin', 'SecurityError');
      },
    } as CSSStyleSheet;
    expect(readTokens([blocked, sheet(':root { --text-md: 12px; }')])).toEqual([
      { name: '--text-md', value: '12px' },
    ]);
  });

  it('says so when the page loaded no tokens', () => {
    const stage = document.createElement('div');
    EXHIBITS.find((e) => e.id === 'tokens')!.mount(stage);
    expect(stage.querySelector('[data-token]')).toBeNull();
    expect(stage.textContent).toContain('No design tokens');
  });

  it('shows one entry per token of the loaded stylesheets', () => {
    sheet(':root { --color-a: #fff; --space-1: 4px; --tracking-x: 1px; }');
    const stage = document.createElement('div');
    EXHIBITS.find((e) => e.id === 'tokens')!.mount(stage);
    expect(
      [...stage.querySelectorAll('.gallery-token code')].map(
        (code) => code.textContent,
      ),
    ).toEqual(['--color-a', '--space-1', '--tracking-x']);
  });

  it('filters by prefix', () => {
    const tokens = [
      { name: '--color-a', value: '#fff' },
      { name: '--space-1', value: '4px' },
      { name: '--size-dot', value: '7px' },
    ];
    expect(
      tokensWithPrefix(tokens, '--space-', '--size-').map((t) => t.name),
    ).toEqual(['--space-1', '--size-dot']);
  });
});
