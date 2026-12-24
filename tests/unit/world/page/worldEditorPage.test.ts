import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { setupImageMock } from '../../../helpers/setupImageMock.js';

setupImageMock();

// ── Global mocks ──────────────────────────────────────────

const LS_STORE: Record<string, string> = {};
const LS_EDITOR_LAYERS_KEY = 'editor:worldLayers';

vi.stubGlobal('localStorage', {
  getItem: vi.fn((key: string) => LS_STORE[key] ?? null),
  setItem: vi.fn((key: string, value: string) => {
    LS_STORE[key] = value;
  }),
  removeItem: vi.fn((key: string) => {
    delete LS_STORE[key];
  }),
  clear: vi.fn(() => {
    for (const k in LS_STORE) delete LS_STORE[k];
  }),
  get length() {
    return Object.keys(LS_STORE).length;
  },
  key: vi.fn((i: number) => Object.keys(LS_STORE)[i] ?? null),
});

vi.stubGlobal('alert', vi.fn());
vi.stubGlobal(
  'requestAnimationFrame',
  vi.fn((cb: () => void) => {
    return setTimeout(cb, 16);
  }),
);
vi.stubGlobal(
  'setTimeout',
  vi.fn((cb: (...args: unknown[]) => void) => {
    cb();
    return 1 as unknown as ReturnType<typeof setTimeout>;
  }),
);

// ── DOM mocks ─────────────────────────────────────────────

const domElements = new Map<string, unknown>();
const querySelectors = new Map<string, unknown>();

function makeMockElement(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const el: Record<string, unknown> = {
    tagName: 'DIV',
    style: { display: '' },
    dataset: {} as Record<string, string>,
    classList: {
      toggle: vi.fn(),
      add: vi.fn(),
      remove: vi.fn(),
      contains: vi.fn(() => false),
      value: '',
    },
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    appendChild: vi.fn(),
    removeChild: vi.fn(),
    querySelector: vi.fn((sel: string) => querySelectors.get(sel) ?? null),
    querySelectorAll: vi.fn(() => []),
    getAttribute: vi.fn(() => null),
    setAttribute: vi.fn(),
    closest: vi.fn(() => null),
    value: '',
    checked: false,
    id: '',
    disabled: false,
    getContext: vi.fn(() => ({
      restore: vi.fn(),
      save: vi.fn(),
      clearRect: vi.fn(),
      translate: vi.fn(),
      scale: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      stroke: vi.fn(),
      fill: vi.fn(),
      arc: vi.fn(),
      fillText: vi.fn(),
      measureText: vi.fn(() => ({ width: 10 })),
      globalAlpha: 1,
      strokeStyle: '',
      fillStyle: '',
      lineWidth: 1,
      lineCap: 'butt',
      setTransform: vi.fn(),
    })),
    getBoundingClientRect: vi.fn(() => ({
      left: 0,
      top: 0,
      width: 800,
      height: 600,
    })),
    ...overrides,
  };
  return el;
}

function registerDomElement(id: string, el: Record<string, unknown>): void {
  el.id = id;
  domElements.set(id, el);
}

const osmDataContainer = makeMockElement({ value: '' });
registerDomElement('saveBtn', makeMockElement());
registerDomElement('disposeBtn', makeMockElement());
registerDomElement('openOsmPanelBtn', makeMockElement());
registerDomElement('osmPanel', makeMockElement({ style: { display: 'none' } }));
registerDomElement('closeOsmPanelBtn', makeMockElement());
registerDomElement('parseOsmDataBtn', makeMockElement());
registerDomElement('openOverpassBtn', makeMockElement());
registerDomElement('copyFilterBtn', makeMockElement());
registerDomElement('osmDataContainer', osmDataContainer);

const toolbarMocks = {
  editorToolbar: makeMockElement({
    setModeChangeListener: vi.fn(),
    setMode: vi.fn(),
    highlightMode: vi.fn(),
    showHint: vi.fn(),
  }),
  toolOptions: makeMockElement({
    setOptions: vi.fn(),
    setActive: vi.fn(),
    setPressListener: vi.fn(),
  }),
  worldToolbar: makeMockElement({
    showWorldEditorActions: vi.fn(),
    hideGroups: vi.fn(),
    hideSelectedCarRow: vi.fn(),
    setViewportModeListener: vi.fn(),
    configureSelectors: vi.fn(),
    refreshWorldList: vi.fn(),
  }),
  shortcutsToolbar: makeMockElement({
    setShortcuts: vi.fn(),
    setToggleListener: vi.fn(),
    setActive: vi.fn(),
    flash: vi.fn(),
  }),
  worldLayersToolbar: makeMockElement({
    setVisibility: vi.fn(),
    setChangeListener: vi.fn(),
    setAutoRegenListener: vi.fn(),
    hideOverlays: vi.fn(),
    setStale: vi.fn(),
    setBusy: vi.fn(),
    getVisibility: vi.fn(() => ({})),
  }),
  worldEditorPanel: makeMockElement({
    setKeysShown: vi.fn(),
    setBrushChangeListener: vi.fn(),
    setToggleOListener: vi.fn(),
    setToggleHListener: vi.fn(),
    setToggleTListener: vi.fn(),
    setMetadataChangeListener: vi.fn(),
    setSignageLanguageChangeListener: vi.fn(),
    setToggleOActive: vi.fn(),
    setToggleHActive: vi.fn(),
    setToggleTActive: vi.fn(),
    showSegmentMetadata: vi.fn(),
    resetToDefaults: vi.fn(),
  }),
};

querySelectors.set('editor-toolbar', toolbarMocks.editorToolbar);
querySelectors.set('tool-options', toolbarMocks.toolOptions);
querySelectors.set('world-setup', toolbarMocks.worldToolbar);
querySelectors.set('shortcuts-toolbar', toolbarMocks.shortcutsToolbar);
querySelectors.set('world-layers-toolbar', toolbarMocks.worldLayersToolbar);
querySelectors.set('world-editor-panel', toolbarMocks.worldEditorPanel);

const mockDoc = {
  getElementById: vi.fn((id: string) => domElements.get(id) ?? null),
  querySelector: vi.fn((sel: string) => querySelectors.get(sel) ?? null),
  querySelectorAll: vi.fn(() => []),
  createElement: vi.fn((tag: string) =>
    makeMockElement({ tagName: tag.toUpperCase(), click: vi.fn() }),
  ),
  body: {
    appendChild: vi.fn(),
    removeChild: vi.fn(),
  },
};

vi.stubGlobal('document', mockDoc as unknown as Document);

vi.stubGlobal('window', {
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
  document: mockDoc,
} as unknown as Window & typeof globalThis);

vi.stubGlobal('customElements', {
  define: vi.fn(),
  get: vi.fn(() => undefined),
} as unknown as CustomElementRegistry);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
vi.stubGlobal('HTMLElement', class MockHTMLElement {} as any);

// ── Captured toolbar callbacks ────────────────────────────

interface CapturedCallbacks {
  changeListener: ((v: Record<string, boolean>) => void) | null;
  autoRegenListener: ((on: boolean) => void) | null;
  modeListener: ((mode: string) => void) | null;
  viewportModeListener: ((mode: string) => void) | null;
}

const captured: CapturedCallbacks = {
  changeListener: null,
  autoRegenListener: null,
  modeListener: null,
  viewportModeListener: null,
};

function resetCaptured(): void {
  captured.changeListener = null;
  captured.autoRegenListener = null;
  captured.modeListener = null;
  captured.viewportModeListener = null;
}

// Update the toolbar mocks to capture callbacks
beforeEach(() => {
  toolbarMocks.editorToolbar.setModeChangeListener = vi.fn(
    (cb: (mode: string) => void) => {
      captured.modeListener = cb;
    },
  );
  toolbarMocks.worldToolbar.setViewportModeListener = vi.fn(
    (cb: (mode: string) => void) => {
      captured.viewportModeListener = cb;
    },
  );
  toolbarMocks.worldLayersToolbar.setChangeListener = vi.fn(
    (cb: (v: Record<string, boolean>) => void) => {
      captured.changeListener = cb;
    },
  );
  toolbarMocks.worldLayersToolbar.setAutoRegenListener = vi.fn(
    (cb: (on: boolean) => void) => {
      captured.autoRegenListener = cb;
    },
  );
  resetCaptured();
});

// ── Mock factories for sub-editors ────────────────────────

// ── Module mocks ──────────────────────────────────────────

// Order of the teardown/setup steps the editor runs when a world is replaced:
// tools disabled, view disposed, next view built.
const lifecycle = vi.hoisted(() => ({
  events: [] as string[],
  graphEditors: 0,
}));

vi.mock('../../../../ts/world/editors/graphEditor.js', () => ({
  GraphEditor: function () {
    const id = ++lifecycle.graphEditors;
    return {
      enable: vi.fn(() => lifecycle.events.push(`enable graph ${id}`)),
      disable: vi.fn(() => lifecycle.events.push(`disable graph ${id}`)),
      display: vi.fn(),
      bindKeyboard: vi.fn(),
      dispose: vi.fn(),
      setBrushState: vi.fn(),
      setOneWay: vi.fn(),
      setSeparated: vi.fn(),
      setOnToggleChange: vi.fn(),
    };
  },
}));

vi.mock('../../../../ts/world/editors/corridorEditor.js', () => ({
  CorridorEditor: function () {
    return {
      enable: vi.fn(),
      disable: vi.fn(),
      display: vi.fn(),
      bindKeyboard: vi.fn(),
      setOpen: vi.fn(),
      setOnToggleChange: vi.fn(),
    };
  },
}));

vi.mock('../../../../ts/world/editors/markingEditor.js', () => ({
  MarkingEditor: function () {
    return {
      enable: vi.fn(),
      disable: vi.fn(),
      display: vi.fn(),
    };
  },
}));

vi.mock('../../../../ts/world/editors/stopEditor.js', () => ({
  StopEditor: function () {
    return {
      enable: vi.fn(),
      disable: vi.fn(),
      display: vi.fn(),
    };
  },
}));

vi.mock('../../../../ts/world/editors/crossingEditor.js', () => ({
  CrossingEditor: function () {
    return {
      enable: vi.fn(),
      disable: vi.fn(),
      display: vi.fn(),
    };
  },
}));

vi.mock('../../../../ts/world/editors/startEditor.js', () => ({
  StartEditor: function () {
    return {
      enable: vi.fn(),
      disable: vi.fn(),
      display: vi.fn(),
    };
  },
}));

vi.mock('../../../../ts/world/editors/parkingEditor.js', () => ({
  ParkingEditor: function () {
    return {
      enable: vi.fn(),
      disable: vi.fn(),
      display: vi.fn(),
    };
  },
}));

vi.mock('../../../../ts/world/editors/lightEditor.js', () => ({
  LightEditor: function () {
    return {
      enable: vi.fn(),
      disable: vi.fn(),
      display: vi.fn(),
    };
  },
}));

vi.mock('../../../../ts/world/editors/targetEditor.js', () => ({
  TargetEditor: function () {
    return {
      enable: vi.fn(),
      disable: vi.fn(),
      display: vi.fn(),
    };
  },
}));

vi.mock('../../../../ts/world/editors/yieldEditor.js', () => ({
  YieldEditor: function () {
    return {
      enable: vi.fn(),
      disable: vi.fn(),
      display: vi.fn(),
    };
  },
}));

vi.mock('../../../../ts/world/editors/inspectEditor.js', () => ({
  InspectEditor: function () {
    return {
      enable: vi.fn(),
      disable: vi.fn(),
      display: vi.fn(),
      bindKeyboard: vi.fn(),
      setOnSegmentSelected: vi.fn(),
      getSelectedSegment: vi.fn(() => null),
    };
  },
}));

vi.mock('../../../../ts/panels/keyboardManager.js', () => ({
  KeyboardManager: function () {
    return {
      setBindings: vi.fn(),
      pushBindings: vi.fn(),
      popBindings: vi.fn(),
      dispose: vi.fn(),
      setToggleActive: vi.fn(),
    };
  },
}));

// Track constructed viewports so tests can change the live zoom/offset the
// editor copies into the world on save.
const viewportTracker = vi.hoisted(() => ({
  instances: [] as {
    zoom: number;
    offset: { x: number; y: number };
    dispose: ReturnType<typeof vi.fn>;
  }[],
}));

vi.mock('../../../../ts/viewport/viewport.js', () => ({
  Viewport: function () {
    const id = viewportTracker.instances.length + 1;
    lifecycle.events.push(`new viewport ${id}`);
    const instance = {
      dispose: vi.fn(() => lifecycle.events.push(`dispose viewport ${id}`)),
      canvas: { getContext: vi.fn() } as unknown as HTMLCanvasElement,
      zoom: 1,
      offset: { x: 0, y: 0 },
      mode: 'mouse',
      setMode: vi.fn(),
      setTouchPanMode: vi.fn(),
      recenterOn: vi.fn(),
      reset: vi.fn(),
      getOffset: vi.fn(() => ({ x: 0, y: 0 })),
      drawScaleIndicator: vi.fn(),
      getZoom: vi.fn(() => 1),
      getMouse: vi.fn(() => ({ x: 0, y: 0 })),
      getPixelsPerMeter: vi.fn(() => 10),
      getVisibleBounds: vi.fn(() => ({
        minX: -1000,
        minY: -1000,
        maxX: 1000,
        maxY: 1000,
      })),
      getRenderRadius: vi.fn(() => 1000),
    };
    viewportTracker.instances.push(instance);
    return instance;
  },
}));

vi.mock('../../../../ts/mini-map/miniMap.js', () => ({
  MiniMap: function () {
    return {
      draw: vi.fn(),
      setOnRecenter: vi.fn(),
      enableInput: vi.fn(),
      disableInput: vi.fn(),
      dispose: vi.fn(() => lifecycle.events.push('dispose mini-map')),
      viewport: {
        canvas: { getContext: vi.fn() } as unknown as HTMLCanvasElement,
        zoom: 1,
        offset: { x: 0, y: 0 },
        setMode: vi.fn(),
        reset: vi.fn(),
        getOffset: vi.fn(() => ({ x: 0, y: 0 })),
        getZoom: vi.fn(() => 1),
      },
    };
  },
  wireMiniMapWheelZoom: vi.fn(),
}));

vi.mock('../../../../ts/store/storeManager.js', () => ({
  StoreManager: {
    getActiveWorld: vi.fn(() => null),
    getInstance: vi.fn(() => ({
      setEditorWorld: vi.fn(() => true),
    })),
  },
}));

vi.mock('../../../../ts/math/osm-importer/osm.js', () => {
  const emptyResult = {
    points: [],
    segments: [],
    lights: [],
    crossings: [],
    stops: [],
    yields: [],
    buildings: [],
  };
  return {
    Osm: {
      parseRoads: vi.fn(() => ({ ...emptyResult })),
      // The editor drives the chunked generator; default yields once (100%)
      // then completes with an empty result.
      parseRoadsChunked: vi.fn(function* () {
        yield 1;
        return { ...emptyResult };
      }),
    },
  };
});

// Track Stop/Yield marking instantiation so the OSM per-lane expansion can be
// asserted without reaching into the editor's private world.
const markingTrackers = vi.hoisted(() => ({
  stops: [] as { type: string }[],
  yields: [] as { type: string }[],
}));

vi.mock('../../../../ts/world/markings/stop.js', () => ({
  Stop: class {
    type = 'stop';
    constructor(
      public center: unknown,
      public directionVector: unknown,
    ) {
      markingTrackers.stops.push(this);
    }
    setAnchor(): void {}
  },
}));

vi.mock('../../../../ts/world/markings/yield.js', () => ({
  Yield: class {
    type = 'yield';
    constructor(
      public center: unknown,
      public directionVector: unknown,
    ) {
      markingTrackers.yields.push(this);
    }
    setAnchor(): void {}
  },
}));

// The page host obtains its custom elements through
// `requireElement(tag, Class)`, which checks `instanceof Class`. The real
// element modules need a browser, so each is replaced by a bare class and the
// matching mock element is made an instance of it (see `asInstanceOf`).
vi.mock('../../../../ts/ui/molecules/editorToolbar.js', () => ({
  EditorToolbarElement: class {},
}));
vi.mock('../../../../ts/ui/molecules/toolOptions.js', () => ({
  ToolOptionsElement: class {},
}));
vi.mock('../../../../ts/ui/molecules/phoneNav.js', () => ({
  PhoneNavElement: class {},
}));
vi.mock('../../../../ts/ui/organisms/worldSetup.js', () => ({
  WorldSetupElement: class {},
}));
vi.mock('../../../../ts/ui/molecules/shortcutsToolbar.js', () => ({
  ShortcutsToolbarElement: class {},
}));
vi.mock('../../../../ts/ui/molecules/worldLayersToolbar.js', () => ({
  WorldLayersToolbarElement: class {},
}));
vi.mock('../../../../ts/ui/molecules/generationProgress.js', () => ({
  GenerationProgressElement: class {},
}));
vi.mock('../../../../ts/ui/organisms/worldEditorPanel.js', () => ({
  WorldEditorPanelElement: class {},
}));

// ── Module under test ─────────────────────────────────────

import { WorldEditor } from '../../../../ts/world/page/worldEditorPage.js';
import { EditorToolbarElement } from '../../../../ts/ui/molecules/editorToolbar.js';
import { ToolOptionsElement } from '../../../../ts/ui/molecules/toolOptions.js';
import { WorldSetupElement } from '../../../../ts/ui/organisms/worldSetup.js';
import { ShortcutsToolbarElement } from '../../../../ts/ui/molecules/shortcutsToolbar.js';
import { WorldLayersToolbarElement } from '../../../../ts/ui/molecules/worldLayersToolbar.js';
import { GenerationProgressElement } from '../../../../ts/ui/molecules/generationProgress.js';
import { WorldEditorPanelElement } from '../../../../ts/ui/organisms/worldEditorPanel.js';
import { DEFAULT_LAYER_VISIBILITY } from '../../../../ts/world/types.js';
import type {
  EditorType,
  WorldEditorPersistence,
  WorldLayerVisibility,
} from '../../../../ts/world/types.js';
import { World } from '../../../../ts/world/world.js';
import { Graph } from '../../../../ts/math/graph/graph.js';
import { Osm } from '../../../../ts/math/osm-importer/osm.js';
import { Point } from '../../../../ts/math/primitives/point.js';
import { Segment } from '../../../../ts/math/primitives/segment.js';

// ── Helpers ───────────────────────────────────────────────

/** Makes a mock element pass `instanceof ctor` without changing its members. */
function asInstanceOf<T extends object>(
  mock: T,
  ctor: { prototype: object },
): T {
  return Object.setPrototypeOf(mock, ctor.prototype) as T;
}

asInstanceOf(toolbarMocks.editorToolbar, EditorToolbarElement);
asInstanceOf(toolbarMocks.toolOptions, ToolOptionsElement);
asInstanceOf(toolbarMocks.worldToolbar, WorldSetupElement);
asInstanceOf(toolbarMocks.shortcutsToolbar, ShortcutsToolbarElement);
asInstanceOf(toolbarMocks.worldLayersToolbar, WorldLayersToolbarElement);
asInstanceOf(toolbarMocks.worldEditorPanel, WorldEditorPanelElement);

function makeCanvas(): HTMLCanvasElement {
  return {
    width: 800,
    height: 600,
    getContext: vi.fn(() => ({
      restore: vi.fn(),
      save: vi.fn(),
      clearRect: vi.fn(),
      translate: vi.fn(),
      scale: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      stroke: vi.fn(),
      fill: vi.fn(),
      arc: vi.fn(),
      fillText: vi.fn(),
      measureText: vi.fn(() => ({ width: 10 })),
      globalAlpha: 1,
      strokeStyle: '',
      fillStyle: '',
      lineWidth: 1,
      lineCap: 'butt',
      setTransform: vi.fn(),
    })),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    getBoundingClientRect: vi.fn(() => ({
      left: 0,
      top: 0,
      width: 800,
      height: 600,
    })),
    style: {} as CSSStyleDeclaration,
  } as unknown as HTMLCanvasElement;
}

function createEditor(): WorldEditor {
  return new WorldEditor(makeCanvas(), makeCanvas());
}

/** A serialized world (as it comes out of storage) whose graph has `n` points. */
function serializedWorld(n: number): object {
  const points = Array.from({ length: n }, (_, i) => new Point(i * 10, 0));
  return JSON.parse(JSON.stringify(new World(new Graph(points, []))));
}

interface SavedWorldSnapshot {
  pointCount: number;
  zoom: number;
  offset: { x: number; y: number };
}

interface FakePersistence extends WorldEditorPersistence {
  /** What the editor handed to `setEditorWorld`, captured at call time. */
  saved: SavedWorldSnapshot[];
  savedVisibility: WorldLayerVisibility[];
  calls: string[];
}

/** In-memory persistence port; `calls` records the order of port usage. */
function makePersistence(
  opts: {
    editorWorld?: object | null;
    activeWorld?: object | null;
    layers?: Partial<WorldLayerVisibility> | null;
    saveResult?: boolean;
  } = {},
): FakePersistence {
  const fake: FakePersistence = {
    saved: [],
    savedVisibility: [],
    calls: [],
    getEditorWorld: () => {
      fake.calls.push('getEditorWorld');
      return opts.editorWorld ?? null;
    },
    getActiveWorld: () => {
      fake.calls.push('getActiveWorld');
      return opts.activeWorld ?? null;
    },
    selectEditorWorld: () => {
      fake.calls.push('selectEditorWorld');
    },
    setEditorWorld: (world: object) => {
      fake.calls.push('setEditorWorld');
      const w = world as World;
      fake.saved.push({
        pointCount: w.graph.points.length,
        zoom: w.zoom!,
        offset: { x: w.offset!.x, y: w.offset!.y },
      });
      return opts.saveResult ?? true;
    },
    loadLayerVisibility: () => {
      fake.calls.push('loadLayerVisibility');
      return opts.layers ?? null;
    },
    saveLayerVisibility: (visibility: WorldLayerVisibility) => {
      fake.calls.push('saveLayerVisibility');
      fake.savedVisibility.push(visibility);
    },
  };
  return fake;
}

function createEditorWith(persistence: WorldEditorPersistence): WorldEditor {
  return new WorldEditor(makeCanvas(), makeCanvas(), persistence);
}

beforeEach(() => {
  LS_STORE[LS_EDITOR_LAYERS_KEY] = JSON.stringify({
    roads: true,
    markings: true,
    corridors: false,
    itemBases: false,
    trees: true,
    buildings: false,
  });
});

afterEach(() => {
  for (const k in LS_STORE) delete LS_STORE[k];
  vi.clearAllMocks();
});

// ── Tests ─────────────────────────────────────────────────

describe('WorldEditor', () => {
  describe('construction', () => {
    it('creates editor with canvas context', () => {
      const editor = createEditor();
      expect(editor).toBeInstanceOf(WorldEditor);
    });

    it('loads layer visibility from localStorage', () => {
      const stored = JSON.parse(LS_STORE[LS_EDITOR_LAYERS_KEY]);
      expect(stored.buildings).toBe(false);
      expect(stored.corridors).toBe(false);
    });

    it('toolbar setVisibility is called during construction', () => {
      createEditor();
      expect(toolbarMocks.worldLayersToolbar.setVisibility).toHaveBeenCalled();
    });
  });

  describe('layer visibility', () => {
    it('persists to localStorage when change listener fires', () => {
      createEditor();

      expect(captured.changeListener).toBeInstanceOf(Function);

      const newVisibility: Record<string, boolean> = {
        roads: false,
        markings: false,
        corridors: false,
        itemBases: true,
        trees: false,
        buildings: true,
      };
      captured.changeListener!(newVisibility);

      const saved = JSON.parse(LS_STORE[LS_EDITOR_LAYERS_KEY]);
      expect(saved.roads).toBe(false);
      expect(saved.buildings).toBe(true);
      expect(saved.itemBases).toBe(true);
    });

    it('defaults match DEFAULT_LAYER_VISIBILITY when nothing stored', () => {
      delete LS_STORE[LS_EDITOR_LAYERS_KEY];

      createEditor();

      expect(DEFAULT_LAYER_VISIBILITY.roads).toBe(true);
      expect(DEFAULT_LAYER_VISIBILITY.markings).toBe(true);
      expect(DEFAULT_LAYER_VISIBILITY.corridors).toBe(true);
      expect(DEFAULT_LAYER_VISIBILITY.itemBases).toBe(false);
      expect(DEFAULT_LAYER_VISIBILITY.trees).toBe(true);
      expect(DEFAULT_LAYER_VISIBILITY.buildings).toBe(true);
    });
  });

  describe('editor mode switching', () => {
    it('default mode enables graph editor', () => {
      createEditor();
      expect(
        toolbarMocks.editorToolbar.setModeChangeListener,
      ).toHaveBeenCalled();
    });

    it('switching mode disables old editor and enables new one', () => {
      const editor = createEditor();
      editor.setMode('stop');
      expect(toolbarMocks.worldLayersToolbar.setVisibility).toHaveBeenCalled();
    });

    it('each editor type can be activated', () => {
      const editor = createEditor();

      const modes: EditorType[] = [
        'graph',
        'marking',
        'stop',
        'crossing',
        'start',
        'parking',
        'light',
        'target',
        'corridor',
        'yield',
        'inspect',
      ];

      for (const mode of modes) {
        expect(() => editor.setMode(mode)).not.toThrow();
      }
    });

    it('setMode through mode listener callback works', () => {
      createEditor();

      expect(captured.modeListener).toBeInstanceOf(Function);
      expect(() => captured.modeListener!('corridor')).not.toThrow();
    });
  });

  describe('auto-regen', () => {
    it('regenerateItems does not throw', () => {
      const editor = createEditor();
      expect(() => editor.regenerateItems()).not.toThrow();
    });

    it('setAutoRegen listener fires but does not throw', () => {
      createEditor();
      expect(captured.autoRegenListener).toBeInstanceOf(Function);
      expect(() => captured.autoRegenListener!(true)).not.toThrow();
      expect(() => captured.autoRegenListener!(false)).not.toThrow();
    });
  });

  describe('setViewportMode', () => {
    it('switching viewport mode does not throw', () => {
      const editor = createEditor();
      expect(() => editor.setViewportMode('touchpad')).not.toThrow();
    });

    it('setViewportMode through toolbar callback works', () => {
      createEditor();
      expect(captured.viewportModeListener).toBeInstanceOf(Function);
      expect(() => captured.viewportModeListener!('touchpad')).not.toThrow();
    });
  });

  describe('dispose', () => {
    it('dispose recreates world without throwing', () => {
      const editor = createEditor();
      expect(() => editor.dispose()).not.toThrow();
    });
  });

  describe('replacing the world', () => {
    it('builds the first world without tearing anything down', () => {
      lifecycle.events.length = 0;

      createEditor();

      expect(lifecycle.events.filter((e) => e.startsWith('dispose'))).toEqual(
        [],
      );
      // setMode('graph') disables the new tools, then enables the graph tool.
      expect(lifecycle.events[0]).toMatch(/^new viewport \d+$/);
      expect(lifecycle.events.at(-1)).toMatch(/^enable graph \d+$/);
    });

    it('disables the old tools and disposes the old view before the new ones exist', () => {
      const editor = createEditor();
      const oldViewport = viewportTracker.instances.at(-1)!;
      const oldViewportId = viewportTracker.instances.length;
      const oldGraphId = lifecycle.graphEditors;
      lifecycle.events.length = 0;

      editor.dispose(); // re-initialises the editor with an empty world

      const order = (event: string): number => lifecycle.events.indexOf(event);
      const disabledOldTool = order(`disable graph ${oldGraphId}`);
      const disposedOldView = order(`dispose viewport ${oldViewportId}`);
      const builtNewView = order(`new viewport ${oldViewportId + 1}`);
      const enabledNewTool = order(`enable graph ${oldGraphId + 1}`);

      expect(disabledOldTool).toBeGreaterThanOrEqual(0);
      expect(disposedOldView).toBeGreaterThan(disabledOldTool);
      expect(lifecycle.events).toContain('dispose mini-map');
      expect(builtNewView).toBeGreaterThan(disposedOldView);
      expect(enabledNewTool).toBeGreaterThan(builtNewView);
      expect(oldViewport.dispose).toHaveBeenCalledOnce();
      // The old tool is never switched back on.
      expect(lifecycle.events).not.toContain(`enable graph ${oldGraphId}`);
    });

    it('selecting another world in the toolbar tears the old one down too', () => {
      createEditor();
      const oldViewport = viewportTracker.instances.at(-1)!;

      const { onWorldSelected } = (
        toolbarMocks.worldToolbar.configureSelectors as ReturnType<typeof vi.fn>
      ).mock.calls.at(-1)![0] as {
        onWorldSelected: (entry: { data: unknown } | null) => void;
      };
      onWorldSelected(null);

      expect(oldViewport.dispose).toHaveBeenCalledOnce();
      expect(viewportTracker.instances.at(-1)).not.toBe(oldViewport);
    });
  });

  describe('initializeEditors', () => {
    it('returns editors object with all required keys', () => {
      const viewport = {
        canvas: makeCanvas(),
      } as unknown as import('../../../../ts/viewport/viewport.js').Viewport;
      const worldLike = {
        graph: {},
      } as import('../../../../ts/world/world.js').World;
      const editor = createEditor();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const editors = (editor as any).initializeEditors(viewport, worldLike);

      const expected: EditorType[] = [
        'graph',
        'marking',
        'stop',
        'crossing',
        'start',
        'parking',
        'light',
        'target',
        'corridor',
        'yield',
        'inspect',
      ];
      for (const key of expected) {
        expect(editors[key]).toBeDefined();
      }
    });
  });

  describe('save', () => {
    it('save does not throw', () => {
      const editor = createEditor();
      expect(() => editor.save()).not.toThrow();
    });
  });

  describe('openOsmPanel / closeOsmPanel', () => {
    it('openOsmPanel sets osmPanel display to block', () => {
      const editor = createEditor();
      const osmPanelEl = domElements.get('osmPanel') as Record<string, unknown>;
      expect(() => editor.openOsmPanel()).not.toThrow();
      expect(osmPanelEl.style).toBeDefined();
    });

    it('closeOsmPanel sets osmPanel display to none', () => {
      const editor = createEditor();
      expect(() => editor.closeOsmPanel()).not.toThrow();
    });
  });

  describe('parseOsmData', () => {
    it('parseOsmData with empty text area alerts user', () => {
      const editor = createEditor();
      editor.parseOsmData();
      expect(alert).toHaveBeenCalled();
    });

    it('parseOsmData stores parsed data via mock', async () => {
      const editor = createEditor();
      const osmDataEl = domElements.get('osmDataContainer') as Record<
        string,
        unknown
      >;
      osmDataEl.value = '{"elements":[]}';
      await editor.parseOsmData();
    });

    it('expands an OSM stop seed into one Stop marking per approach lane', async () => {
      markingTrackers.stops.length = 0;
      const p1 = new Point(0, 0);
      const p2 = new Point(200, 0);
      // Two-way 2-lane road; stop node at p2 with seed direction upstream (-1,0)
      // → expansion yields exactly one entering-lane Stop marking. The editor
      // consumes the chunked parser, so return a generator completing with it.
      const parsed = {
        points: [p1, p2],
        segments: [new Segment(p1, p2, false, false, { lanes: 2 })],
        lights: [],
        crossings: [],
        stops: [
          {
            center: p2,
            directionVector: new Point(-1, 0),
            width: 100,
            height: 100,
          },
        ],
        yields: [],
        buildings: [],
      };
      vi.mocked(Osm.parseRoadsChunked).mockReturnValueOnce(
        (function* () {
          yield 1;
          return parsed;
        })() as unknown as ReturnType<typeof Osm.parseRoadsChunked>,
      );

      const editor = createEditor();
      const osmDataEl = domElements.get('osmDataContainer') as Record<
        string,
        unknown
      >;
      osmDataEl.value = '{"elements":[]}';
      await editor.parseOsmData();

      expect(markingTrackers.stops.length).toBe(1);
      expect(markingTrackers.stops[0].type).toBe('stop');
    });
  });

  describe('draw', () => {
    it('draw does not throw', () => {
      const editor = createEditor();
      expect(() => editor.draw()).not.toThrow();
    });

    it('the scale label is at the bottom, right of the mini-map', () => {
      createEditor().draw();
      const viewport = viewportTracker.instances.at(-1) as unknown as {
        drawScaleIndicator: ReturnType<typeof vi.fn>;
      };
      // Mini-map: 180 px with a gap of 16 on both sides.
      expect(viewport.drawScaleIndicator).toHaveBeenLastCalledWith(
        expect.anything(),
        800,
        600,
        212,
      );
    });
  });

  describe('animate', () => {
    it('keeps a single frame loop however often it is started', () => {
      const originalRaf = globalThis.requestAnimationFrame;
      const frames = new Map<number, () => void>();
      let nextId = 1;
      vi.stubGlobal('requestAnimationFrame', (cb: () => void) => {
        frames.set(nextId, cb);
        return nextId++;
      });
      vi.stubGlobal('cancelAnimationFrame', (id: number) => {
        frames.delete(id);
      });
      try {
        const editor = createEditor();
        const draw = vi.spyOn(editor, 'draw').mockImplementation(() => {});

        // e.g. boot + two window resizes that (wrongly) restart the loop
        editor.animate();
        editor.animate();
        editor.animate();
        expect(frames.size).toBe(1);

        // Running one frame draws once and schedules exactly one successor.
        draw.mockClear();
        const [id, frame] = [...frames.entries()][0];
        frames.delete(id);
        frame();
        expect(draw).toHaveBeenCalledTimes(1);
        expect(frames.size).toBe(1);

        editor.pause();
        expect(frames.size).toBe(0);
      } finally {
        vi.stubGlobal('requestAnimationFrame', originalRaf);
      }
    });

    it('steps the world once per animation frame, never from draw() or pause()', () => {
      const originalRaf = globalThis.requestAnimationFrame;
      let pending: (() => void) | null = null;
      vi.stubGlobal('requestAnimationFrame', (cb: () => void) => {
        pending = cb;
        return 1;
      });
      vi.stubGlobal('cancelAnimationFrame', () => {
        pending = null;
      });
      const update = vi.spyOn(World.prototype, 'update');
      try {
        const editor = createEditor();
        update.mockClear();

        // Extra repaints (window resize, UI events) do not advance time.
        editor.draw();
        editor.draw();
        expect(update).not.toHaveBeenCalled();

        // Each animation frame is exactly one world step.
        editor.animate();
        expect(update).toHaveBeenCalledTimes(1);
        (pending as (() => void) | null)?.();
        expect(update).toHaveBeenCalledTimes(2);

        // The `?paused=1` hook: one repaint, no step, no further frames.
        editor.pause();
        expect(pending).toBeNull();
        expect(update).toHaveBeenCalledTimes(2);
      } finally {
        update.mockRestore();
        vi.stubGlobal('requestAnimationFrame', originalRaf);
      }
    });
  });

  describe('injected persistence — initial world', () => {
    it('opens the editor world in preference to the active store world', () => {
      const persistence = makePersistence({
        editorWorld: serializedWorld(3),
        activeWorld: serializedWorld(1),
      });
      const editor = createEditorWith(persistence);

      editor.save();
      expect(persistence.saved[0].pointCount).toBe(3);
      // The active world is never consulted when an editor world exists.
      expect(persistence.calls).not.toContain('getActiveWorld');
    });

    it('selects the editor world before the selectors are configured', () => {
      const persistence = makePersistence({ editorWorld: serializedWorld(2) });
      toolbarMocks.worldToolbar.configureSelectors = vi.fn(() => {
        persistence.calls.push('configureSelectors');
      });

      createEditorWith(persistence);

      const select = persistence.calls.indexOf('selectEditorWorld');
      const configure = persistence.calls.indexOf('configureSelectors');
      expect(select).toBeGreaterThanOrEqual(0);
      expect(configure).toBeGreaterThan(select);
    });

    it('falls back to the active store world when no editor world exists', () => {
      const persistence = makePersistence({
        editorWorld: null,
        activeWorld: serializedWorld(4),
      });
      const editor = createEditorWith(persistence);

      editor.save();
      expect(persistence.saved[0].pointCount).toBe(4);
      expect(persistence.calls).not.toContain('selectEditorWorld');
    });

    it('starts with an empty world when storage has neither', () => {
      const persistence = makePersistence();
      const editor = createEditorWith(persistence);

      editor.save();
      expect(persistence.saved[0].pointCount).toBe(0);
    });
  });

  describe('injected persistence — layer visibility', () => {
    it('merges a partial stored preference over the defaults', () => {
      const persistence = makePersistence({
        layers: { buildings: false, itemBases: true },
      });
      createEditorWith(persistence);

      expect(
        toolbarMocks.worldLayersToolbar.setVisibility,
      ).toHaveBeenCalledWith({
        ...DEFAULT_LAYER_VISIBILITY,
        buildings: false,
        itemBases: true,
      });
    });

    it('uses the defaults when nothing is stored', () => {
      createEditorWith(makePersistence({ layers: null }));

      expect(
        toolbarMocks.worldLayersToolbar.setVisibility,
      ).toHaveBeenCalledWith(DEFAULT_LAYER_VISIBILITY);
    });

    it('persists later changes through the port, not localStorage', () => {
      const persistence = makePersistence();
      createEditorWith(persistence);
      vi.mocked(localStorage.setItem).mockClear();

      const next: WorldLayerVisibility = {
        ...DEFAULT_LAYER_VISIBILITY,
        roads: false,
        trees: false,
      };
      captured.changeListener!(next);

      expect(persistence.savedVisibility).toEqual([next]);
      expect(localStorage.setItem).not.toHaveBeenCalled();
    });
  });

  describe('injected persistence — save', () => {
    it('copies the live viewport zoom/offset into the world before saving', () => {
      const persistence = makePersistence();
      const editor = createEditorWith(persistence);
      const viewport = viewportTracker.instances.at(-1)!;
      viewport.zoom = 3;
      viewport.offset = { x: 5, y: 7 };

      editor.save();

      expect(persistence.saved).toEqual([
        { pointCount: 0, zoom: 3, offset: { x: 5, y: 7 } },
      ]);
    });

    it('refreshes the world list and downloads the file on success', () => {
      const editor = createEditorWith(makePersistence({ saveResult: true }));

      editor.save();

      expect(alert).not.toHaveBeenCalled();
      expect(toolbarMocks.worldToolbar.refreshWorldList).toHaveBeenCalledTimes(
        1,
      );
      const link = mockDoc.createElement.mock.results.at(-1)!.value as {
        click: ReturnType<typeof vi.fn>;
        setAttribute: ReturnType<typeof vi.fn>;
      };
      expect(link.click).toHaveBeenCalledTimes(1);
      expect(link.setAttribute).toHaveBeenCalledWith(
        'download',
        expect.stringMatching(/^world_\d{4}-\d{2}-\d{2}\.world$/),
      );
    });

    it('still alerts, refreshes, and downloads when storage rejects the world', () => {
      const editor = createEditorWith(makePersistence({ saveResult: false }));

      editor.save();

      const link = mockDoc.createElement.mock.results.at(-1)!.value as {
        click: ReturnType<typeof vi.fn>;
      };
      const alertOrder = vi.mocked(alert).mock.invocationCallOrder[0];
      const refreshOrder = (
        toolbarMocks.worldToolbar.refreshWorldList as ReturnType<typeof vi.fn>
      ).mock.invocationCallOrder[0];
      const clickOrder = link.click.mock.invocationCallOrder[0];
      expect(alert).toHaveBeenCalledTimes(1);
      expect(alertOrder).toBeLessThan(refreshOrder);
      expect(refreshOrder).toBeLessThan(clickOrder);
    });
  });

  describe('OSM import view ports', () => {
    const progress = asInstanceOf(
      {
        start: vi.fn(),
        update: vi.fn(),
        finish: vi.fn(),
      },
      GenerationProgressElement,
    );

    beforeEach(() => {
      querySelectors.set('generation-progress', progress);
      (domElements.get('osmDataContainer') as Record<string, unknown>).value =
        '{"elements":[]}';
    });

    afterEach(() => {
      querySelectors.delete('generation-progress');
      (domElements.get('osmDataContainer') as Record<string, unknown>).value =
        '';
    });

    const busyCalls = (): boolean[] =>
      (
        toolbarMocks.worldLayersToolbar.setBusy as ReturnType<typeof vi.fn>
      ).mock.calls.map((c) => c[0] as boolean);

    it('drives start → update → finish and toggles busy on success', async () => {
      const editor = createEditorWith(makePersistence());
      vi.clearAllMocks();

      await editor.parseOsmData();

      expect(progress.start).toHaveBeenCalledTimes(1);
      expect(progress.start).toHaveBeenCalledWith('Importing OSM data…');
      expect(progress.update).toHaveBeenCalled();
      expect(progress.finish).toHaveBeenCalledTimes(1);
      expect(progress.start.mock.invocationCallOrder[0]).toBeLessThan(
        progress.update.mock.invocationCallOrder[0],
      );
      expect(progress.update.mock.invocationCallOrder.at(-1)!).toBeLessThan(
        progress.finish.mock.invocationCallOrder[0],
      );
      expect(busyCalls()).toEqual([true, false]);
      expect(alert).not.toHaveBeenCalled();
    });

    it('finishes the overlay and clears busy when the import fails', async () => {
      const editor = createEditorWith(makePersistence());
      vi.clearAllMocks();
      vi.mocked(Osm.parseRoadsChunked).mockImplementationOnce(() => {
        throw new Error('boom');
      });

      await editor.parseOsmData();

      expect(alert).toHaveBeenCalledTimes(1);
      expect(progress.start).toHaveBeenCalledTimes(1);
      expect(progress.finish).toHaveBeenCalledTimes(1);
      expect(busyCalls()).toEqual([true, false]);
    });

    it('finishes the overlay and clears busy on malformed JSON', async () => {
      (domElements.get('osmDataContainer') as Record<string, unknown>).value =
        '{not json';
      const editor = createEditorWith(makePersistence());
      vi.clearAllMocks();

      await editor.parseOsmData();

      expect(alert).toHaveBeenCalledTimes(1);
      expect(progress.finish).toHaveBeenCalledTimes(1);
      expect(busyCalls()).toEqual([true, false]);
    });

    it('releases the generation guard so a later import can run', async () => {
      const editor = createEditorWith(makePersistence());
      vi.mocked(Osm.parseRoadsChunked).mockImplementationOnce(() => {
        throw new Error('boom');
      });
      await editor.parseOsmData();
      vi.clearAllMocks();

      await editor.parseOsmData();

      expect(progress.start).toHaveBeenCalledTimes(1);
      expect(progress.finish).toHaveBeenCalledTimes(1);
      expect(alert).not.toHaveBeenCalled();
    });
  });
});
