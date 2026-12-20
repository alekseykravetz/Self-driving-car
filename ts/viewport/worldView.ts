import type { Graph } from '../math/graph/graph.js';
import type { Point } from '../math/primitives/point.js';
import { Camera } from '../camera/camera.js';
import type { ICameraPoint } from '../camera/types.js';
import { MiniMap } from '../mini-map/miniMap.js';
import { Viewport } from './viewport.js';
import type { TouchPanMode, ViewportMode } from './viewport.js';

/**
 * The per-world view objects of a page: the top-down viewport, the mini-map
 * and (on simulator pages) the 3D camera. They are rebuilt for every world a
 * page loads, and the viewport and mini-map register input listeners on
 * canvases that outlive them — so they are created and released together.
 */
export interface WorldView {
  readonly viewport: Viewport;
  readonly miniMap: MiniMap;
  /** `null` on a page without a 3D view (the world editor). */
  readonly camera: Camera | null;
  /**
   * Detach every listener the viewport and the mini-map registered. Call it
   * before creating the next view on the same canvases. Idempotent.
   */
  dispose(): void;
}

export interface WorldViewOptions {
  /** Top-down canvas the viewport pans and zooms. */
  gameCanvas: HTMLCanvasElement;
  /** Mini-map canvas (sized by the caller; drawn square at its width). */
  miniMapCanvas: HTMLCanvasElement;
  /** Roads the mini-map draws. */
  graph: Graph;
  /** Initial viewport zoom (default 1). */
  zoom?: number;
  /** Initial viewport offset (default: world origin at the canvas corner). */
  offset?: Point | null;
  /** Wheel behaviour, usually the toolbar's current choice. */
  viewportMode?: ViewportMode;
  /** How single-finger touch is routed (the editor uses two-finger pan). */
  touchPanMode?: TouchPanMode;
  /** World-to-mini-map scale (default: the mini-map's own). */
  miniMapScaler?: number;
  /**
   * Whether a tap, click or drag on the mini-map recentres the viewport
   * (default true). Off where the viewport follows a car anyway (race).
   */
  miniMapRecenter?: boolean;
  /** Where the 3D camera starts; omit for a page without one. */
  cameraStart?: ICameraPoint | null;
}

/**
 * Build the viewport, mini-map and camera for a freshly loaded world.
 *
 * The caller owns the result and must `dispose()` it before building the
 * next one: a `Viewport` or an input-enabled `MiniMap` that is merely dropped
 * keeps handling wheel, mouse and touch events on the shared canvas.
 */
export function createWorldView(options: WorldViewOptions): WorldView {
  const viewport = new Viewport(
    options.gameCanvas,
    options.zoom ?? 1,
    options.offset ?? null,
  );
  if (options.viewportMode) viewport.setMode(options.viewportMode);
  if (options.touchPanMode) viewport.setTouchPanMode(options.touchPanMode);

  const miniMap = new MiniMap(
    options.miniMapCanvas,
    options.graph,
    options.miniMapCanvas.width,
    options.miniMapScaler,
  );
  if (options.miniMapRecenter ?? true) {
    miniMap.setOnRecenter((p) => viewport.recenterOn(p));
    miniMap.enableInput();
  }

  const camera = options.cameraStart ? new Camera(options.cameraStart) : null;

  return {
    viewport,
    miniMap,
    camera,
    dispose(): void {
      viewport.dispose();
      miniMap.dispose();
    },
  };
}
