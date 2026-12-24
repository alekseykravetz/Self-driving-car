/**
 * World-editor page coordinator (Layer 4 page host).
 *
 * Wires the page together: canvas + viewport + mini-map, the toolbars and
 * side panel, the keyboard manager, storage, and the domain editor tools in
 * `ts/world/editors/`. It is the only world-editor module allowed to import
 * the viewport, mini-map, input-manager, and UI layers; the editor tools
 * themselves depend on the structural ports in `ts/world/types.ts` instead.
 */
import {
  DEFAULT_LAYER_VISIBILITY,
  type EditorType,
  type SegmentMetadata,
  type WorldEditorPersistence,
  type WorldLayerVisibility,
} from '../types.js';
import type { VisibleWorldRect } from '../../math/primitives/rect.js';
import type { World } from '../world.js';
import { loadWorldOrEmpty } from '../loader/loadWorld.js';
import { WorldGenerator } from '../generation/worldGenerator.js';
import { GraphEditor } from '../editors/graphEditor.js';
import { MarkingEditor } from '../editors/markingEditor.js';
import { CorridorEditor } from '../editors/corridorEditor.js';
import { InspectEditor } from '../editors/inspectEditor.js';
import { StopEditor } from '../editors/stopEditor.js';
import { CrossingEditor } from '../editors/crossingEditor.js';
import { StartEditor } from '../editors/startEditor.js';
import { ParkingEditor } from '../editors/parkingEditor.js';
import { LightEditor } from '../editors/lightEditor.js';
import { TargetEditor } from '../editors/targetEditor.js';
import { YieldEditor } from '../editors/yieldEditor.js';
import { WorldEditorOsmImporter } from '../editors/worldEditorOsmImport.js';
import {
  segmentToMetadata,
  applyMetadataToSegment,
} from '../editors/segmentMetadata.js';
import { scale } from '../../math/utils.js';
import type { Viewport } from '../../viewport/viewport.js';
import { createWorldView } from '../../viewport/worldView.js';
import type { WorldView } from '../../viewport/worldView.js';
import { wireMiniMapWheelZoom } from '../../mini-map/miniMap.js';
import type { MiniMap } from '../../mini-map/miniMap.js';
import { KeyboardManager } from '../../input/keyboardManager.js';
import { zoomViewBindings } from '../../input/viewShortcuts.js';
import { WorldSetupElement } from '../../ui/organisms/worldSetup.js';
import { WorldLayersToolbarElement } from '../../ui/molecules/worldLayersToolbar.js';
import { ShortcutsToolbarElement } from '../../ui/molecules/shortcutsToolbar.js';
import { EditorToolbarElement } from '../../ui/molecules/editorToolbar.js';
import { ToolOptionsElement } from '../../ui/molecules/toolOptions.js';
import type { ToolOption } from '../../ui/molecules/toolOptions.js';
import { GenerationProgressElement } from '../../ui/molecules/generationProgress.js';
import { WorldEditorPanelElement } from '../../ui/organisms/worldEditorPanel.js';
import { optionalElement, requireElement } from '../../ui/atoms/dom.js';
import {
  isPhoneLayout,
  onPhoneLayoutChange,
} from '../../ui/atoms/breakpoint.js';
import { PhoneNavElement } from '../../ui/molecules/phoneNav.js';
import { PhoneSheets } from '../../ui/organisms/phoneSheets.js';
import { StoreWorldEditorPersistence } from './storeWorldEditorPersistence.js';
import { FrameLoop } from '../../rendering/frameLoop.js';
import { showPageError } from '../../ui/atoms/pageError.js';

/** Size of the square mini-map, in the bottom-left corner of the map. */
export const EDITOR_MINI_MAP_SIZE = 180;
const EDGE_GAP = 16;

/** The options of the tools that have any; the ids are their key bindings. */
const TOOL_OPTIONS: Partial<Record<EditorType, ToolOption[]>> = {
  graph: [
    {
      id: 'keyO',
      label: 'One-way',
      key: 'O',
      title: 'Draw one-way roads (or hold O)',
      toggle: true,
    },
    {
      id: 'keyH',
      label: 'Hard separation',
      key: 'H',
      title: 'Draw roads with a solid line between the directions (or hold H)',
      toggle: true,
    },
    {
      id: 'keyS',
      label: 'Path start',
      key: 'S',
      title: 'Then click where the shortest path starts',
    },
    {
      id: 'keyE',
      label: 'Path end',
      key: 'E',
      title: 'Then click where the shortest path ends',
    },
    { id: 'keyC', label: 'Clear path', key: 'C', title: 'Clear the path' },
  ],
  corridor: [
    {
      id: 'keyT',
      label: 'Open tunnel',
      key: 'T',
      title: 'Leave both ends of the next corridor open (or hold T)',
      toggle: true,
    },
  ],
};

/** Options that need a point of the map, and what to tell the user. */
const POINT_HINTS: Record<string, string> = {
  keyS: 'Click where the path starts',
  keyE: 'Click where the path ends',
};

export interface Editor {
  enable(): void;
  disable(): void;
  /** `visible` is the frame's visible rectangle, for a tool that culls. */
  display(visible?: VisibleWorldRect): void;
  dispose?(): void; // Optional dispose method (GraphEditor has it)
}

type Editors = {
  [key in EditorType]: Editor;
};

export class WorldEditor {
  #canvas: HTMLCanvasElement;
  #ctx: CanvasRenderingContext2D;
  #miniMapCanvas: HTMLCanvasElement;

  #world!: World;
  // The current world's viewport and mini-map, built and disposed together.
  #worldView: WorldView | null = null;
  #viewport!: Viewport;
  #miniMap!: MiniMap;
  // Unset until the first world is initialised (in the constructor).
  #editors: Editors | undefined;
  #mode: EditorType = 'graph';
  #viewportMode: 'mouse' | 'touchpad' = 'mouse';
  #oldGraphHash: string | null = null;
  #autoRegen: boolean = false;
  // The frame loop: one world step, then one draw, per animation frame. Only
  // the step advances time — the extra `draw()` calls from resize / UI events
  // / `pause()` must not. An exception in a frame stops the loop and is shown
  // on the page.
  #loop: FrameLoop = new FrameLoop({
    step: () => this.#world.update(),
    render: () => this.draw(),
    onError: (error) =>
      showPageError('The world editor stopped on an error', error),
  });
  // True while an async (time-sliced) generation is in progress; blocks
  // re-entrant generation requests.
  #generating: boolean = false;

  // Storage port: editor/active world lookup, editor-world save, and the
  // layer-visibility preference.
  #persistence: WorldEditorPersistence;

  // Per-layer visibility (local editor preference, persisted through the
  // storage port — never saved into the world file).
  #layerVisibility: WorldLayerVisibility;
  // True when the graph changed after items were generated, so the rendered
  // buildings/trees are outdated until the user hits Regenerate items.

  // DOM Element References, Use definite assignment assertion
  #saveBtn!: HTMLButtonElement;
  #disposeBtn!: HTMLButtonElement;
  #openOsmPanelBtn!: HTMLButtonElement;
  #osmPanel!: HTMLElement;
  #closeOsmPanelBtn!: HTMLButtonElement;
  #parseOsmDataBtn!: HTMLButtonElement;
  #osmDataContainer!: HTMLTextAreaElement;
  #openOverpassBtn!: HTMLButtonElement;
  #copyFilterBtn!: HTMLButtonElement;
  #editorToolbar!: EditorToolbarElement;
  #toolOptions!: ToolOptionsElement;
  // The option whose point the next click on the map gives, if any.
  #pointOption: string | null = null;
  #worldToolbar!: WorldSetupElement;
  #shortcutsToolbar!: ShortcutsToolbarElement;
  #keyboardManager!: KeyboardManager;
  #worldLayersToolbar!: WorldLayersToolbarElement;
  #worldEditorPanel!: WorldEditorPanelElement;
  #inspectEditor!: InspectEditor;
  #generationProgress: GenerationProgressElement | null = null;
  #phoneSheets: PhoneSheets | null = null;
  #osmImporter!: WorldEditorOsmImporter;

  constructor(
    canvas: HTMLCanvasElement,
    miniMapCanvas: HTMLCanvasElement,
    persistence: WorldEditorPersistence = new StoreWorldEditorPersistence(),
  ) {
    this.#canvas = canvas;
    this.#ctx = canvas.getContext('2d')!;
    this.#persistence = persistence;
    this.#layerVisibility = {
      ...DEFAULT_LAYER_VISIBILITY,
      ...(persistence.loadLayerVisibility() ?? {}),
    };

    this.#miniMapCanvas = miniMapCanvas;
    wireMiniMapWheelZoom(this.#miniMapCanvas, () => this.#miniMap);

    this.#assignElementReferences();
    this.#keyboardManager = new KeyboardManager(this.#shortcutsToolbar);
    this.#osmImporter = new WorldEditorOsmImporter({
      getWorld: () => this.#world,
      getViewport: () => this.#viewport,
      getCanvas: () => this.#canvas,
      getAutoRegen: () => this.#autoRegen,
      onGraphHashUpdated: (hash) => {
        this.#oldGraphHash = hash;
      },
      osmPanel: this.#osmPanel,
      osmDataContainer: this.#osmDataContainer,
      copyFilterBtn: this.#copyFilterBtn,
      worldLayersToolbar: this.#worldLayersToolbar,
      generationProgress: this.#generationProgress,
      generatingGuard: {
        get: () => this.#generating,
        set: (v) => {
          this.#generating = v;
        },
      },
    });

    // Decide which world the editor opens, and reflect that choice as the active
    // store selection *before* the toolbar selectors render so the "Selected"
    // display and world-picker radio stay in sync on every (re-)entry.
    const storedWorld = this.#persistence.getEditorWorld() as World | null;
    let initialWorld: World | null;
    if (storedWorld) {
      this.#persistence.selectEditorWorld();
      initialWorld = storedWorld;
    } else {
      initialWorld = this.#persistence.getActiveWorld() as World | null;
    }

    this.#addEventListeners();
    this.#initializeWorldEditor(initialWorld);
  }

  /* Assigns DOM elements to class properties. */
  #assignElementReferences(): void {
    // Helper function to get elements and type cast
    const getElement = <T extends HTMLElement>(id: string): T => {
      const el = document.getElementById(id);
      if (!el) throw new Error(`Element with ID "${id}" not found.`);
      return el as T; // Use type assertion
    };

    this.#saveBtn = getElement<HTMLButtonElement>('saveBtn');
    this.#disposeBtn = getElement<HTMLButtonElement>('disposeBtn');
    this.#openOsmPanelBtn = getElement<HTMLButtonElement>('openOsmPanelBtn');
    this.#osmPanel = getElement<HTMLElement>('osmPanel');
    this.#closeOsmPanelBtn = getElement<HTMLButtonElement>('closeOsmPanelBtn');
    this.#parseOsmDataBtn = getElement<HTMLButtonElement>('parseOsmDataBtn');
    this.#osmDataContainer =
      getElement<HTMLTextAreaElement>('osmDataContainer');
    this.#openOverpassBtn = getElement<HTMLButtonElement>('openOverpassBtn');
    this.#copyFilterBtn = getElement<HTMLButtonElement>('copyFilterBtn');
    this.#editorToolbar = requireElement(
      'editor-toolbar',
      EditorToolbarElement,
    );
    this.#toolOptions = requireElement('tool-options', ToolOptionsElement);
    this.#worldToolbar = requireElement('world-setup', WorldSetupElement);
    this.#shortcutsToolbar = requireElement(
      'shortcuts-toolbar',
      ShortcutsToolbarElement,
    );
    this.#worldLayersToolbar = requireElement(
      'world-layers-toolbar',
      WorldLayersToolbarElement,
    );
    this.#worldEditorPanel = requireElement(
      'world-editor-panel',
      WorldEditorPanelElement,
    );
    this.#generationProgress = optionalElement(
      'generation-progress',
      GenerationProgressElement,
    );
  }

  /* Adds event listeners to DOM elements. */
  #addEventListeners(): void {
    this.#saveBtn.addEventListener('click', this.save.bind(this));
    this.#disposeBtn.addEventListener('click', this.dispose.bind(this));
    this.#openOsmPanelBtn.addEventListener(
      'click',
      this.openOsmPanel.bind(this),
    );
    this.#closeOsmPanelBtn.addEventListener(
      'click',
      this.closeOsmPanel.bind(this),
    );
    this.#parseOsmDataBtn.addEventListener(
      'click',
      this.parseOsmData.bind(this),
    );
    this.#openOverpassBtn.addEventListener(
      'click',
      this.openOverpassTurbo.bind(this),
    );
    this.#copyFilterBtn.addEventListener(
      'click',
      this.copyOsmFilter.bind(this),
    );

    // Editor mode switching via the <editor-toolbar> custom element
    this.#editorToolbar.setModeChangeListener((mode) => this.setMode(mode));

    // The shared <world-setup> hosts the World group (load/save/dispose/OSM)
    // and the Viewport mode toggle. Reveal the editor-only actions and hide the
    // simulator-only groups (Car, Borders, Tracking, Debug).
    this.#worldToolbar.showWorldEditorActions();
    this.#worldToolbar.hideGroups(
      'car',
      'borders',
      'borders-sep',
      'tracking',
      'tracking-sep',
      'debug',
      'debug-sep',
    );

    // Viewport wheel-mode toggle (mouse vs. touchpad) driven by the toolbar.
    // Adopt the toolbar's initial mode (touchpad by default on mobile).
    this.#viewportMode = this.#worldToolbar.viewportMode;
    this.#worldToolbar.setViewportModeListener((mode) =>
      this.setViewportMode(mode),
    );

    // Populate the shared shortcuts toolbar with the always-active keys.
    // Editor-specific shortcuts (S, E, C, O, H, T) are registered by the
    // editors themselves via KeyboardManager.pushBindings().
    this.#keyboardManager.setBindings([
      // Shared Ctrl / Shift zoom-modifier indicators (the editor is always a
      // full world view, so include the Shift fine-zoom key).
      ...zoomViewBindings(),
      {
        id: 'keyG',
        key: 'g',
        label: 'G',
        title: 'G — Switch to the Graph editor (draw roads)',
        group: 'Editor',
        kind: 'momentary',
        handler: {
          onKeyDown: () => this.setMode('graph'),
        },
      },
      {
        id: 'keyI',
        key: 'i',
        label: 'I',
        title: 'I — Switch to the Inspect tool (view/edit segment metadata)',
        group: 'Editor',
        kind: 'momentary',
        handler: {
          onKeyDown: () => this.setMode('inspect'),
        },
      },
    ]);

    // World selector: loading a file opens it for editing; picking from the
    // library (loaded / editor / store) loads that world into the editor.
    this.#worldToolbar.configureSelectors({
      selectOnWorldFileLoad: true,
      onWorldSelected: (entry) =>
        this.#initializeWorldEditor((entry?.data as World) ?? null),
    });
    // The editor edits a single world; the car selector is irrelevant here.
    this.#worldToolbar.hideSelectedCarRow();

    // World Layers toolbar: per-layer visibility toggles + Regenerate items action.
    this.#worldLayersToolbar.setVisibility(this.#layerVisibility);
    this.#worldLayersToolbar.setChangeListener((visibility) => {
      this.#layerVisibility = visibility;
      this.#persistence.saveLayerVisibility(visibility);
    });
    this.#worldLayersToolbar.setAutoRegenListener((on) => {
      this.#autoRegen = on;
      if (on) this.regenerateItems();
    });
    // The editor has no live traffic, so the heatmap overlay toggle is irrelevant.
    this.#worldLayersToolbar.hideOverlays();

    // ── World Editor Panel — toggle → km sync (stored, fires later) ──
    this.#worldEditorPanel.setToggleOListener((active) =>
      this.#showToggle('keyO', active),
    );
    this.#worldEditorPanel.setToggleHListener((active) =>
      this.#showToggle('keyH', active),
    );
    this.#worldEditorPanel.setToggleTListener((active) =>
      this.#showToggle('keyT', active),
    );

    this.#initPhoneNav();

    this.#toolOptions.setPressListener((id, on, byMouse) =>
      this.#pressOption(id, on, byMouse),
    );
    // Before the tools' own listeners: this click is not for them.
    this.#canvas.addEventListener(
      'mousedown',
      (e) => {
        const id = this.#pointOption;
        if (!id || e.button === 1) return;
        this.#waitForPoint(null);
        e.stopImmediatePropagation();
        if (e.button === 0) this.#keyboardManager.trigger(id);
      },
      { capture: true },
    );
  }

  /** The bottom navigation of a phone, which has only these two tools. */
  #initPhoneNav(): void {
    const nav = optionalElement('phone-nav', PhoneNavElement);
    const element =
      this.#worldEditorPanel.querySelector<HTMLElement>('.side-panel');
    if (!nav || !element) return;
    this.#phoneSheets = new PhoneSheets(
      nav,
      this.#worldToolbar,
      [
        {
          id: 'graph',
          icon: 'graph',
          label: 'Draw',
          run: () => this.setMode('graph'),
        },
        {
          id: 'inspect',
          icon: 'inspect',
          label: 'Inspect',
          run: () => this.setMode('inspect'),
        },
        {
          id: 'save',
          icon: 'save',
          label: 'Save',
          primary: true,
          run: () => this.save(),
        },
        { id: 'road', icon: 'road', label: 'Road', tab: 'road' },
      ],
      {
        element,
        selectTab: (tab) => this.#worldEditorPanel.selectTab(tab),
      },
    );
    this.#phoneSheets.setResting(this.#mode);
    onPhoneLayoutChange((phone) => {
      const hasTool = this.#mode === 'graph' || this.#mode === 'inspect';
      if (phone && !hasTool) this.setMode('graph');
      this.#editorToolbar.showHint(
        this.#pointOption ? POINT_HINTS[this.#pointOption] : null,
      );
    });
  }

  /* Brings the key binding and the option in line with a panel toggle. */
  #showToggle(id: string, active: boolean): void {
    this.#keyboardManager.setToggleActive(id, active);
    this.#toolOptions.setActive(id, active);
  }

  /**
   * An option was pressed. The S and E keys take the point under the pointer.
   * A mouse had to leave that point to press the button, so its next click on
   * the map gives the point; after a tap the tapped point still counts.
   */
  #pressOption(id: string, on: boolean, byMouse: boolean): void {
    this.#waitForPoint(null);
    if (id in POINT_HINTS && byMouse) {
      if (on) this.#waitForPoint(id);
    } else if (id in POINT_HINTS || id === 'keyC') {
      this.#keyboardManager.trigger(id);
    } else {
      this.#keyboardManager.setToggleActive(id, on);
    }
  }

  #waitForPoint(id: string | null): void {
    if (this.#pointOption === id) return;
    if (this.#pointOption)
      this.#toolOptions.setActive(this.#pointOption, false);
    this.#pointOption = id;
    if (id) this.#toolOptions.setActive(id, true);
    this.#editorToolbar.showHint(id ? POINT_HINTS[id] : null);
  }

  /* Initializes or re-initializes the world, viewport, minimap, and tools. */
  #initializeWorldEditor(worldInfo: World | null): void {
    // Release what the previous world registered BEFORE replacing it: the
    // active tool's canvas listeners and keyboard bindings, then the viewport
    // and mini-map listeners. Otherwise every world switch leaves the old
    // tool drawing into the old graph and one more viewport on the canvas.
    this.disableEditors();
    this.#worldView?.dispose();

    this.#world = loadWorldOrEmpty(worldInfo);

    this.#worldView = createWorldView({
      gameCanvas: this.#canvas,
      miniMapCanvas: this.#miniMapCanvas,
      graph: this.#world.graph,
      zoom: this.#world.zoom,
      offset: this.#world.offset,
      viewportMode: this.#viewportMode,
      // A drawing tool is always active in the editor, so single-finger
      // touches draw/select and only two-finger gestures pan/zoom the map.
      touchPanMode: 'two-finger-only',
      miniMapScaler: 0.02,
    });
    this.#viewport = this.#worldView.viewport;
    this.#miniMap = this.#worldView.miniMap;

    const editors = this.initializeEditors(this.#viewport, this.#world);
    this.#editors = editors;

    this.#oldGraphHash = this.#world.graph.hash();

    this.setMode('graph');

    // Wire brush state + metadata + editor toggle sync (after editors exist)
    this.#worldEditorPanel?.setBrushChangeListener((state) => {
      (editors.graph as GraphEditor).setBrushState(state);
    });
    (editors.graph as GraphEditor).setOnToggleChange((key, active) => {
      if (key === 'O') this.#worldEditorPanel?.setToggleOActive(active);
      if (key === 'H') this.#worldEditorPanel?.setToggleHActive(active);
    });
    this.#worldEditorPanel?.setMetadataChangeListener((meta) => {
      this.#applyMetadataToSelectedSegment(meta);
    });
    // Language changes only affect label text; the signage cache key folds the
    // language, so a redraw re-renders the labels in the chosen language.
    this.#worldEditorPanel?.setSignageLanguageChangeListener(() => {
      this.draw();
    });
    // A freshly loaded/created world already has its items generated in memory.
    this.#worldLayersToolbar?.setStale(false);
  }

  /* Creates instances of all editor tools. */
  initializeEditors(viewport: Viewport, world: World): Editors {
    const graphEditor = new GraphEditor(viewport, world.graph);
    graphEditor.bindKeyboard(this.#keyboardManager);

    const corridorEditor = new CorridorEditor(viewport, world);
    corridorEditor.bindKeyboard(this.#keyboardManager);

    const inspectEditor = new InspectEditor(viewport, world);
    inspectEditor.bindKeyboard(this.#keyboardManager);
    this.#inspectEditor = inspectEditor;

    // Wire corridor toggle sync with panel
    corridorEditor.setOnToggleChange((key, active) => {
      if (key === 'T') this.#worldEditorPanel.setToggleTActive(active);
    });

    // Wire inspect editor segment-selected callback
    inspectEditor.setOnSegmentSelected((segment) => {
      this.#worldEditorPanel.showSegmentMetadata(
        segment ? segmentToMetadata(segment) : null,
      );
    });

    const tools: Editors = {
      graph: graphEditor,
      marking: new MarkingEditor(viewport, world),
      stop: new StopEditor(viewport, world),
      crossing: new CrossingEditor(viewport, world),
      start: new StartEditor(viewport, world),
      parking: new ParkingEditor(viewport, world),
      light: new LightEditor(viewport, world),
      target: new TargetEditor(viewport, world),
      corridor: corridorEditor,
      yield: new YieldEditor(viewport, world),
      inspect: inspectEditor,
    };
    return tools;
  }

  /* Sets the active editor mode. */
  setMode(mode: EditorType): void {
    this.#mode = mode;
    this.#waitForPoint(null);
    // A mode that is still latched would stay on in the tool, unseen.
    for (const { id, toggle } of Object.values(TOOL_OPTIONS).flat()) {
      if (toggle) this.#keyboardManager.setToggleActive(id, false);
    }
    this.disableEditors();
    this.#editors?.[mode].enable();
    // Keep the editor-toolbar button highlight in sync (e.g. when the mode is
    // switched via the G / I keyboard shortcuts rather than a button click).
    this.#editorToolbar.highlightMode(mode);
    this.#phoneSheets?.close();
    this.#phoneSheets?.setResting(mode);
    this.#toolOptions.setOptions(TOOL_OPTIONS[mode] ?? []);
    if (mode === 'inspect') {
      this.#worldEditorPanel.showSegmentMetadata(null);
    } else {
      this.#worldEditorPanel.resetToDefaults();
    }
  }

  #applyMetadataToSelectedSegment(meta: Partial<SegmentMetadata>): void {
    const seg = this.#inspectEditor.getSelectedSegment();
    if (!seg) return;
    applyMetadataToSegment(seg, meta);
  }

  /* Disables all editor tools (a no-op before the first world is set up). */
  disableEditors(): void {
    for (const editor of Object.values(this.#editors ?? {})) {
      editor.disable();
    }
  }

  /* Sets the viewport wheel-input mode (mouse vs. touchpad) on the main viewport. */
  setViewportMode(mode: 'mouse' | 'touchpad'): void {
    this.#viewportMode = mode;
    this.#viewport?.setMode(mode);
  }

  save(): void {
    // Update world state with current viewport settings
    this.#world.zoom = this.#viewport.zoom;
    this.#world.offset = this.#viewport.offset;

    const worldString = JSON.stringify(this.#world);

    // Save through the storage port (the store updates its in-memory editor
    // world so it appears in the selector list, with size-limit handling).
    const saved = this.#persistence.setEditorWorld(this.#world);
    if (!saved) {
      alert(
        'Warning: World could not be saved to local storage (too large). Saving to file only.',
      );
    }
    this.#worldToolbar.refreshWorldList();

    // Trigger file download
    const element = document.createElement('a');
    // Save as pure JSON (no wrapper)
    element.setAttribute(
      'href',
      `data:application/json;charset=utf-8,${encodeURIComponent(worldString)}`,
    );

    // Suggest a filename
    const fileName = `world_${new Date().toISOString().slice(0, 10)}.world`;
    element.setAttribute('download', fileName);

    // Simulate click to download
    document.body.appendChild(element); // Required for Firefox
    element.click();
    document.body.removeChild(element); // Clean up
  }

  /* Disposes the graph editor and clears world markings. */
  dispose(): void {
    // this.#editors.graph.editor.dispose?.();
    // this.#world.markings.length = 0;
    this.#initializeWorldEditor(null);
  }

  /* Displays the OSM data input panel. */
  openOsmPanel(): void {
    this.#osmImporter.openPanel();
  }

  /* Hides the OSM data input panel. */
  closeOsmPanel(): void {
    this.#osmImporter.closePanel();
  }

  /* Parses OSM data from the text area and updates the world graph. */
  parseOsmData(): Promise<void> {
    return this.#osmImporter.parse();
  }

  /* Opens Overpass Turbo in a new tab. */
  openOverpassTurbo(): void {
    this.#osmImporter.openOverpassTurbo();
  }

  /* Copies the Overpass QL filter query to the clipboard. */
  copyOsmFilter(): void {
    this.#osmImporter.copyFilter();
  }

  /* Rebuilds the expensive item placement on demand. For OSM-imported worlds
   * this regenerates only trees — the real building footprints are preserved
   * (building generation is skipped for the `'osm'` source). */
  regenerateItems(): void {
    void this.#runGeneration({ roads: false, buildings: true, trees: true });
  }

  /* Whether generated items are now out of date with the roads (drives the
   * "regenerate" pulse). OSM footprints are real and road-independent, so they
   * never count — only generated trees can go stale for an OSM world. */
  #itemsBecameStale(): boolean {
    if (this.#world.buildingSource === 'osm') {
      return this.#world.trees.length > 0;
    }
    return this.#world.buildings.length > 0 || this.#world.trees.length > 0;
  }

  /**
   * Runs a time-sliced world generation with a progress overlay, keeping the
   * UI responsive so large OSM imports never freeze the tab. Re-entrant calls
   * while a generation is in flight are ignored.
   */
  async #runGeneration(opts: {
    roads?: boolean;
    buildings?: boolean;
    trees?: boolean;
  }): Promise<void> {
    if (this.#generating) return;
    this.#generating = true;
    this.#worldLayersToolbar?.setBusy(true);
    const overlay = this.#generationProgress;
    overlay?.start('Generating world…');
    try {
      await this.#world.generateAsync({
        ...opts,
        onProgress: (p) => overlay?.update(p),
      });
      this.#oldGraphHash = this.#world.graph.hash();
      // Items were (re)built unless both were skipped; clear the stale flag if
      // items now exist, otherwise mark stale so the user knows to regenerate.
      const builtItems = opts.buildings || opts.trees;
      if (
        !builtItems &&
        (this.#world.buildings.length || this.#world.trees.length)
      ) {
        this.#worldLayersToolbar?.setStale(true);
      } else {
        this.#worldLayersToolbar?.setStale(false);
      }
    } catch (err) {
      console.error('World generation failed:', err);
      alert(`World generation failed: ${err}`);
    } finally {
      overlay?.finish();
      this.#worldLayersToolbar?.setBusy(false);
      this.#generating = false;
    }
  }

  /* Main draw loop called by animate. */
  draw(): void {
    // Reset viewport transforms
    this.#viewport.reset();

    // On graph change, refresh cheap road geometry + marking anchors,
    // and optionally the expensive building/tree placement (auto-regen).
    // `syncGraphRevision()` is the one per-frame graph hash in the app: it
    // also bumps the world's revision, which invalidates every graph-derived
    // draw cache, so the editor tools may edit the graph freely.
    const currentGraphHash = this.#world.syncGraphRevision();
    if (currentGraphHash !== this.#oldGraphHash) {
      WorldGenerator.generateRoads(this.#world);
      WorldGenerator.reanchorMarkings(this.#world);
      this.#oldGraphHash = currentGraphHash;
      if (this.#autoRegen) {
        this.#world.generate({ roads: false, buildings: true, trees: true });
      } else if (this.#itemsBecameStale()) {
        this.#worldLayersToolbar?.setStale(true);
      }
    }

    // Sync viewport zoom so world.draw can use it for road name visibility.
    this.#world.zoom = this.#viewport.zoom;

    // Get the current viewpoint based on viewport offset
    const viewPoint = scale(this.#viewport.getOffset(), -1);

    // The one visible rectangle of this frame: the world and the editor
    // overlays are culled by it.
    const visible = this.#viewport.getVisibleBounds();

    // Draw the world with the current per-layer visibility mask.
    this.#world.draw(this.#ctx, {
      viewPoint,
      layers: this.#layerVisibility,
      screenBounds: visible,
      renderRadius: this.#viewport.getRenderRadius(),
    });

    // Draw editor previews (e.g., marking intent) with transparency. In inspect
    // mode fade the graph (points + segments) to almost invisible so the
    // selected/hovered segment reads clearly; the inspect tool forces full
    // opacity for its own highlight internally.
    this.#ctx.globalAlpha =
      this.#mode === 'graph' ? 0.5 : this.#mode === 'inspect' ? 0.06 : 0.2;
    for (const editor of Object.values(this.#editors ?? {})) {
      editor.display(visible);
    }
    this.#ctx.globalAlpha = 1.0; // Reset alpha

    // Above the mini-map, which covers the corner.
    this.#viewport.drawScaleIndicator(
      this.#ctx,
      this.#canvas.width,
      // Above the mini-map, which a phone does not show.
      this.#canvas.height -
        (isPhoneLayout() ? 0 : EDITOR_MINI_MAP_SIZE + EDGE_GAP),
      EDGE_GAP,
    );

    // Draw the MiniMap, synced one-way to the main viewport's zoom.
    this.#miniMap.draw({
      viewPoint,
      cars: [],
      roadColor: '#BBB',
      carColor: 'red',
      mainViewportZoom: this.#viewport.zoom,
      compactScaleIndicator: true,
    });
  }

  /**
   * Start the animation loop, running the first frame (one world step + one
   * draw) right away. Idempotent: calling it while the loop is running does
   * nothing, so there is never more than one loop.
   */
  animate(): void {
    this.#loop.startNow();
  }

  /** Stop the animation loop and repaint once (the `?paused=1` hook). */
  pause(): void {
    this.#loop.stop();
    this.draw();
  }
}
