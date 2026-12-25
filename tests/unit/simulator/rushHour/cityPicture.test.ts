import { describe, expect, it } from 'vitest';
import { Point } from '../../../../ts/math/primitives/point.js';
import type { DrawTile } from '../../../../ts/rendering/tileCache.js';
import { TileCache } from '../../../../ts/rendering/tileCache.js';
import {
  BITMAP_ZOOM,
  CityPicture,
} from '../../../../ts/simulator/rushHour/cityPicture.js';
import type { Light } from '../../../../ts/world/markings/light.js';
import type {
  WorldDrawOptions,
  WorldLayerVisibility,
} from '../../../../ts/world/types.js';
import type { World } from '../../../../ts/world/world.js';
import { mockCanvas2D } from '../../../helpers/mockCanvas2D.js';

const LAYERS: WorldLayerVisibility = {
  roads: true,
  markings: true,
  corridors: true,
  itemBases: false,
  trees: true,
  buildings: true,
};

class City {
  readonly drawn: Partial<WorldLayerVisibility>[] = [];
  lights = 0;
  clears = 0;
  readonly picture: CityPicture;

  constructor() {
    const { drawn } = this;
    const world = {
      draw: (_: unknown, { layers }: WorldDrawOptions) => drawn.push(layers!),
    } as unknown as World;
    const light = (x: number): Light =>
      ({ center: { x, y: 0 }, draw: () => this.lights++ }) as unknown as Light;
    const onClear = (): number => this.clears++;
    // Draws its one tile in every frame.
    class OneTile extends TileCache {
      #draw: DrawTile;
      constructor(draw: DrawTile) {
        super(draw);
        this.#draw = draw;
      }
      override clear(): void {
        onClear();
      }
      override draw(...[ctx, rect, zoom]: Parameters<TileCache['draw']>) {
        this.#draw(ctx, rect, zoom);
        return true;
      }
    }
    this.picture = new CityPicture(
      world,
      [light(0), light(9000)],
      (draw) => new OneTile(draw),
    );
  }

  draw(zoom: number, layers = LAYERS): void {
    this.drawn.length = 0;
    this.picture.draw(mockCanvas2D().ctx, {
      viewPoint: new Point(0, 0),
      visible: { minX: -100, minY: -100, maxX: 100, maxY: 100 },
      zoom,
      renderRadius: 1000,
      layers,
    });
  }
}

describe('CityPicture', () => {
  it('draws the whole world close by', () => {
    const city = new City();
    city.draw(BITMAP_ZOOM - 1);
    expect(city.drawn).toEqual([LAYERS]);
    expect(city.lights).toBe(0);
  });

  it('takes what never changes from bitmaps when far away', () => {
    const city = new City();
    city.draw(BITMAP_ZOOM);
    const [flat, rest] = city.drawn;
    expect(flat).toMatchObject({ roads: true, markings: true, trees: false });
    expect(rest).toMatchObject({ roads: false, markings: false, trees: true });
    // The lights change, so they are drawn over it: only the visible one.
    expect(city.lights).toBe(1);
  });

  it('starts the bitmaps anew when a layer is switched', () => {
    const city = new City();
    city.draw(20);
    city.draw(20);
    const before = city.clears;
    city.draw(20, { ...LAYERS, trees: false });
    expect(city.clears).toBe(before);
    city.draw(20, { ...LAYERS, markings: false });
    expect(city.clears).toBe(before + 1);
    expect(city.lights).toBe(3);
  });
});
