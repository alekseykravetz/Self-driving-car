import type { Graph } from '../math/graph/graph.js';
import { Point } from '../math/primitives/point.js';
import type { VisibleWorldRect } from '../math/primitives/rect.js';
import { ScaleIndicator } from '../viewport/scaleIndicator.js';
import { scale } from '../math/utils.js';
import { drawSegment } from '../rendering/segmentRenderer.js';
import { drawPoint } from '../rendering/pointRenderer.js';
import { WORLD_PIXELS_PER_METER } from '../math/worldUnits.js';
import { PointerGestures } from '../input/pointerGestures.js';

export interface IMiniMapCar {
  x: number;
  y: number;
  damaged: boolean;
  color: string;
}

export interface MiniMapDrawOptions {
  viewPoint: Point;
  cars: IMiniMapCar[];
  roadColor?: string;
  carColor?: string;
  backgroundColor?: string;
  /**
   * Current zoom of the main top-down viewport. When provided, the mini-map
   * follows the main viewport's zoom changes proportionally — a one-way sync:
   * zooming the mini-map itself (via {@link MiniMap#zoomIn} /
   * {@link MiniMap#zoomOut}) never affects the main viewport.
   */
  mainViewportZoom?: number;
  compactScaleIndicator?: boolean;
  /** Whether to draw the scale-indicator overlay. Defaults to true. */
  showScaleIndicator?: boolean;
  /**
   * Draws the roads instead of the mini-map, on a context in world
   * coordinates. For a page with a city so large that stroking its roads in
   * every frame is too slow.
   * @param zoom - World px per mini-map px.
   */
  drawRoads?: (
    ctx: CanvasRenderingContext2D,
    visible: VisibleWorldRect,
    zoom: number,
  ) => void;
}

/** Smallest world-to-minimap scale (most zoomed out). */
const MIN_SCALER = 0.005;
/** Largest world-to-minimap scale (most zoomed in). */
const MAX_SCALER = 0.3;
/** Multiplicative step applied per zoom-in/out button click. */
const SCALER_ZOOM_FACTOR = 1.25;

export class MiniMap {
  #canvas: HTMLCanvasElement;
  #graph: Graph;
  #size: number;
  #scaler: number;
  #ctx: CanvasRenderingContext2D;
  #scaleIndicator: ScaleIndicator | null = null;
  // Last main-viewport zoom seen by #syncToMainZoom, used to compute the
  // proportional scaler change on the next call (one-way sync).
  #lastMainZoom: number | null = null;
  // Last drawn view point (main-viewport center), needed to invert a tapped
  // mini-map pixel back to a world coordinate.
  #lastViewPoint: Point = new Point(0, 0);
  #gestures: PointerGestures | null = null;
  #onRecenter: ((worldPoint: Point) => void) | null = null;
  // Desktop mouse recenter (PointerGestures ignores mouse pointers).
  #mouseDragging = false;
  #boundMouseDown: ((e: MouseEvent) => void) | null = null;
  #boundMouseMove: ((e: MouseEvent) => void) | null = null;
  #boundMouseUp: (() => void) | null = null;

  constructor(
    canvas: HTMLCanvasElement,
    graph: Graph,
    size: number,
    scaler: number = 0.05,
  ) {
    this.#canvas = canvas;
    this.#graph = graph;
    this.#size = size;
    this.#scaler = scaler;

    this.#canvas.width = size;
    this.#canvas.height = size;

    this.#ctx = canvas.getContext('2d')!;
  }

  /** Current world-to-minimap scale. */
  getScaler(): number {
    return this.#scaler;
  }

  #setScaler(scaler: number): void {
    this.#scaler = Math.max(MIN_SCALER, Math.min(MAX_SCALER, scaler));
  }

  /** Zooms the minimap in one step (clamped). */
  zoomIn(): void {
    this.#setScaler(this.#scaler * SCALER_ZOOM_FACTOR);
  }

  /** Zooms the minimap out one step (clamped). */
  zoomOut(): void {
    this.#setScaler(this.#scaler / SCALER_ZOOM_FACTOR);
  }

  /**
   * Registers a callback invoked when the user taps or drags the mini-map, so
   * the host can recenter the main viewport on the chosen world location.
   */
  setOnRecenter(cb: (worldPoint: Point) => void): void {
    this.#onRecenter = cb;
  }

  /** Converts a mini-map canvas pixel to a world coordinate (inverse of draw). */
  #canvasToWorld(cx: number, cy: number): Point {
    return new Point(
      (cx - this.#size / 2) / this.#scaler + this.#lastViewPoint.x,
      (cy - this.#size / 2) / this.#scaler + this.#lastViewPoint.y,
    );
  }

  /**
   * Enables input: one-finger tap/drag (touch) or click/drag (mouse) recenters
   * the main viewport on the chosen location; pinch zooms the mini-map's own
   * scale.
   */
  enableInput(): void {
    if (this.#gestures) return;
    const recenter = (p: { x: number; y: number }) => {
      this.#onRecenter?.(this.#canvasToWorld(p.x, p.y));
    };
    this.#gestures = new PointerGestures(this.#canvas, {
      onTap: recenter,
      onDragStart: recenter,
      onDragMove: recenter,
      onPinch: (s) => this.#setScaler(this.#scaler * s),
    });
    this.#gestures.enable();

    // Desktop mouse: click or click-drag recenters (PointerGestures ignores
    // mouse pointers, so wire it here directly).
    this.#boundMouseDown = (e: MouseEvent) => {
      this.#mouseDragging = true;
      recenter({ x: e.offsetX, y: e.offsetY });
    };
    this.#boundMouseMove = (e: MouseEvent) => {
      if (this.#mouseDragging) recenter({ x: e.offsetX, y: e.offsetY });
    };
    this.#boundMouseUp = () => {
      this.#mouseDragging = false;
    };
    this.#canvas.addEventListener('mousedown', this.#boundMouseDown);
    this.#canvas.addEventListener('mousemove', this.#boundMouseMove);
    window.addEventListener('mouseup', this.#boundMouseUp);
    this.#canvas.style.cursor = 'pointer';
  }

  /**
   * Release everything this mini-map holds on the page (its input listeners).
   * A host calls it before building the next mini-map on the same canvas.
   * Idempotent.
   */
  dispose(): void {
    this.disableInput();
    this.#onRecenter = null;
  }

  /** Disables input. */
  disableInput(): void {
    this.#gestures?.disable();
    this.#gestures = null;
    if (this.#boundMouseDown) {
      this.#canvas.removeEventListener('mousedown', this.#boundMouseDown);
      this.#boundMouseDown = null;
    }
    if (this.#boundMouseMove) {
      this.#canvas.removeEventListener('mousemove', this.#boundMouseMove);
      this.#boundMouseMove = null;
    }
    if (this.#boundMouseUp) {
      window.removeEventListener('mouseup', this.#boundMouseUp);
      this.#boundMouseUp = null;
    }
    this.#mouseDragging = false;
    this.#canvas.style.cursor = '';
  }

  /**
   * Follows the main viewport's zoom proportionally (one-way sync — never
   * writes back to the main viewport). Call every frame with the main
   * viewport's current `zoom`; the first call just records the baseline.
   */
  #syncToMainZoom(mainZoom: number): void {
    if (this.#lastMainZoom !== null && mainZoom !== this.#lastMainZoom) {
      this.#setScaler(this.#scaler * (this.#lastMainZoom / mainZoom));
    }
    this.#lastMainZoom = mainZoom;
  }

  draw(options: MiniMapDrawOptions): void {
    const {
      viewPoint,
      cars,
      roadColor = 'white',
      carColor = 'blue',
      backgroundColor,
      mainViewportZoom,
      compactScaleIndicator = true,
      showScaleIndicator = true,
      drawRoads,
    } = options;

    if (mainViewportZoom !== undefined) {
      this.#syncToMainZoom(mainViewportZoom);
    }

    this.#lastViewPoint = viewPoint;

    // When a backgroundColor is given, paint it onto the canvas itself rather
    // than leaving the pixels transparent and relying on the CSS background.
    // The floating mini-map is a `position: fixed` canvas, and Chrome keeps a
    // stale (black) CSS background painted on its compositing layer after the
    // class toggles. Filling the bitmap (which repaints every frame) sidesteps
    // that bug entirely.
    if (backgroundColor) {
      this.#ctx.fillStyle = backgroundColor;
      this.#ctx.fillRect(0, 0, this.#size, this.#size);
    } else {
      this.#ctx.clearRect(0, 0, this.#size, this.#size);
    }

    const scaledViewPoint: Point = scale(viewPoint, -this.#scaler);

    this.#ctx.save();
    this.#ctx.translate(
      scaledViewPoint.x + this.#size / 2,
      scaledViewPoint.y + this.#size / 2,
    );
    this.#ctx.scale(this.#scaler, this.#scaler);

    // The mini-map shows a small window of the world: skip the segments that
    // lie outside it instead of stroking every road of a city each frame.
    const reach = this.#size / 2 / this.#scaler + 3 / this.#scaler;
    const minX = viewPoint.x - reach;
    const maxX = viewPoint.x + reach;
    const minY = viewPoint.y - reach;
    const maxY = viewPoint.y + reach;
    drawRoads?.(this.#ctx, { minX, minY, maxX, maxY }, 1 / this.#scaler);
    for (const segment of drawRoads ? [] : this.#graph.segments) {
      const { p1, p2 } = segment;
      if (
        (p1.x < minX && p2.x < minX) ||
        (p1.x > maxX && p2.x > maxX) ||
        (p1.y < minY && p2.y < minY) ||
        (p1.y > maxY && p2.y > maxY)
      ) {
        continue;
      }
      drawSegment(this.#ctx, segment, {
        width: 3 / this.#scaler,
        color: roadColor,
        cap: 'round',
      });
    }

    for (const car of cars) {
      this.#ctx.beginPath();
      this.#ctx.fillStyle = car.damaged ? 'gray' : car.color || 'red';
      this.#ctx.strokeStyle = 'white';
      this.#ctx.lineWidth = (car.damaged ? 1 : 2) / this.#scaler;
      this.#ctx.arc(
        car.x,
        car.y,
        (car.damaged ? 2 : 3) / this.#scaler,
        0,
        Math.PI * 2,
      );
      this.#ctx.fill();
      this.#ctx.stroke();

      // new Point(car.x, car.y).draw(this.#ctx, {
      //   color: car.damaged ? 'gray' : 'red',
      //   size: 5 / this.#scaler,
      // });
    }

    this.#ctx.restore();

    drawPoint(this.#ctx, new Point(this.#size / 2, this.#size / 2), {
      size: 12,
      color: carColor,
      outline: true,
    });

    if (showScaleIndicator) {
      if (!this.#scaleIndicator) {
        // Adapter over the mini-map's own scaler — always live, so it needs
        // no external Viewport instance and no stale multiplier options.
        this.#scaleIndicator = new ScaleIndicator(
          this.#size,
          this.#size,
          {
            getZoom: () => this.#scaler,
            getPixelsPerMeter: () => WORLD_PIXELS_PER_METER * this.#scaler,
          },
          {
            paddingX: compactScaleIndicator ? 6 : 20,
            paddingY: compactScaleIndicator ? 6 : 20,
            fontSize: compactScaleIndicator ? 9 : 12,
            lineWidth: compactScaleIndicator ? 1 : 2,
            scaleInMeters: 100,
            inlineStats: compactScaleIndicator,
            statSeparator: ' • ',
          },
        );
      }
      this.#scaleIndicator.draw(
        this.#ctx,
        this.#canvas.width,
        this.#canvas.height,
      );
    }
  }
}

/**
 * Wires scroll-wheel zoom on a mini-map canvas. Only ever changes the
 * mini-map's own scale — the main viewport is synced the other way, via
 * {@link MiniMap#draw}'s `mainViewportZoom` option, never from the mini-map.
 * `getMiniMap` is called lazily so this keeps working across mini-map
 * instances recreated on world/mode reload.
 */
export function wireMiniMapWheelZoom(
  canvas: HTMLCanvasElement,
  getMiniMap: () => MiniMap | null,
): void {
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      if (e.deltaY < 0) getMiniMap()?.zoomIn();
      else if (e.deltaY > 0) getMiniMap()?.zoomOut();
    },
    { passive: false },
  );
}
