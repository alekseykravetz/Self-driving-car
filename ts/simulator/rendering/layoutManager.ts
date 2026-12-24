import type { LayoutMode } from '../../simulation/types.js';
import type { Viewport } from '../../viewport/viewport.js';
import { Point } from '../../math/primitives/point.js';
import { PHONE_MAX_WIDTH } from '../../ui/atoms/breakpoint.js';

/**
 * Where the canvases of a simulator page go: `computeSimulatorLayout` is the
 * arithmetic (numbers in, rectangles out), `resizeSimulatorLayout` reads the
 * window, applies the result to the page and skips a frame that changes
 * nothing (setting `canvas.width` clears the canvas).
 */

export const LAYOUT_CONTROL_PANEL_WIDTH = 200;
export const LAYOUT_NETWORK_PANEL_WIDTH = 300;
export const LAYOUT_SMALL_VIEW_WIDTH = 300;

// `columns` in a window as narrow as a phone: the side panel and the small view
// shrink. The app pages have <phone-nav> and get `computePhone` instead.
const LAYOUT_MOBILE_CONTROL_PANEL_WIDTH = 140;
const LAYOUT_MOBILE_MIN_SMALL_VIEW_WIDTH = 90;

// The docked arrangement. `--size-side-panel` and `--size-panel-view` in
// styles/tokens.css are the same numbers.
export const DOCKED_PANEL_WIDTH = 320;
export const DOCKED_SMALL_VIEW_HEIGHT = 180;
export const DOCKED_MINI_MAP_SIZE = 180;
const DOCKED_GAP = 16;
const DOCKED_STRIP_WIDTH = 200;
/** Where the scale label starts when the mini-map sits in its corner. */
const DOCKED_SCALE_LEFT = DOCKED_GAP + DOCKED_MINI_MAP_SIZE + DOCKED_GAP;
/** The same in a view that is barely wider than the label. */
const DOCKED_STRIP_SCALE_LEFT = 8;

// The race page: no side panel, and the small view and the round mini-map in
// the corners of the large view (`styles/templates/_race-layout.css`).
const RACE_INSET_WIDTH = 320;
const RACE_INSET_HEIGHT = 200;
export const RACE_MINI_MAP_SIZE = 250;
const RACE_MINI_MAP_GAP = 20;

// The phone: one large view over the bottom block, the small one under the row
// of the world and car buttons (`styles/pages/_mobile.css`).
const PHONE_GAP = 10;
const PHONE_SMALL_TOP = 62;
const PHONE_SMALL_VIEW: Size = { width: 140, height: 88 };
const PHONE_STRIP: Size = { width: 92, height: 210 };

export interface LayoutCanvases {
  gameCanvas: HTMLCanvasElement;
  networkCanvas: HTMLCanvasElement;
  miniMapCanvas: HTMLCanvasElement;
  cameraCanvas: HTMLCanvasElement;
}

/**
 * `columns`: map, 3D view, network and panel side by side. `docked`: one large
 * view with the side panel beside it, the other view on top of the panel and
 * the mini-map floating over the large view. `race`: one view fills the
 * window and the other is an inset in its corner.
 */
export type LayoutArrangement = 'columns' | 'docked' | 'race';

export interface LayoutPanelState {
  arrangement: LayoutArrangement;
  showCamera: boolean;
  showNetwork: boolean;
  showMiniMap: boolean;
  /** Docked only: the side panel is shown. */
  showSidePanel: boolean;
  /**
   * Docked only: the page shows only its playback bar, so the panel has no
   * width and a phone gets the one large view too.
   */
  controlsHidden?: boolean;
  /**
   * Docked only: with 3D large, the map is a tall strip over the 3D view (the
   * simple road) and not a small view on the panel.
   */
  mapStrip: boolean;
  layoutMode: LayoutMode;
}

export interface LayoutInput extends LayoutPanelState {
  viewportWidth: number;
  viewportHeight: number;
  /** Columns only: the measured side-panel width; 0 = not measurable. */
  controlPanelWidth: number;
  /**
   * The height of what a phone has at the bottom of the page (<phone-nav>);
   * absent on a page without it. Only a window as narrow as a phone uses it.
   */
  phoneBottom?: number;
  /** Docked only: the room the panel's Brain tab has for the network. */
  networkSlot: Size | null;
}

export interface Size {
  width: number;
  height: number;
}

export interface Rect extends Size {
  x: number;
  y: number;
}

/** One rectangle per canvas; `null` = not shown. */
export interface SimulatorLayout {
  /** The arrangement in effect. */
  arrangement: LayoutArrangement | 'phone';
  map: Rect | null;
  camera: Rect | null;
  /** Docked: at 0,0 of its tab, not of the page. */
  network: Rect | null;
  miniMap: Rect | null;
  /** Where the second view sits: on the panel, as a strip or inset, or nowhere. */
  smallView: 'panel' | 'strip' | 'inset' | 'none';
  /** Left edge of the map's scale label; `undefined` = its own default. */
  scaleLeft: number | undefined;
}

function rect(x: number, y: number, width: number, height: number): Rect {
  return { x, y, width, height };
}

export function computeSimulatorLayout(input: LayoutInput): SimulatorLayout {
  if (input.arrangement === 'columns') return computeColumns(input);
  if (isPhoneWidth(input) && input.phoneBottom !== undefined) {
    return computePhone(input, input.phoneBottom);
  }
  if (input.arrangement === 'race') return computeRace(input);
  // Without <phone-nav> a narrow page falls back to columns; the network and
  // the mini-map have no room there.
  if (isPhoneWidth(input) && !input.controlsHidden) {
    return computeColumns({ ...input, showNetwork: false, showMiniMap: false });
  }
  return computeDocked(input);
}

const isPhoneWidth = (input: LayoutInput): boolean =>
  input.viewportWidth <= PHONE_MAX_WIDTH;

function computePhone(input: LayoutInput, bottom: number): SimulatorLayout {
  const { viewportWidth: width, networkSlot, layoutMode } = input;
  // Never 0: a `Viewport` cannot compute with an empty canvas.
  const height = Math.max(1, Math.floor(input.viewportHeight - bottom));
  const large = rect(0, 0, width, height);
  const isRace = input.arrangement === 'race';
  const isStrip = input.mapStrip && layoutMode === 'camera-big';
  const size = isStrip ? PHONE_STRIP : PHONE_SMALL_VIEW;
  // Hidden controls leave one view, as on a computer.
  const small =
    input.controlsHidden && !isStrip
      ? null
      : rect(
          width - PHONE_GAP - size.width,
          PHONE_SMALL_TOP,
          size.width,
          // A phone on its side is lower than the strip.
          Math.max(1, Math.min(size.height, height - PHONE_SMALL_TOP)),
        );

  let map: Rect | null = large;
  let camera: Rect | null = null;
  let smallView: SimulatorLayout['smallView'] = 'none';
  if (input.showCamera) {
    const mapIsLarge = layoutMode === 'topview-big';
    map = mapIsLarge ? large : small;
    camera = mapIsLarge ? small : large;
    if (small) smallView = isStrip ? 'strip' : 'inset';
  }

  const miniMapSize = isRace ? RACE_MINI_MAP_SIZE : DOCKED_MINI_MAP_SIZE;
  return {
    arrangement: 'phone',
    map,
    camera,
    network:
      input.showNetwork && networkSlot
        ? rect(0, 0, networkSlot.width, networkSlot.height)
        : null,
    miniMap: input.showMiniMap
      ? rect(
          isRace ? width - PHONE_GAP - miniMapSize : PHONE_GAP,
          height - PHONE_GAP - miniMapSize,
          miniMapSize,
          miniMapSize,
        )
      : null,
    smallView,
    scaleLeft:
      map !== large
        ? DOCKED_STRIP_SCALE_LEFT
        : input.showMiniMap && !isRace && map === large
          ? 2 * PHONE_GAP + DOCKED_MINI_MAP_SIZE
          : undefined,
  };
}

const panelIsShown = (state: LayoutPanelState): boolean =>
  state.showSidePanel && !state.controlsHidden;

function computeDocked(input: LayoutInput): SimulatorLayout {
  const { viewportWidth, viewportHeight: height, networkSlot } = input;
  const panelWidth = panelIsShown(input) ? DOCKED_PANEL_WIDTH : 0;
  const mainWidth = Math.max(0, viewportWidth - panelWidth);

  const large = rect(0, 0, mainWidth, height);
  const onPanel =
    panelWidth > 0
      ? rect(mainWidth, 0, panelWidth, DOCKED_SMALL_VIEW_HEIGHT)
      : null;

  let map: Rect | null = large;
  let camera: Rect | null = null;
  let smallView: SimulatorLayout['smallView'] = 'none';
  if (input.showCamera && input.layoutMode === 'topview-big') {
    camera = onPanel;
    if (onPanel) smallView = 'panel';
  } else if (input.showCamera) {
    camera = large;
    map = input.mapStrip
      ? rect(
          mainWidth - DOCKED_STRIP_WIDTH - DOCKED_GAP,
          DOCKED_GAP,
          DOCKED_STRIP_WIDTH,
          height - 2 * DOCKED_GAP,
        )
      : onPanel;
    if (map) smallView = input.mapStrip ? 'strip' : 'panel';
  }

  let scaleLeft: number | undefined;
  if (smallView === 'strip') scaleLeft = DOCKED_STRIP_SCALE_LEFT;
  else if (input.showMiniMap && map === large) scaleLeft = DOCKED_SCALE_LEFT;

  return {
    arrangement: 'docked',
    map,
    camera,
    network:
      input.showNetwork && panelWidth > 0 && networkSlot
        ? rect(0, 0, networkSlot.width, networkSlot.height)
        : null,
    miniMap: input.showMiniMap
      ? rect(
          DOCKED_GAP,
          height - DOCKED_GAP - DOCKED_MINI_MAP_SIZE,
          DOCKED_MINI_MAP_SIZE,
          DOCKED_MINI_MAP_SIZE,
        )
      : null,
    smallView,
    scaleLeft,
  };
}

function computeRace(input: LayoutInput): SimulatorLayout {
  const { viewportWidth: width, viewportHeight: height } = input;
  // Without <phone-nav> a narrow page shows two halves. It has no View menu
  // there, so what the menu would switch off is shown.
  const isPhone = isPhoneWidth(input);
  const large = rect(0, 0, width, height);
  const inset = rect(
    width - DOCKED_GAP - RACE_INSET_WIDTH,
    DOCKED_GAP,
    RACE_INSET_WIDTH,
    RACE_INSET_HEIGHT,
  );

  let map = large;
  let camera: Rect | null = null;
  if (isPhone) {
    const half = Math.floor(height / 2);
    map = rect(0, 0, width, half);
    camera = rect(0, half, width, half);
  } else if (input.showCamera) {
    const mapIsLarge = input.layoutMode === 'topview-big';
    map = mapIsLarge ? large : inset;
    camera = mapIsLarge ? inset : large;
  }

  const size = RACE_MINI_MAP_SIZE;
  return {
    arrangement: 'race',
    map,
    camera,
    network: null,
    miniMap:
      input.showMiniMap || isPhone
        ? rect(
            width - RACE_MINI_MAP_GAP - size,
            height - RACE_MINI_MAP_GAP - size,
            size,
            size,
          )
        : null,
    smallView: camera && !isPhone ? 'inset' : 'none',
    scaleLeft: undefined,
  };
}

function computeColumns(input: LayoutInput): SimulatorLayout {
  const { viewportWidth, viewportHeight: height } = input;
  const { showCamera, showNetwork, showMiniMap } = input;
  const isMobile = isPhoneWidth(input);

  let usedWidth =
    input.controlPanelWidth > 0
      ? Math.ceil(input.controlPanelWidth)
      : isMobile
        ? LAYOUT_MOBILE_CONTROL_PANEL_WIDTH
        : LAYOUT_CONTROL_PANEL_WIDTH;
  if (showNetwork) usedWidth += LAYOUT_NETWORK_PANEL_WIDTH;
  const availableWidth = Math.max(0, Math.floor(viewportWidth - usedWidth));

  let map = rect(0, 0, availableWidth, height);
  let camera: Rect | null = null;
  if (showCamera) {
    const smallWidth = isMobile
      ? Math.max(
          LAYOUT_MOBILE_MIN_SMALL_VIEW_WIDTH,
          Math.round(availableWidth * 0.4),
        )
      : LAYOUT_SMALL_VIEW_WIDTH;
    const mainWidth = availableWidth - smallWidth;
    const large = rect(0, 0, mainWidth, height);
    const small = rect(mainWidth, 0, smallWidth, height);
    const mapIsLarge = input.layoutMode === 'topview-big';
    map = mapIsLarge ? large : small;
    camera = mapIsLarge ? small : large;
  }

  const size = LAYOUT_NETWORK_PANEL_WIDTH;
  return {
    arrangement: 'columns',
    map,
    camera,
    network: showNetwork
      ? rect(availableWidth, 0, size, showMiniMap ? height - size : height)
      : null,
    // Under the network, or (CSS `.floating`) over the map's corner.
    miniMap: showMiniMap
      ? rect(showNetwork ? availableWidth : 0, height - size, size, size)
      : null,
    smallView: 'none',
    scaleLeft: undefined,
  };
}

let _cachedKey = '';
let _cachedLayout: SimulatorLayout | null = null;

/**
 * Size and place the canvases for the current window and panel state, and
 * return what is where. A call that changes nothing writes nothing.
 */
export function resizeSimulatorLayout(
  canvases: LayoutCanvases,
  panelState: LayoutPanelState,
  viewport: Viewport | null,
): SimulatorLayout {
  // ── Batch all layout reads first ──
  // Use documentElement.clientWidth as the source of truth: it reports the real
  // *visible* layout width (scrollbar excluded) consistently across iOS and
  // Android. `#simulatorLayout` is sized with `width: 100%` (not `100vw`) so its
  // clientWidth matches — but on Android `100vw`/`innerWidth` can round a few px
  // wider than the visible area, which previously overflowed the rightmost
  // training panel off-screen (clipped by `overflow: hidden`). Floor to stay
  // conservative and never over-allocate canvas width.
  const layoutEl = document.getElementById('simulatorLayout');
  const viewportWidth = Math.floor(
    document.documentElement.clientWidth ||
      layoutEl?.clientWidth ||
      window.innerWidth,
  );
  const controlPanelEl =
    document.getElementById('trainingManagerPanel') ??
    document.getElementById('trafficStatsPanel');
  const phoneNav = document.querySelector('phone-nav');
  const input: LayoutInput = {
    ...panelState,
    viewportWidth,
    viewportHeight: window.innerHeight,
    // With the controls hidden the panel is a card that takes no room.
    controlPanelWidth: panelState.controlsHidden
      ? 0
      : (controlPanelEl?.getBoundingClientRect().width ?? 0),
    phoneBottom:
      phoneNav && viewportWidth <= PHONE_MAX_WIDTH
        ? phoneNav.getBoundingClientRect().height
        : undefined,
    networkSlot:
      panelState.arrangement === 'docked' && panelState.showNetwork
        ? contentSize(canvases.networkCanvas.parentElement)
        : null,
  };

  // ── Skip if nothing changed ──
  const key = JSON.stringify(input);
  if (_cachedLayout && key === _cachedKey) return _cachedLayout;
  _cachedKey = key;

  const layout = computeSimulatorLayout(input);
  _cachedLayout = layout;

  // ── Batch all DOM writes ──
  if (layout.arrangement === 'columns')
    applyColumns(canvases, layout, input.layoutMode);
  else applyPlaced(canvases, layout);

  // The race page has no element around its canvases but the body.
  const pageEl =
    layoutEl ?? (input.arrangement === 'race' ? document.body : null);
  if (pageEl) {
    // What the stylesheet needs to know of the result.
    const docked = layout.arrangement === 'docked';
    pageEl.classList.toggle('docked', docked);
    pageEl.classList.toggle('panel-hidden', docked && !panelIsShown(input));
    pageEl.classList.toggle('has-mini-map', docked && !!layout.miniMap);
    pageEl.dataset.smallView = layout.smallView;
    pageEl.dataset.large =
      layout.camera && input.layoutMode === 'camera-big' ? 'camera' : 'map';
  }

  if (viewport) {
    const { gameCanvas } = canvases;
    viewport.center = new Point(gameCanvas.width / 2, gameCanvas.height / 2);
  }
  return layout;
}

/** The inside of an element, or `null` while it is not displayed. */
function contentSize(el: HTMLElement | null): Size | null {
  if (!el || !el.clientWidth || !el.clientHeight) return null;
  return { width: el.clientWidth, height: el.clientHeight };
}

/**
 * Show the canvas at the size of `rect`. A hidden canvas keeps its last size:
 * the map is hidden while a `Viewport` still computes with it, and at size 0
 * that breaks.
 */
function applySize(canvas: HTMLCanvasElement, size: Size | null): void {
  canvas.style.display = size ? 'block' : 'none';
  if (!size) return;
  canvas.width = size.width;
  canvas.height = size.height;
}

function applyPlaced(
  canvases: LayoutCanvases,
  { map, camera, network, miniMap }: SimulatorLayout,
): void {
  const placed: [HTMLCanvasElement, Rect | null][] = [
    [canvases.gameCanvas, map],
    [canvases.cameraCanvas, camera],
    [canvases.networkCanvas, network],
    [canvases.miniMapCanvas, miniMap],
  ];
  for (const [canvas, area] of placed) {
    applySize(canvas, area);
    if (!area) continue;
    canvas.style.position = 'absolute';
    canvas.style.left = `${area.x}px`;
    canvas.style.top = `${area.y}px`;
  }
  canvases.miniMapCanvas.classList.remove('floating');
}

function applyColumns(
  canvases: LayoutCanvases,
  { map, camera, network, miniMap }: SimulatorLayout,
  layoutMode: LayoutMode,
): void {
  const { gameCanvas, networkCanvas, miniMapCanvas, cameraCanvas } = canvases;
  // Back in the flow, after a docked page became as narrow as a phone.
  for (const canvas of [
    gameCanvas,
    networkCanvas,
    miniMapCanvas,
    cameraCanvas,
  ]) {
    canvas.style.position = '';
    canvas.style.left = '';
    canvas.style.top = '';
  }

  const rightPanel = document.getElementById('rightPanel');
  if (rightPanel)
    rightPanel.style.display = network || miniMap ? 'flex' : 'none';

  applySize(gameCanvas, map);
  applySize(cameraCanvas, camera);
  applySize(networkCanvas, network);
  applySize(miniMapCanvas, miniMap);
  miniMapCanvas.classList.toggle('floating', !!miniMap && !network);

  const mapFirst = !camera || layoutMode === 'topview-big';
  gameCanvas.style.order = mapFirst ? '0' : '1';
  if (camera) cameraCanvas.style.order = mapFirst ? '1' : '0';
}
