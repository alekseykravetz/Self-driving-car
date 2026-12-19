import type { World } from '../world.js';
import type { EditorViewport } from '../types.js';
import { Point } from '../../math/primitives/point.js';
import { Segment } from '../../math/primitives/segment.js';
import { Corridor } from '../corridor.js';
import { getNearestPoint } from '../../math/utils.js';
import { drawPoint } from '../../rendering/pointRenderer.js';
import { drawSegment } from '../../rendering/segmentRenderer.js';
import type {
  KeyboardBindingManager,
  ShortcutBinding,
} from '../../input/types.js';
import type { PointerGestures } from '../../input/pointerGestures.js';
import { createEditorGestures } from './editorPointerInput.js';

/**
 * Authoring tool for {@link Corridor} world objects.
 *
 * Click a first graph point to set the corridor start, then a second point to
 * build a corridor along the shortest path between them and add it to the
 * world. Multiple corridors can be added. Holding/latching 't' (tunnel) builds
 * the next corridor with open ends so corridors can be chained together.
 * Right-click removes the corridor nearest the cursor (or cancels an in-progress
 * pick).
 */
export class CorridorEditor {
  #viewport: EditorViewport;
  #world: World;
  #canvas: HTMLCanvasElement;
  #ctx: CanvasRenderingContext2D;

  #mouse: Point | null = null;
  #hovered: Point | null = null;
  #start: Point | null = null;

  // Tunnel (open-ended) mode mirrors the graph editor's one-way toggle:
  // active while 't' is held OR latched via the shortcuts toolbar.
  #isOpen: boolean = false;
  #onToggleChange: ((key: string, active: boolean) => void) | null = null;
  #keyboardManager: KeyboardBindingManager | null = null;

  #boundMouseDown: (event: MouseEvent) => void;
  #boundMouseMove: (event: MouseEvent) => void;
  #boundContextMenu: (event: MouseEvent) => void;
  #gestures: PointerGestures;

  #bindings: ShortcutBinding[];

  constructor(viewport: EditorViewport, world: World) {
    this.#viewport = viewport;
    this.#world = world;
    this.#canvas = viewport.canvas;
    this.#ctx = this.#canvas.getContext('2d')!;

    this.#boundMouseDown = this.#handleMouseDown.bind(this);
    this.#boundMouseMove = this.#handleMouseMove.bind(this);
    this.#boundContextMenu = (e: MouseEvent) => e.preventDefault();

    this.#gestures = createEditorGestures(this.#canvas, {
      hover: (e) => this.#handleMouseMove(e),
      primary: (e) => this.#handleMouseDown(e),
      secondary: (e) => this.#handleMouseDown(e),
    });

    this.#bindings = this.#buildBindings();
  }

  /**
   * Connect the keyboard manager so the tunnel toggle ('t') is
   * registered while the corridor editor is enabled.
   */
  public bindKeyboard(km: KeyboardBindingManager): void {
    this.#keyboardManager = km;
  }

  setOpen(value: boolean): void {
    this.#isOpen = value;
  }

  setOnToggleChange(cb: (key: string, active: boolean) => void): void {
    this.#onToggleChange = cb;
  }

  public enable(): void {
    this.#canvas.addEventListener('mousedown', this.#boundMouseDown);
    this.#canvas.addEventListener('mousemove', this.#boundMouseMove);
    this.#canvas.addEventListener('contextmenu', this.#boundContextMenu);
    this.#gestures.enable();
    this.#keyboardManager?.pushBindings(this.#bindings);
  }

  public disable(): void {
    this.#canvas.removeEventListener('mousedown', this.#boundMouseDown);
    this.#canvas.removeEventListener('mousemove', this.#boundMouseMove);
    this.#canvas.removeEventListener('contextmenu', this.#boundContextMenu);
    this.#gestures.disable();
    this.#keyboardManager?.popBindings();
    this.#start = null;
    this.#hovered = null;
  }

  #buildBindings(): ShortcutBinding[] {
    return [
      {
        id: 'keyT',
        key: 't',
        label: 'T',
        title:
          'T — Tunnel (open-ended) corridor mode. Hold or click to latch; the next corridor you draw has open ends.',
        group: 'Corridor',
        kind: 'toggle',
        hidden: true,
        toggle: {
          onActivate: () => {
            this.#isOpen = true;
            this.#onToggleChange?.('T', true);
          },
          onDeactivate: () => {
            this.#isOpen = false;
            this.#onToggleChange?.('T', false);
          },
        },
      },
    ];
  }

  #handleMouseMove(e: MouseEvent): void {
    this.#mouse = this.#viewport.getMouse(e, true);
    this.#hovered = getNearestPoint(
      this.#mouse,
      this.#world.graph.points,
      10 * this.#viewport.zoom,
    );
  }

  #handleMouseDown(e: MouseEvent): void {
    // Right-click: cancel in-progress pick, or remove nearest corridor.
    if (e.button === 2) {
      if (this.#start) {
        this.#start = null;
      } else if (this.#mouse) {
        this.#removeNearestCorridor(this.#mouse);
      }
      return;
    }

    // Left-click: pick start, then end (builds the corridor). Snaps to a graph
    // vertex when one is hovered, otherwise uses the raw cursor position so a
    // corridor can start/end anywhere along a road (matching the s/e/c tool).
    if (e.button === 0 && this.#mouse) {
      const point = this.#hovered ?? new Point(this.#mouse.x, this.#mouse.y);
      if (!this.#start) {
        this.#start = point;
      } else {
        this.#buildCorridor(this.#start, point);
        this.#start = null;
      }
    }
  }

  #buildCorridor(start: Point, end: Point): void {
    const path = this.#world.graph.getShortestPath(start, end);
    if (path.length === 0) return;
    const corridor = Corridor.fromPath(
      path,
      this.#world.roadWidth,
      this.#world.roadRoundness,
      { openStart: this.#isOpen, openEnd: this.#isOpen },
    );
    this.#world.addCorridor(corridor);
  }

  #removeNearestCorridor(point: Point): void {
    const threshold = this.#world.roadWidth;
    let bestIndex = -1;
    let bestDistance = Infinity;
    for (let i = 0; i < this.#world.corridors.length; i++) {
      for (const seg of this.#world.corridors[i].skeleton) {
        const d = seg.distanceToPoint(point);
        if (d < bestDistance) {
          bestDistance = d;
          bestIndex = i;
        }
      }
    }
    if (bestIndex !== -1 && bestDistance < threshold) {
      this.#world.corridors.splice(bestIndex, 1);
    }
  }

  public display(): void {
    if (this.#hovered) {
      drawPoint(this.#ctx, this.#hovered, { fill: true });
    }
    if (this.#start) {
      drawPoint(this.#ctx, this.#start, { outline: true });
      if (this.#mouse) {
        drawSegment(this.#ctx, new Segment(this.#start, this.#mouse), {
          color: 'red',
          width: 4,
          dash: [4, 4],
        });
      }
    }
  }
}
