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
  sideEffectImport: {
    selector: 'ImportDeclaration[specifiers.length=0]',
    message:
      'No side-effect imports outside a page entry.ts: nothing shows whether the line is needed, and deleting a needed one passes every check. Import what you use — a custom element is obtained with requireElement(tag, Class) from ts/ui/atoms/dom.ts, whose value import of the class is what registers it.',
  },
  elementConstructorWrite: {
    selector: [
      "AssignmentExpression[left.object.type='ThisExpression'][left.property.type='Identifier'][left.property.name=/^(id|className|innerHTML|outerHTML|textContent|innerText|hidden|title|slot|tabIndex|role|lang|dir)$/]",
      "CallExpression[callee.object.type='ThisExpression'][callee.property.name=/^(setAttribute|toggleAttribute|removeAttribute|append|appendChild|prepend|replaceChildren|insertAdjacentElement)$/]",
      "MemberExpression[object.type='ThisExpression'][property.type='Identifier'][property.name=/^(classList|dataset|style)$/]",
    ]
      .map(
        (inner) =>
          `ClassDeclaration[superClass.name='HTMLElement'] MethodDefinition[kind='constructor'] ${inner}`,
      )
      .join(', '),
    message:
      'A custom element must not write attributes or children in its constructor: document.createElement(tag) throws for such an element in a real browser. Do it in connectedCallback (see the custom-element convention in AGENTS.md; golden file ts/ui/organisms/trafficPanel.ts).',
  },
  ambientGlobal: {
    selector: 'VariableDeclaration[declare=true]',
    message:
      'Do not rely on the browser exposing element ids as globals: a renamed id still type-checks. Look the element up with requireById(id, Class) / requireElement(tag, Class) from ts/ui/atoms/dom.ts.',
  },
};

/** Documented exceptions (AGENTS.md "Input" rules; why: docs/Keyboard.md). */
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
    sideEffectImport,
    ambientGlobal,
    elementConstructorWrite,
  } = GUARD;
  // Guards that hold in every source file but one kind (see the last block).
  const everywhere = [
    privateKeyword,
    sideEffectImport,
    ambientGlobal,
    elementConstructorWrite,
  ];
  return [
    block(
      ['ts/**/*.ts'],
      [...everywhere, rawKeyListener, rawTouchListener, htmlSink],
    ),
    block(HTML_SINK_FILES, [
      ...everywhere,
      rawKeyListener,
      rawTouchListener,
      dynamicHtml,
    ]),
    block(RAW_LISTENER_FILES, [...everywhere, htmlSink]),
    // Global tooltip dismissal: a UI atom with a sanctioned Escape listener.
    block(['ts/ui/atoms/tooltip.ts'], [...everywhere, dynamicHtml]),
    // The escaping helper itself: the one place data reaches innerHTML.
    block(
      ['ts/ui/atoms/html.ts'],
      [...everywhere, rawKeyListener, rawTouchListener],
    ),
    // Page entries: the one place a side-effect import is allowed — for the
    // page-wide atoms and for an element the page's HTML declares but no code
    // uses. Say why on the line above each one.
    block(
      ['ts/**/entry.ts'],
      [
        privateKeyword,
        ambientGlobal,
        rawKeyListener,
        rawTouchListener,
        htmlSink,
      ],
    ),
  ];
}

/**
 * Browser globals with a single owning module. Each guard lists the bare
 * global (`no-restricted-globals`) and its `window.` spelling
 * (`no-restricted-properties`).
 */
const FRAME_MESSAGE =
  'Compose FrameLoop (ts/rendering/frameLoop.ts) instead: its start() is idempotent and a frame that throws stops the loop and reports the error. It is the only module that may schedule animation frames.';
const GLOBAL_GUARD = {
  // One storage module: ts/storage/localStore.ts holds the key registry and
  // is the only file that may touch the `localStorage` global. Its writes
  // report a refused write instead of throwing.
  storage: {
    globals: [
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
    properties: [
      {
        object: 'window',
        property: 'localStorage',
        message:
          'Use ts/storage/localStore.ts. It is the only module that may touch localStorage.',
      },
    ],
  },
  // One frame loop: ts/rendering/frameLoop.ts is the only file that may call
  // requestAnimationFrame / cancelAnimationFrame. Hosts compose FrameLoop.
  frame: {
    globals: [
      { name: 'requestAnimationFrame', message: FRAME_MESSAGE },
      { name: 'cancelAnimationFrame', message: FRAME_MESSAGE },
    ],
    properties: [
      {
        object: 'window',
        property: 'requestAnimationFrame',
        message: FRAME_MESSAGE,
      },
      {
        object: 'window',
        property: 'cancelAnimationFrame',
        message: FRAME_MESSAGE,
      },
    ],
  },
};

const STORAGE_FILES = ['ts/storage/localStore.ts'];
/** The frame loop, plus the documented uses that are not a simulation loop. */
const ANIMATION_FRAME_FILES = [
  'ts/rendering/frameLoop.ts', // the one frame loop
  // Webcam marker detection for race camera-steering: an input-sampling loop
  // in the car layer (no step/render pair, no page host to report to) that
  // must keep running whatever the simulation loop does.
  'ts/car/controls/cameraControls.ts',
  // Landing scroll transition: on-demand, coalesced frames for the scroll
  // glide and splash state — scheduled by scroll events, not a running loop.
  'ts/landing/landingPreview.ts',
];

function globalGuardBlocks() {
  const block = (files, guards) => ({
    files,
    rules: {
      'no-restricted-globals': ['error', ...guards.flatMap((g) => g.globals)],
      'no-restricted-properties': [
        'error',
        ...guards.flatMap((g) => g.properties),
      ],
    },
  });
  const { storage, frame } = GLOBAL_GUARD;
  return [
    block(['ts/**/*.ts'], [storage, frame]),
    block(STORAGE_FILES, [frame]),
    block(ANIMATION_FRAME_FILES, [storage]),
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
          const typeOnly =
            node.importKind === 'type' || node.exportKind === 'type';
          const why = importViolation(fromRel, toRel, typeOnly);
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
    ignores: ['js/**', 'coverage/**', '.claude/worktrees/**'],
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
      // Globbing `ts/` sources through Vite marks every globbed file as
      // loaded for the coverage provider: a file no test runs then drops out
      // of the report instead of counting as 0 %, and the total rises with no
      // line newly covered (it inflated the number by 7 points once).
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "CallExpression[callee.object.type='MetaProperty'][callee.property.name='glob'] Literal[value=/(^|\\/)ts\\//]",
          message:
            'Do not read ts/ sources with import.meta.glob: it hides untested files from coverage. Use readTsSources() from scripts/sources.mjs.',
        },
      ],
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
    files: ['**/*.{ts,tsx}'],
    ignores: ['tests/**/*.ts', 'vitest.config.ts'],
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
  // Browser globals that only one module may touch. Same shape as the syntax
  // guards above: general block first, then one block per exception.
  ...globalGuardBlocks(),
]);
