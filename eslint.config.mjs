import { defineConfig } from 'eslint/config';
import globals from 'globals';
import js from '@eslint/js';
import eslintPluginPrettier from 'eslint-plugin-prettier';
import ts from '@typescript-eslint/eslint-plugin';
import tsParser from '@typescript-eslint/parser';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { importViolation } from './scripts/layers.mjs';

const TS_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'ts');
const toTsRel = (abs) => path.relative(TS_ROOT, abs).split(path.sep).join('/');

const GUARD = {
  privateKeyword: {
    selector:
      "PropertyDefinition[accessibility='private'], MethodDefinition[accessibility='private'][kind!='constructor'], TSParameterProperty[accessibility='private']",
    message:
      "Use an ES2022 '#private' member instead of the TypeScript 'private' keyword ('private' is erased at runtime and still reachable from JS).",
  },
  rawKeyListener: {
    selector:
      "CallExpression[callee.property.name='addEventListener'][arguments.0.value=/^(keydown|keyup|keypress)$/]",
    message:
      'Do not register raw key listeners. Route keys through KeyboardManager (setBindings / pushBindings / popBindings).',
  },
  rawTouchListener: {
    selector:
      "CallExpression[callee.property.name='addEventListener'][arguments.0.value=/^touch(start|move|end|cancel)$/]",
    message:
      'Do not register raw touch listeners. Use PointerGestures (ts/input/pointerGestures.ts).',
  },
  htmlSink: {
    selector:
      "AssignmentExpression[left.property.name=/^(innerHTML|outerHTML)$/], CallExpression[callee.property.name='insertAdjacentHTML']",
    message:
      'Only UI components (ts/ui/**) may write HTML strings into the DOM. Domain and page code builds DOM through a custom element instead.',
  },
  dynamicHtml: {
    selector:
      "AssignmentExpression[left.property.name=/^(innerHTML|outerHTML)$/][operator!='='], AssignmentExpression[left.property.name=/^(innerHTML|outerHTML)$/][right.type='TemplateLiteral'][right.expressions.length>0], AssignmentExpression[left.property.name=/^(innerHTML|outerHTML)$/][right.type=/^(CallExpression|BinaryExpression|ConditionalExpression|TaggedTemplateExpression)$/], CallExpression[callee.property.name='insertAdjacentHTML']",
    message:
      'Do not build markup from data by hand: file contents reach these sinks. Use setHtml(element, html`...`) from ts/ui/atoms/html.ts, which escapes every interpolation. Plain innerHTML is only for a static string or a template constant.',
  },
};

/** Documented exceptions (see the AGENTS.md "Known exception" bullets). */
const RAW_LISTENER_FILES = [
  'ts/input/keyboardManager.ts', // the one key router
  'ts/car/controls/controls.ts', // KEYS car WASD/arrows
  'ts/car/controls/phoneControls.ts', // race tilt-driving touch
  'ts/landing/landingPreview.ts', // landing page has no KeyboardManager
];
/** HTML sinks: UI components, plus the one legacy panel outside ts/ui. */
const HTML_SINK_FILES = ['ts/ui/**/*.ts', 'ts/simulator/racing/racePanel.ts'];

function syntaxGuardBlocks() {
  const block = (files, guards) => ({
    files,
    rules: { 'no-restricted-syntax': ['error', ...guards] },
  });
  const {
    privateKeyword,
    rawKeyListener,
    rawTouchListener,
    htmlSink,
    dynamicHtml,
  } = GUARD;
  return [
    block(
      ['ts/**/*.ts'],
      [privateKeyword, rawKeyListener, rawTouchListener, htmlSink],
    ),
    block(HTML_SINK_FILES, [
      privateKeyword,
      rawKeyListener,
      rawTouchListener,
      dynamicHtml,
    ]),
    block(RAW_LISTENER_FILES, [privateKeyword, htmlSink]),
    // Global tooltip dismissal: a UI atom with a sanctioned Escape listener.
    block(['ts/ui/atoms/tooltip.ts'], [privateKeyword, dynamicHtml]),
    // The escaping helper itself: the one place data reaches innerHTML.
    block(
      ['ts/ui/atoms/html.ts'],
      [privateKeyword, rawKeyListener, rawTouchListener],
    ),
  ];
}

/**
 * Project-local rules (no npm plugin). `local/layers` resolves every
 * relative import to a real path and checks it against the layer table in
 * scripts/layers.mjs; it also rejects bare specifiers, because nothing
 * resolves them in the browser (no bundler, no import map).
 */
const localPlugin = {
  rules: {
    layers: {
      meta: {
        type: 'problem',
        schema: [],
        messages: {
          violation: '{{why}}',
          bare: "Bare import '{{spec}}': there is no bundler or import map, so the browser cannot resolve it. ts/ has no runtime dependencies — use a relative './x.js' path.",
        },
      },
      create(context) {
        const fromRel = toTsRel(context.filename);
        if (fromRel.startsWith('..')) return {};
        const check = (node) => {
          const source = node.source;
          if (!source || typeof source.value !== 'string') return;
          const spec = source.value;
          if (!spec.startsWith('.')) {
            context.report({ node: source, messageId: 'bare', data: { spec } });
            return;
          }
          const toRel = toTsRel(
            path.resolve(path.dirname(context.filename), spec),
          ).replace(/\.js$/, '.ts');
          const why = importViolation(fromRel, toRel);
          if (why) {
            context.report({
              node: source,
              messageId: 'violation',
              data: { why },
            });
          }
        };
        return {
          ImportDeclaration: check,
          ExportNamedDeclaration: check,
          ExportAllDeclaration: check,
          ImportExpression: check,
        };
      },
    },
  },
};

export default defineConfig([
  {
    ignores: ['js/**', 'storybook-static/**'],
  },
  {
    files: ['scripts/**/*.{js,mjs,cjs}'],
    languageOptions: {
      parser: tsParser,
      sourceType: 'module',
      parserOptions: { project: null },
      globals: { ...globals.node },
    },
    plugins: {
      prettier: eslintPluginPrettier,
      '@typescript-eslint': ts,
    },
    rules: {
      ...js.configs.recommended.rules,
      ...ts.configs.recommended.rules,
      'prettier/prettier': 'error',
      '@typescript-eslint/no-unused-vars': [
        'warn',
        { argsIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: ['tests/**/*.ts', 'vitest.config.ts'],
    languageOptions: {
      parser: tsParser,
      sourceType: 'module',
      parserOptions: { project: null },
      globals: { ...globals.node, ...globals.browser },
    },
    plugins: {
      prettier: eslintPluginPrettier,
      '@typescript-eslint': ts,
    },
    rules: {
      ...js.configs.recommended.rules,
      ...ts.configs.recommended.rules,
      'prettier/prettier': 'error',
    },
  },
  {
    files: ['tests/visual/**/*.spec.ts'],
    languageOptions: {
      parser: tsParser,
      sourceType: 'module',
      parserOptions: { project: null },
      globals: { ...globals.node, ...globals.browser },
    },
    plugins: {
      prettier: eslintPluginPrettier,
      '@typescript-eslint': ts,
    },
    rules: {
      ...js.configs.recommended.rules,
      ...ts.configs.recommended.rules,
      'prettier/prettier': 'error',
    },
  },
  {
    files: ['stories/**/*.{ts,tsx}', '.storybook/**/*.{ts,tsx}'],
    languageOptions: {
      parser: tsParser,
      sourceType: 'module',
      parserOptions: { project: null },
      globals: { ...globals.node, ...globals.browser },
    },
    plugins: {
      prettier: eslintPluginPrettier,
      '@typescript-eslint': ts,
    },
    rules: {
      ...js.configs.recommended.rules,
      ...ts.configs.recommended.rules,
      'prettier/prettier': 'error',
      '@typescript-eslint/no-unused-vars': [
        'warn',
        { argsIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: ['**/*.{ts,tsx}'],
    ignores: [
      'tests/**/*.ts',
      'vitest.config.ts',
      'stories/**/*.ts',
      '.storybook/**/*.ts',
    ],
    languageOptions: {
      parser: tsParser,
      sourceType: 'module',
      parserOptions: {
        project: './tsconfig.json',
      },
      globals: { ...globals.browser },
    },
    plugins: {
      prettier: eslintPluginPrettier,
      '@typescript-eslint': ts,
    },
    rules: {
      ...js.configs.recommended.rules,
      ...ts.configs.recommended.rules,
      'prettier/prettier': 'error',
      'no-redeclare': ['error', { builtinGlobals: false }],
      '@typescript-eslint/no-unused-vars': [
        'warn',
        { argsIgnorePattern: '^_' },
      ],
      // No bundler: the emitted import list IS the page's load graph. Every
      // type-only import must say so, so the source shows exactly which
      // modules load at runtime (paired with `verbatimModuleSyntax` in
      // tsconfig.json). `import { type X }` alone is banned because it still
      // emits a side-effect `import './x.js'`.
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'separate-type-imports' },
      ],
      '@typescript-eslint/no-import-type-side-effects': 'error',
    },
  },
  {
    // Layer-1 purity: math/primitives/graph/osm-importer must stay pure and
    // must never import "upward" into higher-layer domains. Enforced here so
    // the architectural invariant is caught by CI/lint, not review alone.
    files: ['ts/math/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '**/car/**',
                '**/world/**',
                '**/rendering/**',
                '**/neural-network/**',
                '**/simulator/**',
                '**/ui/**',
                '**/store/**',
                '**/race/**',
                '**/traffic/**',
                '**/viewport/**',
                '**/camera/**',
                '**/audio/**',
                '**/mini-map/**',
                '**/input/**',
              ],
              message:
                'Layer-1 purity: ts/math/** must not import from higher layers (car, world, rendering, neural-network, simulator, ui, store, race, traffic, viewport, camera, audio, mini-map, input). Define local types instead (see heatmapGrid.ts VehiclePosition).',
            },
          ],
        },
      ],
    },
  },
  {
    // World-editor tools are Layer-2 domain code: they must not reach "up"
    // into the viewport, mini-map, store, UI, or the concrete keyboard
    // manager. They depend on the structural ports in ts/world/types.ts and
    // ts/input/types.ts instead; the page host (ts/world/page/) does the
    // wiring. Neutral input contracts (input/types.js) and PointerGestures
    // stay allowed.
    files: ['ts/world/editors/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '**/viewport/**',
                '**/mini-map/**',
                '**/store/**',
                '**/ui/**',
                '**/input/keyboardManager.js',
                '**/input/viewShortcuts.js',
              ],
              message:
                'World-editor tools (ts/world/editors/**) must not import the viewport, mini-map, store, UI, or concrete keyboard-manager modules. Use the ports in ts/world/types.ts (EditorViewport, WorldEditorPersistence) and ts/input/types.ts (KeyboardBindingManager, ShortcutBinding); wire concrete objects in ts/world/page/.',
            },
          ],
        },
      ],
    },
  },
  {
    // The layer model: one table (scripts/layers.mjs), one rule. Replaces
    // hand-written per-directory guards for the general case; the two blocks
    // above stay because they are stricter than the layer table.
    files: ['ts/**/*.ts'],
    plugins: { local: localPlugin },
    rules: {
      'local/layers': 'error',
    },
  },
  // Prose rules from AGENTS.md that the built-in `no-restricted-syntax` rule
  // can enforce. A file gets every guard except the ones it is a documented
  // exception to (flat config: the LAST matching block wins for a rule, so
  // the blocks go from general to specific).
  ...syntaxGuardBlocks(),
  {
    // One storage module: ts/storage/localStore.ts holds the key registry and
    // is the only file that may touch the `localStorage` global. Its writes
    // report a refused write instead of throwing.
    files: ['ts/**/*.ts'],
    ignores: ['ts/storage/localStore.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        {
          name: 'localStorage',
          message:
            'Use ts/storage/localStore.ts (readJson / writeJson / remove with a key from LS_KEYS). It is the only module that may touch localStorage.',
        },
        {
          name: 'sessionStorage',
          message: 'sessionStorage is not used in this project.',
        },
      ],
      'no-restricted-properties': [
        'error',
        {
          object: 'window',
          property: 'localStorage',
          message:
            'Use ts/storage/localStore.ts. It is the only module that may touch localStorage.',
        },
      ],
    },
  },
]);
