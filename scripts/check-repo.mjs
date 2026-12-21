#!/usr/bin/env node
/**
 * Repository invariants that ESLint and tsc cannot see. Zero dependencies.
 *
 *   node scripts/check-repo.mjs                    check (exit 1 on a problem)
 *   node scripts/check-repo.mjs --update-baseline  re-record the known debt
 *
 * Checks:
 *   layers   every ts/ module is classified by scripts/layers.mjs, and its
 *            list of tolerated upward imports is empty
 *   cycles   no runtime (value) import cycle in ts/
 *   pages    each HTML page: charset first, one module entry that exists in
 *            ts/, the web-font link, and the three stylesheet links in
 *            order (index.css, one template, pages/_mobile.css)
 *   css      every stylesheet is in exactly one cascade layer
 *            (scripts/css-layers.mjs); no raw colours outside tokens.css;
 *            @import targets exist;
 *            raw font sizes/families, selectors defined in several files and
 *            `#id` selectors in atom / molecule stylesheets are frozen at
 *            today's list (the baseline)
 *   docs     backticked repo paths in AGENTS.md / README.md / docs/ exist
 *   agents   AGENTS.md stays a short rule list, and its page and storage-key
 *            tables match the pages and the key registry
 *   store    store/manifest.json describes the bundled world and car files
 *            as they are (pages list a world from it without fetching it)
 *
 * Baseline (scripts/check-repo.baseline.json) is a ratchet: a finding listed
 * there is tolerated, a new one fails, and a listed one that has been fixed
 * also fails until the baseline is re-recorded — so the list only shrinks.
 */

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, posix, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  FONT_DIR,
  fontFaceProblems,
  pageFontProblems,
  pageStylesheetProblems,
  splitSelectorList,
  stylesheetLayerProblems,
} from './css-layers.mjs';
import { ALLOWED_UPWARD, layerOf } from './layers.mjs';
import { storeManifestProblems } from './store-manifest.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE_FILE = join(ROOT, 'scripts', 'check-repo.baseline.json');
const UPDATE = process.argv.includes('--update-baseline');

const toPosix = (p) => p.split('\\').join('/');
const rel = (abs) => toPosix(relative(ROOT, abs));
const read = (relPath) => readFileSync(join(ROOT, relPath), 'utf8');
const exists = (relPath) => existsSync(join(ROOT, relPath));

function walk(relDir, ext) {
  const out = [];
  const visit = (dir) => {
    for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
      const child = posix.join(dir, entry.name);
      if (entry.isDirectory()) visit(child);
      else if (child.endsWith(ext)) out.push(child);
    }
  };
  if (exists(relDir)) visit(relDir);
  return out.sort();
}

/** Hard failures: never tolerated. */
const errors = [];
/** Ratcheted findings, by check name: tolerated only when in the baseline. */
const debt = {};
const fail = (check, message) => errors.push(`[${check}] ${message}`);
const owe = (check, key) => (debt[check] ??= []).push(key);

// ───────────────────────────── ts: layers + cycles ─────────────────────────

const stripComments = (src) =>
  src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

/**
 * Runtime import edges of one module. `import type` / `export type` are
 * erased by the compiler (`verbatimModuleSyntax` + the ESLint type-import
 * rules guarantee the keyword is always present), so they are not edges.
 */
function valueImports(src) {
  const specs = [];
  const code = stripComments(src);
  const statement =
    /^[ \t]*(import|export)\b(?!\s+type\b)([^;'"]*?)\bfrom\s*['"]([^'"]+)['"]/gm;
  for (const m of code.matchAll(statement)) specs.push(m[3]);
  for (const m of code.matchAll(/^[ \t]*import\s*['"]([^'"]+)['"]/gm)) {
    specs.push(m[1]);
  }
  for (const m of code.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    specs.push(m[1]);
  }
  return specs;
}

function checkTsGraph() {
  for (const entry of ALLOWED_UPWARD) {
    fail(
      'layers',
      `ALLOWED_UPWARD in scripts/layers.mjs must stay empty, but lists "${entry}". Fix the import: add a port in the lower layer, move the module, or inject the dependency from the page.`,
    );
  }
  const files = walk('ts', '.ts').filter((f) => !f.endsWith('.d.ts'));
  const graph = new Map();
  for (const file of files) {
    const tsRel = file.slice('ts/'.length);
    if (layerOf(tsRel) < 0) {
      fail(
        'layers',
        `${file} belongs to no layer. Add its directory to CLASSIFY in scripts/layers.mjs (and the layer table in AGENTS.md).`,
      );
    }
    const targets = [];
    for (const spec of valueImports(read(file))) {
      if (!spec.startsWith('.')) continue; // bare specifiers: ESLint's job
      const target = posix
        .join(posix.dirname(file), spec)
        .replace(/\.js$/, '.ts');
      if (!exists(target)) {
        fail('cycles', `${file} imports '${spec}', which does not exist.`);
        continue;
      }
      targets.push(target);
    }
    graph.set(file, targets);
  }

  // Tarjan's strongly connected components (iterative-safe depth: the graph
  // is ~180 nodes, recursion is fine).
  let index = 0;
  const stack = [];
  const state = new Map();
  const visit = (node) => {
    const s = { index, low: index, onStack: true };
    index++;
    state.set(node, s);
    stack.push(node);
    for (const next of graph.get(node) ?? []) {
      const n = state.get(next);
      if (!n) {
        visit(next);
        s.low = Math.min(s.low, state.get(next).low);
      } else if (n.onStack) {
        s.low = Math.min(s.low, n.index);
      }
    }
    if (s.low === s.index) {
      const component = [];
      let member;
      do {
        member = stack.pop();
        state.get(member).onStack = false;
        component.push(member);
      } while (member !== node);
      const selfLoop = (graph.get(node) ?? []).includes(node);
      if (component.length > 1 || selfLoop) {
        fail(
          'cycles',
          `runtime import cycle: ${component.sort().join(' ↔ ')}. Move the shared code into its own module, or make one direction 'import type'.`,
        );
      }
    }
  };
  for (const file of files) if (!state.has(file)) visit(file);
  return files.length;
}

// ─────────────────────────────────── pages ─────────────────────────────────

const PAGES = [
  'index.html',
  ...walk('html', '.html').filter((f) => !f.includes('/_')),
];

function checkPages() {
  for (const page of PAGES) {
    const html = read(page);
    const head = html.slice(html.indexOf('<head'), html.indexOf('</head>'));
    const firstTag = head.replace(/<head[^>]*>/, '').match(/<[a-z][^>]*>/i);
    if (!firstTag || !/^<meta\s+charset=/i.test(firstTag[0])) {
      fail('pages', `${page}: <meta charset> must be the first tag in <head>.`);
    }
    for (const problem of pageFontProblems(page, html)) fail('pages', problem);

    const scripts = [...html.matchAll(/<script\b([^>]*)>/gi)].map((m) => m[1]);
    const modules = scripts.filter((attrs) => /type="module"/.test(attrs));
    const executable = scripts.filter(
      (attrs) =>
        !/type="application\/(ld\+)?json"/.test(attrs) &&
        !/type="module"/.test(attrs),
    );
    if (executable.length > 0) {
      fail('pages', `${page}: only one <script type="module"> is allowed.`);
    }
    if (modules.length !== 1) {
      fail(
        'pages',
        `${page}: expected exactly one module entry, found ${modules.length}.`,
      );
    }
    for (const attrs of modules) {
      const src = attrs.match(/src="([^"]+)"/)?.[1] ?? '';
      const match = src.match(/^\/js\/(.+)\.js$/);
      if (!match) {
        fail('pages', `${page}: module entry src must be /js/**/*.js.`);
      } else if (!exists(`ts/${match[1]}.ts`)) {
        fail('pages', `${page}: entry ${src} has no source ts/${match[1]}.ts.`);
      }
    }

    for (const m of html.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*>/gi)) {
      const href = m[0].match(/href="([^"]+)"/)?.[1] ?? '';
      if (href.startsWith('/') && !exists(href.slice(1))) {
        fail('pages', `${page}: stylesheet ${href} does not exist.`);
      }
    }
    for (const problem of pageStylesheetProblems(page, html)) {
      fail('pages', problem);
    }
  }
}

// ──────────────────────────────────── css ──────────────────────────────────

const TOKENS = 'styles/tokens.css';
const RAW_COLOR = /#[0-9a-fA-F]{3,8}\b|\b(?:rgb|hsl)a?\(/;

/** Stylesheets of the two reusable tiers, where an `#id` selector is debt. */
const TIERLESS_ID = /^styles\/(atoms|molecules)\//;

function checkCss() {
  const files = walk('styles', '.css');
  const selectorFiles = new Map();

  const sources = Object.fromEntries(files.map((file) => [file, read(file)]));
  for (const problem of stylesheetLayerProblems(sources)) fail('css', problem);
  for (const problem of fontFaceProblems(sources, walk(FONT_DIR, '.woff2'))) {
    fail('css', problem);
  }

  for (const file of files) {
    const css = read(file).replace(/\/\*[\s\S]*?\*\//g, '');

    for (const m of css.matchAll(/@import\s+(?:url\()?['"]([^'"]+)['"]/g)) {
      const target = posix.join(posix.dirname(file), m[1]);
      if (!exists(target)) {
        fail('css', `${file}: @import '${m[1]}' does not exist.`);
      }
    }
    if (file === TOKENS) continue;

    const rawFonts = new Map();
    for (const m of css.matchAll(/([a-z-]+)\s*:\s*([^;{}]+)[;}]/g)) {
      const prop = m[1];
      const value = m[2].trim();
      if (prop.startsWith('--')) continue;
      if (RAW_COLOR.test(value.replace(/url\([^)]*\)/g, ''))) {
        fail(
          'css',
          `${file}: raw colour in '${prop}: ${value}'. Use a var(--color-*) token from ${TOKENS}.`,
        );
      }
      const rawSize =
        prop === 'font-size' &&
        /\d(px|pt|rem|em)\b/.test(value) &&
        !value.includes('var(');
      const rawFamily = prop === 'font-family' && !/var\(|inherit/.test(value);
      if (rawSize || rawFamily) {
        const key = `${prop}: ${value}`;
        rawFonts.set(key, (rawFonts.get(key) ?? 0) + 1);
      }
    }
    for (const [key, count] of rawFonts) {
      owe('css-raw-font', `${file} :: ${key} ×${count}`);
    }

    // Top-level and @media-nested rule selectors.
    for (const m of css.matchAll(/(?:^|[{}])\s*([^{}@;]+?)\s*\{/g)) {
      // Paren-aware: `:where(button, .card):hover svg` is one selector, not
      // a second definition of `.card`.
      for (const selector of splitSelectorList(m[1])) {
        if (/^(from|to|\d+%)$/.test(selector)) continue;
        if (!selectorFiles.has(selector))
          selectorFiles.set(selector, new Set());
        selectorFiles.get(selector).add(file);
        // Atom and molecule styles are reusable: they must not be keyed on
        // the id of one element. Style by tag name or class instead.
        if (TIERLESS_ID.test(file) && /#[A-Za-z_]/.test(selector)) {
          owe('css-id-selector', `${file} :: ${selector}`);
        }
      }
    }
  }

  for (const [selector, where] of selectorFiles) {
    // A selector restyled in pages/_mobile.css is a responsive override, not
    // a second owner.
    const owners = [...where].filter((f) => !f.startsWith('styles/pages/'));
    if (owners.length > 1) {
      owe(
        'css-duplicate-selector',
        `${selector} :: ${owners.sort().join(', ')}`,
      );
    }
  }
  return files.length;
}

// ─────────────────────────────────── docs ──────────────────────────────────

const DOC_ROOTS = /^(ts|tests|styles|scripts|html|docs|store|assets)\//;

function checkDocs() {
  const docs = ['AGENTS.md', 'README.md', ...walk('docs', '.md')];
  for (const doc of docs) {
    if (!exists(doc)) continue;
    const seen = new Set();
    for (const m of read(doc).matchAll(/`([^`\n]+)`/g)) {
      let path = m[1].trim().replace(/^\.?\//, '');
      path = path.replace(/[:#(].*$/, '').replace(/[.,;]+$/, '');
      if (!DOC_ROOTS.test(path)) continue;
      if (/[*<>{}…\s|$]|\.\.\./.test(path)) continue; // globs, placeholders
      if (seen.has(path)) continue;
      seen.add(path);
      // Page URLs are written without the extension and with a query string.
      path = path.replace(/\?.*$/, '');
      const candidates = [path, path.replace(/\.js$/, '.ts'), `${path}.html`];
      if (candidates.some(exists)) continue;
      owe('docs-stale-path', `${doc} :: ${path}`);
    }
  }
  return docs.length;
}

// ────────────────────────────────── AGENTS.md ───────────────────────────────

/** AGENTS.md is read on every task: rules only, explanations go in docs/. */
const AGENTS_MAX_LINES = 150;

function checkAgents() {
  const text = read('AGENTS.md');
  const lines = text.replace(/\n$/, '').split('\n').length;
  if (lines > AGENTS_MAX_LINES) {
    fail(
      'agents',
      `AGENTS.md has ${lines} lines (limit ${AGENTS_MAX_LINES}). Keep each rule to one tagged line and move the explanation to the matching docs/*.md.`,
    );
  }

  // Every page is in the page table.
  const pages = ['index.html', ...walk('html', '.html')];
  for (const page of pages) {
    if (!text.includes(`\`${page}\``)) {
      fail('agents', `AGENTS.md does not list the page ${page}`);
    }
  }

  // The storage-key table and the key registry name the same keys.
  const registry = /export const LS_KEYS = \{([\s\S]*?)\} as const;/.exec(
    read('ts/storage/localStore.ts'),
  );
  if (!registry) {
    fail('agents', 'LS_KEYS not found in ts/storage/localStore.ts');
    return;
  }
  const declared = new Set(
    [...stripComments(registry[1]).matchAll(/:\s*'([^']+)'/g)].map((m) => m[1]),
  );
  const listed = new Set();
  let inTable = false;
  for (const line of text.split('\n')) {
    if (/^\| `localStorage` key/.test(line)) inTable = true;
    else if (inTable && !line.startsWith('|')) inTable = false;
    else if (inTable) {
      const cell = line.split('|')[1] ?? '';
      for (const m of cell.matchAll(/`([^`]+)`/g)) listed.add(m[1]);
    }
  }
  for (const key of declared) {
    if (!listed.has(key)) {
      fail('agents', `localStorage key '${key}' is not in the AGENTS.md table`);
    }
  }
  for (const key of listed) {
    if (!declared.has(key)) {
      fail(
        'agents',
        `AGENTS.md lists '${key}', which LS_KEYS does not declare`,
      );
    }
  }
}

// ─────────────────────────────────── store ─────────────────────────────────

/**
 * Pages list a bundled world from store/manifest.json and fetch its body
 * only when it is used, so the manifest must describe the files as they are.
 */
function checkStore() {
  for (const problem of storeManifestProblems(ROOT)) {
    fail('store', `${problem} — run: npm run store:manifest`);
  }
}

// ─────────────────────────────────── run ───────────────────────────────────

const tsCount = checkTsGraph();
checkPages();
const cssCount = checkCss();
const docCount = checkDocs();
checkAgents();
checkStore();

for (const list of Object.values(debt)) list.sort();

if (UPDATE) {
  writeFileSync(BASELINE_FILE, JSON.stringify(debt, null, 2) + '\n');
  console.log(`Baseline re-recorded: ${rel(BASELINE_FILE)}`);
}

const baseline = existsSync(BASELINE_FILE)
  ? JSON.parse(readFileSync(BASELINE_FILE, 'utf8'))
  : {};

const checks = new Set([...Object.keys(debt), ...Object.keys(baseline)]);
let tolerated = 0;
for (const check of [...checks].sort()) {
  const known = new Set(baseline[check] ?? []);
  const current = new Set(debt[check] ?? []);
  for (const key of current) {
    if (known.has(key)) tolerated++;
    else fail(check, `new: ${key}`);
  }
  for (const key of known) {
    if (!current.has(key)) {
      fail(
        check,
        `fixed, so remove it from the baseline (npm run check:repo -- --update-baseline): ${key}`,
      );
    }
  }
}

if (errors.length > 0) {
  console.error(errors.join('\n'));
  console.error(`\ncheck-repo: ${errors.length} problem(s).`);
  process.exit(1);
}
console.log(
  `check-repo: OK — ${tsCount} modules (no runtime cycle, all layered), ` +
    `${PAGES.length} pages, ${cssCount} stylesheets, ${docCount} docs; ` +
    `${tolerated} known finding(s) tolerated by the baseline.`,
);
