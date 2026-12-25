import { Point } from '../../math/primitives/point.js';
import type { VisibleWorldRect } from '../../math/primitives/rect.js';
import { TileCache } from '../../rendering/tileCache.js';
import type { DrawTile } from '../../rendering/tileCache.js';
import type { Light } from '../../world/markings/light.js';
import { getSignageLanguage } from '../../world/signageLanguage.js';
import type { WorldLayerVisibility } from '../../world/types.js';
import type { World } from '../../world/world.js';

/** World pixels per screen pixel from which the city is drawn from bitmaps:
 * closer by there is little to draw, and lines stay sharp at any zoom. */
export const BITMAP_ZOOM = 8;
/** World pixels by which a street name or a wide line can reach into a tile
 * from outside. */
const REACH = 400;
/** Width of a road of the mini-map on a tile (px), which is shown at full size
 * or up to half as large. */
const ROAD_LINE = 4;

const NO_LAYERS: WorldLayerVisibility = {
  roads: false,
  markings: false,
  corridors: false,
  itemBases: false,
  trees: false,
  buildings: false,
};

export interface CityView {
  viewPoint: Point;
  visible: VisibleWorldRect;
  /** World px per screen px. */
  zoom: number;
  renderRadius: number;
  layers: WorldLayerVisibility;
}

/**
 * Draws a city in which nothing changes but the lights. From far away its
 * roads, markings and the outlines of its houses come from a `TileCache`; the
 * lights, the corridors and everything with height are drawn in every frame.
 */
export class CityPicture {
  #world: World;
  #lights: readonly Light[];
  #tiles: TileCache;
  #roadTiles: TileCache;
  /** What the tiles show, and a key that says so. */
  #flat: WorldLayerVisibility = NO_LAYERS;
  #flatKey = '';

  constructor(
    world: World,
    lights: readonly Light[],
    createTiles = (draw: DrawTile): TileCache => new TileCache(draw),
  ) {
    this.#world = world;
    this.#lights = lights;
    this.#tiles = createTiles((ctx, { minX, minY, maxX, maxY }) =>
      world.draw(ctx, {
        viewPoint: new Point((minX + maxX) / 2, (minY + maxY) / 2),
        showStartMarkings: false,
        layers: this.#flat,
        screenBounds: {
          minX: minX - REACH,
          minY: minY - REACH,
          maxX: maxX + REACH,
          maxY: maxY + REACH,
        },
      }),
    );
    this.#roadTiles = createTiles((ctx, rect, zoom) => {
      ctx.beginPath();
      const reach = ROAD_LINE * zoom;
      for (const { p1, p2 } of world.queryVisible('segments', rect, reach)) {
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
      }
      ctx.lineWidth = reach;
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'white';
      ctx.stroke();
    });
  }

  /** Only the roads, as white lines: what the mini-map shows of the city. */
  drawRoads(
    ctx: CanvasRenderingContext2D,
    visible: VisibleWorldRect,
    zoom: number,
  ): void {
    this.#roadTiles.draw(ctx, visible, zoom);
  }

  draw(ctx: CanvasRenderingContext2D, view: CityView): void {
    const { viewPoint, visible, zoom, renderRadius, layers } = view;
    const isFar = zoom >= BITMAP_ZOOM;
    if (isFar) {
      this.#drawFlat(ctx, visible, zoom, layers);
      if (layers.markings) this.#drawLights(ctx, visible);
    }
    this.#world.draw(ctx, {
      viewPoint,
      showStartMarkings: false,
      layers: isFar
        ? { ...layers, roads: false, markings: false, itemBases: false }
        : layers,
      screenBounds: visible,
      renderRadius,
    });
  }

  #drawFlat(
    ctx: CanvasRenderingContext2D,
    visible: VisibleWorldRect,
    zoom: number,
    { roads, markings, itemBases }: WorldLayerVisibility,
  ): void {
    const key = [roads, markings, itemBases, getSignageLanguage()].join();
    if (key !== this.#flatKey) {
      this.#tiles.clear();
      this.#flatKey = key;
      this.#flat = { ...NO_LAYERS, roads, markings, itemBases };
    }
    this.#tiles.draw(ctx, visible, zoom);
  }

  #drawLights(ctx: CanvasRenderingContext2D, visible: VisibleWorldRect): void {
    const { minX, minY, maxX, maxY } = visible;
    for (const light of this.#lights) {
      const { x, y } = light.center;
      if (x >= minX && x <= maxX && y >= minY && y <= maxY) light.draw(ctx);
    }
  }
}
