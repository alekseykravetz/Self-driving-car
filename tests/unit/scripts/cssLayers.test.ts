/**
 * The cascade-layer rules of the stylesheets (`scripts/css-layers.mjs`),
 * which `npm run check:repo` applies to `styles/` and to every page.
 */
import { describe, expect, it } from 'vitest';
import {
  CSS_LAYERS,
  ENTRY,
  fontFaceProblems,
  LAYER_ORDER,
  layerOfStylesheet,
  pageFontProblems,
  pageStylesheetProblems,
  PRELOADED_FONT,
  splitSelectorList,
  stylesheetLayerProblems,
  topLevelItems,
} from '../../../scripts/css-layers.mjs';

/** A small, correct set of stylesheets. */
function sources(): Record<string, string> {
  return {
    [ENTRY]: [
      '/* entry */',
      LAYER_ORDER,
      "@import './tokens.css' layer(tokens);",
      "@import './atoms/_base.css' layer(base);",
      "@import './atoms/_button.css' layer(atoms);",
      "@import './molecules/_row.css' layer(molecules);",
      "@import './organisms/_panel.css' layer(organisms);",
    ].join('\n'),
    'styles/tokens.css': ':root { --x: 1px; }',
    'styles/atoms/_base.css': 'body { margin: 0; }',
    'styles/atoms/_button.css': 'button { padding: var(--x); }',
    'styles/molecules/_row.css': '.row { display: flex; }',
    'styles/organisms/_panel.css': '.panel button { padding: 0; }',
    'styles/templates/_page.css': `${LAYER_ORDER}\n@layer base { * { margin: 0; } }\n@layer templates { #app { display: grid; } }`,
    'styles/pages/_mobile.css': `${LAYER_ORDER}\n@layer pages { @media (max-width: 768px) { #app { display: block; } } }`,
  };
}

describe('layer of a stylesheet', () => {
  it('is its folder; the element defaults are `base`', () => {
    expect(CSS_LAYERS).toEqual([
      'tokens',
      'base',
      'atoms',
      'molecules',
      'organisms',
      'templates',
      'pages',
    ]);
    expect(layerOfStylesheet('styles/tokens.css')).toBe('tokens');
    expect(layerOfStylesheet('styles/atoms/_base.css')).toBe('base');
    expect(layerOfStylesheet('styles/atoms/_button.css')).toBe('atoms');
    expect(layerOfStylesheet('styles/molecules/_row.css')).toBe('molecules');
    expect(layerOfStylesheet('styles/organisms/_panel.css')).toBe('organisms');
    expect(layerOfStylesheet('styles/templates/_page.css')).toBe('templates');
    expect(layerOfStylesheet('styles/pages/_mobile.css')).toBe('pages');
  });

  it('is nothing for a stylesheet outside the tiers', () => {
    expect(layerOfStylesheet('styles/landing.css')).toBeNull();
    expect(layerOfStylesheet('styles/index.css')).toBeNull();
    expect(layerOfStylesheet('styles/atoms/deep/_x.css')).toBeNull();
  });
});

describe('top-level items of a stylesheet', () => {
  it('separates statements from blocks and ignores comments and strings', () => {
    const items = topLevelItems(
      `/* a { } */ @layer a, b;\n@import './x;y.css' layer(a);\n@layer b { .x { content: '}'; } @media (min-width: 1px) { .y { top: 0; } } }\n.z { top: 0; }`,
    );
    expect(items.map((item) => item.prelude)).toEqual([
      '@layer a, b',
      "@import './x;y.css' layer(a)",
      '@layer b',
      '.z',
    ]);
    expect(items.map((item) => item.body === null)).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });
});

describe('selectors of a selector list', () => {
  it('splits on top-level commas only', () => {
    expect(splitSelectorList('a,\n  .b  .c , #d')).toEqual([
      'a',
      '.b .c',
      '#d',
    ]);
    expect(
      splitSelectorList(':where(button, .card, app-icon):hover svg, .x'),
    ).toEqual([':where(button, .card, app-icon):hover svg', '.x']);
    expect(splitSelectorList("a[title='x, y'], b:not(.c, .d)")).toEqual([
      "a[title='x, y']",
      'b:not(.c, .d)',
    ]);
    expect(splitSelectorList('  ')).toEqual([]);
  });
});

describe('stylesheets are layered', () => {
  it('accepts a correct set', () => {
    expect(stylesheetLayerProblems(sources())).toEqual([]);
  });

  it('wants the layer order first in the entry and in every linked file', () => {
    const noOrder = sources();
    noOrder[ENTRY] = noOrder[ENTRY].replace(LAYER_ORDER, '');
    expect(stylesheetLayerProblems(noOrder).join('\n')).toMatch(
      /index\.css: the first statement must be/,
    );

    const reordered = sources();
    reordered['styles/templates/_page.css'] =
      '@layer templates { #app { display: grid; } }';
    expect(stylesheetLayerProblems(reordered).join('\n')).toMatch(
      /templates\/_page\.css: the first statement must be/,
    );
  });

  it('refuses an import with no layer or with the wrong one', () => {
    const unlayered = sources();
    unlayered[ENTRY] = unlayered[ENTRY].replace(
      "'./atoms/_button.css' layer(atoms)",
      "'./atoms/_button.css'",
    );
    expect(stylesheetLayerProblems(unlayered).join('\n')).toMatch(
      /_button\.css' must be imported with layer\(atoms\) — an unlayered stylesheet beats every layer/,
    );

    const wrong = sources();
    wrong[ENTRY] = wrong[ENTRY].replace(
      "'./molecules/_row.css' layer(molecules)",
      "'./molecules/_row.css' layer(organisms)",
    );
    expect(stylesheetLayerProblems(wrong).join('\n')).toMatch(
      /_row\.css' must be imported with layer\(molecules\), not layer\(organisms\)/,
    );

    const base = sources();
    base[ENTRY] = base[ENTRY].replace(
      "'./atoms/_base.css' layer(base)",
      "'./atoms/_base.css' layer(atoms)",
    );
    expect(stylesheetLayerProblems(base).join('\n')).toMatch(
      /_base\.css' must be imported with layer\(base\)/,
    );
  });

  it('refuses a stylesheet nobody imports, or imported twice', () => {
    const orphan = sources();
    orphan['styles/atoms/_orphan.css'] = '.o { top: 0; }';
    expect(stylesheetLayerProblems(orphan)).toEqual([
      'styles/atoms/_orphan.css: must be imported exactly once by styles/index.css (found 0).',
    ]);

    const twice = sources();
    twice[ENTRY] += "\n@import './atoms/_button.css' layer(atoms);";
    expect(stylesheetLayerProblems(twice).join('\n')).toMatch(
      /_button\.css: must be imported exactly once .*found 2/,
    );
  });

  it('refuses a stylesheet outside the tier folders', () => {
    const loose = sources();
    loose['styles/landing.css'] = "@import './index.css';";
    expect(stylesheetLayerProblems(loose).join('\n')).toMatch(
      /styles\/landing\.css: is in no layer/,
    );
  });

  it('keeps rules and other imports out of the entry', () => {
    const rule = sources();
    rule[ENTRY] += '\nbody { margin: 0; }';
    expect(stylesheetLayerProblems(rule).join('\n')).toMatch(
      /index\.css: only layered @import statements belong here, found `body`/,
    );

    const template = sources();
    template[ENTRY] += "\n@import './templates/_page.css' layer(templates);";
    expect(stylesheetLayerProblems(template).join('\n')).toMatch(
      /is not a token, atom, molecule or organism stylesheet/,
    );
  });

  it('refuses a rule outside a layer block in a template or page file', () => {
    const bare = sources();
    bare['styles/templates/_page.css'] += '\n#late { top: 0; }';
    expect(stylesheetLayerProblems(bare).join('\n')).toMatch(
      /templates\/_page\.css: `#late` is outside a layer/,
    );

    // A template may add element defaults to `base`; the mobile file may not.
    const mobile = sources();
    mobile['styles/pages/_mobile.css'] += '\n@layer base { * { margin: 0; } }';
    expect(stylesheetLayerProblems(mobile).join('\n')).toMatch(
      /pages\/_mobile\.css: `@layer base` is outside a layer/,
    );

    const foreign = sources();
    foreign['styles/templates/_page.css'] +=
      '\n@layer organisms { .panel { top: 0; } }';
    expect(stylesheetLayerProblems(foreign).join('\n')).toMatch(
      /`@layer organisms` is outside a layer/,
    );
  });

  it('keeps @layer and @import out of the imported tiers', () => {
    const layered = sources();
    layered['styles/atoms/_button.css'] =
      '@layer atoms { button { padding: 0; } }';
    expect(stylesheetLayerProblems(layered).join('\n')).toMatch(
      /_button\.css: its layer comes from the @import in styles\/index\.css; no @layer here/,
    );

    const importing = sources();
    importing['styles/organisms/_panel.css'] =
      "@import '../atoms/_button.css';\n.panel { top: 0; }";
    expect(stylesheetLayerProblems(importing).join('\n')).toMatch(
      /_panel\.css: only styles\/index\.css may @import/,
    );
  });
});

describe('stylesheet links of a page', () => {
  const link = (href: string): string =>
    `<link rel="stylesheet" href="${href}" />`;
  const FONT = link('https://fonts.googleapis.com/css2?family=Space+Grotesk');

  it('accepts the entry, one template and the mobile overrides, in order', () => {
    expect(
      pageStylesheetProblems(
        'html/a.html',
        [
          FONT,
          link('/styles/index.css'),
          link('/styles/templates/_page.css'),
          link('/styles/pages/_mobile.css'),
        ].join('\n'),
      ),
    ).toEqual([]);
    // The mobile overrides are optional (the gallery has none).
    expect(
      pageStylesheetProblems(
        'html/a.html',
        link('/styles/index.css') + link('/styles/templates/_page.css'),
      ),
    ).toEqual([]);
  });

  it.each([
    ['no template', [link('/styles/index.css')]],
    [
      'template before the entry',
      [link('/styles/templates/_page.css'), link('/styles/index.css')],
    ],
    [
      'two templates',
      [
        link('/styles/index.css'),
        link('/styles/templates/_a.css'),
        link('/styles/templates/_b.css'),
      ],
    ],
    [
      'an atom linked directly',
      [
        link('/styles/index.css'),
        link('/styles/templates/_a.css'),
        link('/styles/atoms/_button.css'),
      ],
    ],
    ['a page entry stylesheet', [link('/styles/landing.css')]],
    ['no stylesheet', [FONT]],
  ])('refuses %s', (_name, links) => {
    const problems = pageStylesheetProblems('html/a.html', links.join('\n'));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(
      /^html\/a\.html: must link \/styles\/index\.css/,
    );
  });
});

describe('fonts of a page', () => {
  const PRELOAD = `<link rel="preload" href="/${PRELOADED_FONT}" as="font" type="font/woff2" crossorigin />`;
  const page = (...tags: string[]): string => `<head>${tags.join('\n')}</head>`;

  it('accepts a page that preloads the UI font and loads nothing remote', () => {
    expect(
      pageFontProblems(
        'html/a.html',
        page(
          '<link rel="icon" href="/assets/favicon.svg" />',
          PRELOAD,
          '<link rel="stylesheet" href="/styles/index.css" />',
          // A canonical URL is not a load.
          '<link rel="canonical" href="https://example.org/" />',
        ),
      ),
    ).toEqual([]);
  });

  it.each([
    [
      'a web-font stylesheet',
      '<link href="https://fonts.googleapis.com/css2?family=Space+Grotesk" rel="stylesheet" />',
    ],
    [
      'a preconnect',
      '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />',
    ],
    [
      'a protocol-relative stylesheet',
      '<link rel="stylesheet" href="//cdn.example.org/a.css" />',
    ],
  ])('refuses %s from another origin', (_name, tag) => {
    const problems = pageFontProblems('html/a.html', page(PRELOAD, tag));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/loads from another origin/);
  });

  it('refuses a page without the preload, or with two', () => {
    expect(pageFontProblems('html/a.html', page()).join('\n')).toMatch(
      /must preload \/assets\/fonts\/space-grotesk-latin\.woff2 exactly once \(found 0\)/,
    );
    expect(
      pageFontProblems('html/a.html', page(PRELOAD, PRELOAD)).join('\n'),
    ).toMatch(/exactly once \(found 2\)/);
  });

  it('refuses a preload the browser would fetch twice', () => {
    const noCors = PRELOAD.replace(' crossorigin', '');
    expect(pageFontProblems('html/a.html', page(noCors)).join('\n')).toMatch(
      /needs as="font", type="font\/woff2" and crossorigin/,
    );
    const noType = PRELOAD.replace(' type="font/woff2"', '');
    expect(pageFontProblems('html/a.html', page(noType))).toHaveLength(1);
  });
});

describe('@font-face rules', () => {
  const FILES = [PRELOADED_FONT, 'assets/fonts/mono-latin.woff2'];
  const face = (family: string, file: string, extra = ''): string =>
    `@font-face { font-family: '${family}'; font-weight: 400; font-display: swap; src: url('../assets/fonts/${file}') format('woff2'); ${extra} }`;
  const tokens = (...rules: string[]): Record<string, string> => ({
    'styles/tokens.css': rules.join('\n') + '\n:root { --a: 1; }',
  });
  const GOOD = [
    face('UI', 'space-grotesk-latin.woff2'),
    face('Mono', 'mono-latin.woff2'),
    // Two weights may share one variable file.
    face('Mono', 'mono-latin.woff2').replace('400', '700'),
  ];

  it('accepts rules that use every local file', () => {
    expect(fontFaceProblems(tokens(...GOOD), FILES)).toEqual([]);
  });

  it('refuses a rule whose file does not exist', () => {
    expect(
      fontFaceProblems(tokens(...GOOD, face('X', 'gone.woff2')), FILES),
    ).toEqual([
      "styles/tokens.css: the @font-face for 'X' points at assets/fonts/gone.woff2, which does not exist.",
    ]);
  });

  it('refuses a font file no rule uses, and a missing preloaded font', () => {
    expect(fontFaceProblems(tokens(GOOD[0]), FILES)).toEqual([
      'assets/fonts/mono-latin.woff2: no @font-face rule uses this file.',
    ]);
    expect(
      fontFaceProblems(tokens(GOOD[1]), ['assets/fonts/mono-latin.woff2']),
    ).toEqual([`${PRELOADED_FONT}: the font every page preloads is missing.`]);
  });

  it.each([
    ['a remote url', "url('https://fonts.gstatic.com/s/x.woff2')"],
    ['an absolute path', "url('/assets/fonts/mono-latin.woff2')"],
  ])('refuses %s', (_name, url) => {
    const rule = `@font-face { font-family: 'Mono'; font-display: swap; src: ${url} format('woff2'); }`;
    const problems = fontFaceProblems(tokens(GOOD[0], rule), [PRELOADED_FONT]);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/must use a relative url into assets\/fonts\//);
  });

  it('refuses a rule without font-display: swap, or outside tokens.css', () => {
    const blocking = face('Mono', 'mono-latin.woff2').replace(
      'font-display: swap; ',
      '',
    );
    expect(fontFaceProblems(tokens(GOOD[0], blocking), FILES)).toEqual([
      "styles/tokens.css: the @font-face for 'Mono' needs font-display: swap (text must show before the font arrives).",
    ]);
    expect(
      fontFaceProblems(
        {
          ...tokens(GOOD[0]),
          'styles/atoms/_a.css': face('Mono', 'mono-latin.woff2').replace(
            '../assets',
            '../../assets',
          ),
        },
        FILES,
      ),
    ).toEqual([
      'styles/atoms/_a.css: @font-face rules belong in styles/tokens.css.',
    ]);
  });

  it('ignores a rule that is commented out', () => {
    expect(
      fontFaceProblems(
        tokens(...GOOD, `/* ${face('X', 'gone.woff2')} */`),
        FILES,
      ),
    ).toEqual([]);
  });
});
