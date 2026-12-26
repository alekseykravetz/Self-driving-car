/// <reference types="vite/client" />
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { Graph } from '../../../ts/math/graph/graph.js';
import { Point } from '../../../ts/math/primitives/point.js';
import { Polygon } from '../../../ts/math/primitives/polygon.js';
import type { SegmentRoadMetadata } from '../../../ts/math/primitives/segment.js';
import {
  Segment,
  SEGMENT_METADATA_KEYS,
} from '../../../ts/math/primitives/segment.js';
import { Corridor } from '../../../ts/world/corridor.js';
import { Building } from '../../../ts/world/items/building.js';
import { Tree, buildTreePrototypes } from '../../../ts/world/items/tree.js';
import { Crossing } from '../../../ts/world/markings/crossing.js';
import { Light } from '../../../ts/world/markings/light.js';
import type { MarkingInfo } from '../../../ts/world/markings/marking.js';
import { Marking } from '../../../ts/world/markings/marking.js';
import { loadMarking } from '../../../ts/world/markings/markingLoader.js';
import { Parking } from '../../../ts/world/markings/parking.js';
import { Start } from '../../../ts/world/markings/start.js';
import { Stop } from '../../../ts/world/markings/stop.js';
import { Target } from '../../../ts/world/markings/target.js';
import { Yield } from '../../../ts/world/markings/yield.js';
import { WorldGenerator } from '../../../ts/world/generation/worldGenerator.js';
import { World } from '../../../ts/world/world.js';
import {
  MARKING_TYPES,
  WORLD_SCHEMA_VERSION,
  parseWorldInfo,
} from '../../../ts/world/worldSchema.js';
import {
  BUNDLED_WORLDS,
  readBundledWorld,
} from '../../helpers/bundledWorlds.js';
import { setupImageMock } from '../../helpers/setupImageMock.js';

const MARKING_KEYS = ['type', 'center', 'directionVector', 'width', 'height'];
const ANCHOR_KEYS = ['p1', 'p2', 'offset', 'lateral', 'flipped'];
const WORLD_KEYS = [
  'version',
  'graph',
  'roadWidth',
  'roadRoundness',
  'buildingWidth',
  'buildingMinLength',
  'spacing',
  'treeSize',
  'markings',
  'corridors',
  'zoom',
  'offset',
  'buildingSource',
  'decoration',
];

const ALL_METADATA: Required<SegmentRoadMetadata> = {
  highwayType: 'primary',
  name: 'שדרות ירושלים',
  lanes: 3,
  surface: 'asphalt',
  maxSpeed: 50,
  ref: '4',
  destination: 'Tel Aviv',
  destinationRef: '20',
  bridge: true,
  layer: -1,
  laneMarkings: false,
  roundabout: true,
  nameEn: 'Jerusalem Boulevard',
  nameHe: 'שדרות ירושלים',
  nameAr: 'جادة القدس',
  nameRu: 'бульвар Иерусалим',
  maxspeedType: 'IL:urban',
  parkingLeft: true,
  parkingRight: false,
};

/** One constructor per marking type the loader knows. */
const MARKING_FACTORIES: Record<
  (typeof MARKING_TYPES)[number],
  (center: Point, direction: Point) => Marking
> = {
  marking: (c, d) => new Marking(c, d, 40, 20),
  crossing: (c, d) => new Crossing(c, d, 100, 50),
  parking: (c, d) => new Parking(c, d, 50, 50),
  light: (c, d) => new Light(c, d, 75),
  start: (c, d) => new Start(c, d, 50, 50),
  stop: (c, d) => new Stop(c, d, 50, 25),
  yield: (c, d) => new Yield(c, d, 50, 25),
  target: (c, d) => new Target(c, d, 50, 50),
};

const bytes = (text: string): number => new TextEncoder().encode(text).length;

/** What a save file holds: the object after a real JSON round trip. */
function saved<T = Record<string, unknown>>(value: unknown): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** A graph with a bend, a fork and one segment carrying every metadata field. */
function makeGraph(): Graph {
  const a = new Point(0, 0);
  const b = new Point(400, 0);
  const c = new Point(700, 300);
  const d = new Point(713.7, -251.3);
  const e = new Point(-310.25, 180.5);
  return new Graph(
    [a, b, c, d, e],
    [
      new Segment(a, b, false, false, ALL_METADATA),
      new Segment(b, c, true, false, { name: 'One Way', lanes: 1 }),
      new Segment(b, d, false, true),
      new Segment(e, a),
    ],
  );
}

/**
 * A world with every marking type (anchored, facing with and against its
 * road), a corridor, a viewport, and fixed decoration.
 */
function makeFullWorld(): World {
  const world = new World(makeGraph(), 100, 10, 150, 150, 50, 160);
  const { segments } = world.graph;

  MARKING_TYPES.forEach((type, i) => {
    const seg = segments[i % segments.length];
    const dir = seg.directionVector();
    // Off the centre line, at a different spot per marking; every other one
    // faces against its segment (so `anchor.flipped` is exercised both ways).
    const t = 0.2 + 0.07 * i;
    const center = new Point(
      seg.p1.x + (seg.p2.x - seg.p1.x) * t - dir.y * 17,
      seg.p1.y + (seg.p2.y - seg.p1.y) * t + dir.x * 17,
    );
    const facing = i % 2 === 0 ? dir : new Point(-dir.x, -dir.y);
    const marking = MARKING_FACTORIES[type](center, facing);
    marking.setAnchor(world.graph);
    world.markings.push(marking);
  });
  // Put every marking exactly where its anchor says, as the editor does on
  // each graph edit and `World.load` does on load. (A marking that was only
  // just placed can sit one floating-point ulp away — see the test below.)
  WorldGenerator.reanchorMarkings(world);

  world.addCorridor(
    Corridor.fromPath([segments[0], segments[1]], 100, 10, { openEnd: true }),
  );
  world.zoom = 2.5;
  world.offset = new Point(-123.4, 567.8, 9);
  world.buildingSource = 'osm';
  world.buildings = [
    new Building(
      new Polygon([
        new Point(100, 200),
        new Point(250, 200),
        new Point(250, 320),
        new Point(100, 320),
      ]),
      140,
      '12A',
    ),
  ];
  world.trees = [
    new Tree(
      new Point(-50.5, -80.25),
      160,
      buildTreePrototypes(42, 8)[3],
      3,
      1,
      1.1,
    ),
  ];
  return world;
}

/** Validate saved data as every ingress does, then build the world. */
function loadSaved(raw: unknown): World {
  const parsed = parseWorldInfo(raw);
  if (!parsed.ok) throw new Error(parsed.error);
  return World.load(parsed.value);
}

const markingInfos = (world: World): MarkingInfo[] =>
  world.markings.map((m) => m.toJSON());

beforeAll(() => {
  setupImageMock();
});

describe('Marking.toJSON', () => {
  it.each(MARKING_TYPES)(
    '%s writes exactly the fields the loader reads',
    (type) => {
      const marking = MARKING_FACTORIES[type](
        new Point(10, 20, 3),
        new Point(0, 1),
      );
      const info = saved<MarkingInfo>(marking);

      expect(Object.keys(info)).toEqual(MARKING_KEYS);
      expect(info.type).toBe(type);
      expect(info.center).toEqual({ x: 10, y: 20 });
      expect(info.directionVector).toEqual({ x: 0, y: 1 });
      expect(info.width).toBe(marking.width);
      expect(info.height).toBe(marking.height);
    },
  );

  it.each(MARKING_TYPES)('%s adds only the anchor once anchored', (type) => {
    const graph = makeGraph();
    const marking = MARKING_FACTORIES[type](
      new Point(120, 15),
      new Point(-1, 0),
    );
    marking.setAnchor(graph);
    const info = saved<MarkingInfo>(marking);

    expect(Object.keys(info)).toEqual([...MARKING_KEYS, 'anchor']);
    expect(Object.keys(info.anchor!)).toEqual(ANCHOR_KEYS);
    expect(info.anchor).toEqual({
      p1: { x: 0, y: 0 },
      p2: { x: 400, y: 0 },
      offset: 0.3,
      lateral: marking.anchor!.lateral,
      flipped: true,
    });
  });

  it('covers every marking type the validator accepts', () => {
    expect(Object.keys(MARKING_FACTORIES).sort()).toEqual(
      [...MARKING_TYPES].sort(),
    );
  });

  it('leaves `flipped` out of a legacy anchor instead of inventing a value', () => {
    const marking = new Stop(new Point(120, 15), new Point(1, 0), 50, 25);
    marking.anchor = {
      p1: new Point(0, 0),
      p2: new Point(400, 0),
      offset: 0.3,
      lateral: 15,
    };
    expect(Object.keys(marking.toJSON().anchor!)).toEqual([
      'p1',
      'p2',
      'offset',
      'lateral',
    ]);
  });

  it('returns plain data: no live points, no state, no geometry', () => {
    const light = new Light(new Point(10, 20), new Point(0, 1), 75);
    light.override('red');
    light.setAnchor(makeGraph());
    const info = light.toJSON();

    expect(info.center).not.toBe(light.center);
    expect(info.anchor!.p1).not.toBe(light.anchor!.p1);
    expect(saved(light)).toEqual(info);
    for (const derived of [
      'state',
      'border',
      'borders',
      'support',
      'polygon',
      'image',
    ]) {
      expect(derived in info).toBe(false);
    }
  });

  it('is read back by loadMarking to the same marking', () => {
    for (const type of MARKING_TYPES) {
      const marking = MARKING_FACTORIES[type](
        new Point(120, 15),
        new Point(-1, 0),
      );
      marking.setAnchor(makeGraph());
      const loaded = loadMarking(saved<MarkingInfo>(marking))!;

      expect(loaded).toBeInstanceOf(marking.constructor);
      expect(loaded.toJSON()).toEqual(marking.toJSON());
      expect(loaded.polygon.points).toEqual(marking.polygon.points);
    }
  });
});

describe('Corridor.toJSON', () => {
  it('writes endpoints only, plus the two open flags', () => {
    const graph = makeGraph();
    const corridor = Corridor.fromPath(graph.segments.slice(0, 2), 100, 10, {
      openStart: true,
    });
    const info = saved<ReturnType<Corridor['toJSON']>>(corridor);

    expect(Object.keys(info)).toEqual([
      'skeleton',
      'borders',
      'openStart',
      'openEnd',
    ]);
    expect(info.openStart).toBe(true);
    expect(info.openEnd).toBe(false);
    expect(info.skeleton).toHaveLength(2);
    expect(info.borders.length).toBe(corridor.borders.length);
    for (const seg of [...info.skeleton, ...info.borders]) {
      expect(Object.keys(seg)).toEqual(['p1', 'p2']);
      expect(Object.keys(seg.p1)).toEqual(['x', 'y']);
      expect(Object.keys(seg.p2)).toEqual(['x', 'y']);
    }
    // The skeleton came from a segment with metadata: none of it is written.
    expect(info.skeleton[0]).toEqual({
      p1: { x: 0, y: 0 },
      p2: { x: 400, y: 0 },
    });
  });

  it('round-trips through Corridor.load', () => {
    const graph = makeGraph();
    const corridor = Corridor.fromPath(graph.segments.slice(0, 2), 100, 10, {
      openEnd: true,
    });
    const loaded = Corridor.load(
      saved<ReturnType<Corridor['toJSON']>>(corridor),
    );
    expect(loaded.toJSON()).toEqual(corridor.toJSON());
    expect(loaded.openEnd).toBe(true);
  });
});

describe('World.toJSON', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('writes exactly the documented top-level keys', () => {
    const info = saved(makeFullWorld());
    expect(Object.keys(info)).toEqual(WORLD_KEYS);
    expect(info.version).toBe(WORLD_SCHEMA_VERSION);
    expect(Object.keys(info.graph as object)).toEqual(['points', 'segments']);
    expect(Object.keys(info.offset as object)).toEqual(['x', 'y']);
    expect(Object.keys(info.decoration as object)).toEqual([
      'treeSeed',
      'treePrototypeCount',
      'trees',
      'buildings',
    ]);
  });

  it('holds no live object: toJSON() equals its own JSON round trip', () => {
    const world = makeFullWorld();
    const info = world.toJSON() as Record<string, unknown>;
    expect(saved(world)).toEqual(info);
    expect((info.graph as Graph).points[0]).not.toBeInstanceOf(Point);
    expect((info.markings as Marking[])[0]).not.toBeInstanceOf(Marking);
    expect((info.corridors as Corridor[])[0]).not.toBeInstanceOf(Corridor);
  });

  it('a world without a viewport saves without zoom and offset', () => {
    const info = saved(new World(new Graph()));
    expect(Object.keys(info)).toEqual(
      WORLD_KEYS.filter((key) => key !== 'zoom' && key !== 'offset'),
    );
  });

  it('round-trips every marking type and every segment field through a save', () => {
    const world = makeFullWorld();
    const text = JSON.stringify(world);
    const raw: unknown = JSON.parse(text);

    // The validator at every ingress accepts it and drops nothing.
    const parsed = parseWorldInfo(raw);
    expect(parsed.ok ? '' : parsed.error).toBe('');
    expect(parsed.ok && parsed.value.markings).toHaveLength(
      MARKING_TYPES.length,
    );
    expect(console.warn).not.toHaveBeenCalled();

    const loaded = loadSaved(raw);

    // Graph: same hash, and every metadata field back on its segment.
    expect(loaded.graph.hash()).toBe(world.graph.hash());
    expect(loaded.graph.points).toHaveLength(world.graph.points.length);
    expect(loaded.graph.segments).toHaveLength(world.graph.segments.length);
    for (const key of SEGMENT_METADATA_KEYS) {
      expect(loaded.graph.segments[0][key]).toBe(ALL_METADATA[key]);
    }
    expect(loaded.graph.segments[1].oneWay).toBe(true);
    expect(loaded.graph.segments[2].separated).toBe(true);

    // Markings: every type, in order, at the same place and size.
    expect(loaded.markings.map((m) => m.type)).toEqual([...MARKING_TYPES]);
    loaded.markings.forEach((m, i) => {
      const original = world.markings[i];
      expect(m).toBeInstanceOf(original.constructor);
      expect(m.toJSON()).toEqual(original.toJSON());
      expect(m.center).toEqual(original.center);
      expect(m.directionVector).toEqual(original.directionVector);
      expect(m.width).toBe(original.width);
      expect(m.height).toBe(original.height);
      expect(m.anchor!.flipped).toBe(i % 2 === 1);
      // The geometry that is no longer saved is rebuilt identically.
      expect(m.polygon.points).toEqual(original.polygon.points);
      expect(m.support.p1).toEqual(original.support.p1);
    });

    // Everything else the file carries.
    expect(loaded.corridors.map((c) => c.toJSON())).toEqual(
      world.corridors.map((c) => c.toJSON()),
    );
    expect(loaded.zoom).toBe(2.5);
    expect(loaded.offset).toEqual({ x: -123.4, y: 567.8 });
    expect(loaded.buildingSource).toBe('osm');
    expect(loaded.roadWidth).toBe(world.roadWidth);
    expect(loaded.treeSize).toBe(world.treeSize);
    expect(loaded.buildings.map((b) => b.toFootprint())).toEqual(
      world.buildings.map((b) => b.toFootprint()),
    );
    expect(loaded.trees.map((t) => t.toInstance())).toEqual(
      world.trees.map((t) => t.toInstance()),
    );
  });

  it('a second save is byte-identical to the first', () => {
    const first = JSON.stringify(makeFullWorld());
    const second = JSON.stringify(loadSaved(JSON.parse(first)));
    expect(second).toBe(first);
    const third = JSON.stringify(loadSaved(JSON.parse(second)));
    expect(third).toBe(first);
  });

  it('a just-placed marking settles on its anchor at the first load, then stays', () => {
    // `World.load` re-derives an anchored marking's centre from its anchor.
    // That is not part of the save format, but it bounds what a round trip
    // may change: at most a rounding error, once.
    const world = new World(makeGraph());
    const seg = world.graph.segments[1];
    const placed = new Stop(
      new Point(468.98, 93.02),
      seg.directionVector(),
      50,
      25,
    );
    placed.setAnchor(world.graph);
    world.markings.push(placed);

    const first = JSON.stringify(world);
    const loaded = loadSaved(JSON.parse(first));
    expect(loaded.markings[0].center.x).toBeCloseTo(placed.center.x, 9);
    expect(loaded.markings[0].center.y).toBeCloseTo(placed.center.y, 9);
    expect(loaded.markings[0].anchor).toEqual(placed.anchor);

    const second = JSON.stringify(loaded);
    expect(JSON.stringify(loadSaved(JSON.parse(second)))).toBe(second);
  });

  it('still loads a file that carries the old derived marking geometry', () => {
    const world = makeFullWorld();
    const info = saved<{ markings: Record<string, unknown>[] }>(world);
    // What the previous format wrote for every marking, and never read back.
    info.markings.forEach((m, i) => {
      const live = world.markings[i];
      Object.assign(
        m,
        saved({ support: live.support, polygon: live.polygon }),
        {
          state: 'red',
          image: {},
          border: saved(live.polygon.segments[0]),
        },
      );
      (m.center as Record<string, unknown>).z = 0;
    });
    const loaded = loadSaved(info);
    expect(markingInfos(loaded)).toEqual(markingInfos(world));
    expect(JSON.stringify(loaded)).toBe(JSON.stringify(world));
  });
});

describe('bundled worlds', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('finds the bundled files', () => {
    expect(BUNDLED_WORLDS.length).toBeGreaterThanOrEqual(6);
  });

  // Building the roads of all cities twice takes many minutes on CI. The rest
  // of what `import:city` made is checked without that in bundledCities.test.ts.
  const worlds = BUNDLED_WORLDS.filter(
    (file) =>
      !file.endsWith('_city.world') ||
      ['Ashkelon_city.world', 'Sderot_city.world'].includes(file),
  );
  it.each(worlds)(
    '%s: load, save, load gives the same world in fewer bytes',
    (file) => {
      const text = readBundledWorld(file);
      const original = JSON.parse(text) as {
        markings?: { type: string }[];
        graph: { points: unknown[]; segments: unknown[] };
      };
      const first = loadSaved(original);
      const resaved = JSON.stringify(first);
      const second = loadSaved(JSON.parse(resaved));

      // Nothing the original file held was lost on the way in...
      expect(first.graph.points).toHaveLength(original.graph.points.length);
      expect(first.graph.segments).toHaveLength(original.graph.segments.length);
      expect(first.markings.map((m) => m.type)).toEqual(
        (original.markings ?? []).map((m) => m.type),
      );
      // ...and nothing is lost by the new, explicit save.
      expect(second.graph.hash()).toBe(first.graph.hash());
      expect(markingInfos(second)).toEqual(markingInfos(first));
      expect(second.corridors.map((c) => c.toJSON())).toEqual(
        first.corridors.map((c) => c.toJSON()),
      );
      expect(JSON.stringify(second)).toBe(resaved);
      expect(console.warn).not.toHaveBeenCalled();

      expect(bytes(resaved)).toBeLessThanOrEqual(bytes(text));
    },
    // The city world takes 4 s here, three times that with coverage, and more
    // than 30 s on a busy CI runner: this limit is only for a test that hangs.
    120_000,
  );
});
