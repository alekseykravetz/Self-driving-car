// CSS cascade layers: the single description of which layer a stylesheet is
// in and how a page links its stylesheets. Used by scripts/check-repo.mjs and
// by tests/unit/scripts/cssLayers.test.ts.
//
// A rule in a later layer beats a rule in an earlier one whatever their
// specificity, and a rule in NO layer beats every layer — so one unlayered
// stylesheet would silently override the whole design system. That is why
// every stylesheet must sit in exactly one layer.

/** The layers, lowest priority first. */
export const CSS_LAYERS = [
  'tokens',
  'base',
  'atoms',
  'molecules',
  'organisms',
  'templates',
  'pages',
];

/** The statement that fixes the order; every linked stylesheet starts with it. */
export const LAYER_ORDER = `@layer ${CSS_LAYERS.join(', ')};`;

/** The stylesheet every page links first; it imports the shared tiers. */
export const ENTRY = 'styles/index.css';

/** Tiers `index.css` imports; the other two are linked by the page itself. */
const IMPORTED = new Set(['tokens', 'base', 'atoms', 'molecules', 'organisms']);

/** The layer of a stylesheet (repo-relative path), or null for none. */
export function layerOfStylesheet(file) {
  if (file === 'styles/tokens.css') return 'tokens';
  if (file === 'styles/atoms/_base.css') return 'base';
  const tier = file.match(
    /^styles\/(atoms|molecules|organisms|templates|pages)\/[^/]+\.css$/,
  );
  return tier ? tier[1] : null;
}

const squash = (text) => text.replace(/\s+/g, ' ').trim();

/**
 * The top-level items of a stylesheet, comments removed: a statement
 * (`@import …;`) has `body: null`, a block (`@layer x { … }`, `a { … }`) has
 * its inner text.
 */
export function topLevelItems(css) {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  /** Index of the closing quote of the string that opens at `at`. */
  const stringEnd = (at) => {
    let k = at + 1;
    while (k < text.length && text[k] !== text[at])
      k += text[k] === '\\' ? 2 : 1;
    return k;
  };
  const isQuote = (c) => c === '"' || c === "'";
  const items = [];
  let start = 0;
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (isQuote(c)) {
      i = stringEnd(i);
    } else if (c === ';') {
      const prelude = squash(text.slice(start, i));
      if (prelude) items.push({ prelude, body: null });
      start = i + 1;
    } else if (c === '{') {
      let depth = 1;
      let j = i + 1;
      for (; j < text.length && depth > 0; j++) {
        if (isQuote(text[j])) j = stringEnd(j);
        else if (text[j] === '{') depth++;
        else if (text[j] === '}') depth--;
      }
      items.push({
        prelude: squash(text.slice(start, i)),
        body: text.slice(i + 1, j - 1),
      });
      i = j - 1;
      start = j;
    }
    i++;
  }
  return items;
}

/**
 * The selectors of a selector list. A comma inside `:is(…)`, `:where(…)`,
 * `:not(…)` or an attribute value does not separate selectors:
 * `:where(button, .card):hover svg` is ONE selector, not a rule for `.card`.
 */
export function splitSelectorList(list) {
  const out = [];
  let depth = 0;
  let current = '';
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < list.length && list[j] !== c) j += list[j] === '\\' ? 2 : 1;
      current += list.slice(i, j + 1);
      i = j;
      continue;
    }
    if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    if (c === ',' && depth === 0) {
      out.push(current);
      current = '';
    } else {
      current += c;
    }
  }
  out.push(current);
  return out.map(squash).filter(Boolean);
}

function resolveImport(from, spec) {
  const parts = from.split('/').slice(0, -1);
  for (const part of spec.split('/')) {
    if (part === '.' || part === '') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return parts.join('/');
}

/**
 * What is wrong with the layering of the stylesheets, as messages.
 * `sources` maps each repo-relative stylesheet path to its text.
 */
export function stylesheetLayerProblems(sources) {
  const problems = [];
  const files = Object.keys(sources).sort();
  const imported = new Map();

  const entry = sources[ENTRY];
  if (entry === undefined) return [`${ENTRY} is missing.`];
  const entryItems = topLevelItems(entry);
  if (
    entryItems[0]?.body !== null ||
    entryItems[0]?.prelude + ';' !== LAYER_ORDER
  ) {
    problems.push(`${ENTRY}: the first statement must be \`${LAYER_ORDER}\`.`);
  }
  for (const item of entryItems.slice(1)) {
    const m =
      item.body === null &&
      item.prelude.match(
        /^@import (?:url\()?['"]([^'"]+)['"]\)?(?: layer\(([a-z]+)\))?$/,
      );
    if (!m) {
      problems.push(
        `${ENTRY}: only layered @import statements belong here, found \`${item.prelude.slice(0, 60)}\`.`,
      );
      continue;
    }
    const target = resolveImport(ENTRY, m[1]);
    const layer = layerOfStylesheet(target);
    imported.set(target, (imported.get(target) ?? 0) + 1);
    if (layer === null || !IMPORTED.has(layer)) {
      problems.push(
        `${ENTRY}: '${m[1]}' is not a token, atom, molecule or organism stylesheet (a page links its template and pages/_mobile.css itself).`,
      );
    } else if (m[2] !== layer) {
      problems.push(
        `${ENTRY}: '${m[1]}' must be imported with layer(${layer})${m[2] ? `, not layer(${m[2]})` : ' — an unlayered stylesheet beats every layer'}.`,
      );
    }
  }

  for (const file of files) {
    if (file === ENTRY) continue;
    const layer = layerOfStylesheet(file);
    if (layer === null) {
      problems.push(
        `${file}: is in no layer. Put it in styles/atoms/, molecules/, organisms/, templates/ or pages/.`,
      );
      continue;
    }
    const items = topLevelItems(sources[file]);
    if (items.some((item) => item.prelude.startsWith('@import'))) {
      problems.push(`${file}: only ${ENTRY} may @import.`);
    }
    if (IMPORTED.has(layer)) {
      const count = imported.get(file) ?? 0;
      if (count !== 1) {
        problems.push(
          `${file}: must be imported exactly once by ${ENTRY} (found ${count}).`,
        );
      }
      if (items.some((item) => item.prelude.startsWith('@layer'))) {
        problems.push(
          `${file}: its layer comes from the @import in ${ENTRY}; no @layer here.`,
        );
      }
      continue;
    }
    // templates/ and pages/ are linked by the page, so they layer themselves.
    if (items[0]?.body !== null || items[0]?.prelude + ';' !== LAYER_ORDER) {
      problems.push(`${file}: the first statement must be \`${LAYER_ORDER}\`.`);
    }
    const allowed =
      layer === 'templates'
        ? ['@layer templates', '@layer base']
        : [`@layer ${layer}`];
    for (const item of items.slice(1)) {
      if (item.body === null || !allowed.includes(item.prelude)) {
        problems.push(
          `${file}: \`${item.prelude.slice(0, 60)}\` is outside a layer. Wrap every rule in ${allowed.map((a) => `\`${a} { … }\``).join(' or ')}.`,
        );
      }
    }
  }
  return problems;
}

/**
 * What is wrong with the stylesheet links of one page: it must link, in this
 * order, the shared entry, exactly one template and, optionally last, the
 * mobile overrides.
 */
export function pageStylesheetProblems(page, html) {
  const hrefs = [...html.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*>/gi)]
    .map((m) => m[0].match(/href="([^"]+)"/)?.[1] ?? '')
    .filter((href) => href.startsWith('/styles/'))
    .map((href) => href.slice(1));
  const template = /^styles\/templates\/[^/]+\.css$/;
  const ok =
    hrefs[0] === ENTRY &&
    template.test(hrefs[1] ?? '') &&
    (hrefs.length === 2 ||
      (hrefs.length === 3 && hrefs[2] === 'styles/pages/_mobile.css'));
  return ok
    ? []
    : [
        `${page}: must link /${ENTRY}, then one /styles/templates/*.css, then (optionally) /styles/pages/_mobile.css — found ${hrefs.length ? hrefs.map((h) => '/' + h).join(', ') : 'none'}.`,
      ];
}
