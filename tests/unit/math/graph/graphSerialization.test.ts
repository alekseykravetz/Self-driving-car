import { describe, it, expect } from 'vitest';
import { Point } from '../../../../ts/math/primitives/point.js';
import type {
  SegmentMetadataKey,
  SegmentRoadMetadata,
} from '../../../../ts/math/primitives/segment.js';
import {
  Segment,
  SEGMENT_METADATA_KEYS,
  SEGMENT_METADATA_KINDS,
} from '../../../../ts/math/primitives/segment.js';
import type { GraphInfo } from '../../../../ts/math/graph/graph.js';
import { Graph } from '../../../../ts/math/graph/graph.js';

/** One value for every metadata field (`Required` makes a missing one a compile error). */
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

const SEGMENT_BASE_KEYS = ['p1', 'p2', 'oneWay', 'separated'];

function graphWith(metadata?: SegmentRoadMetadata): Graph {
  const p1 = new Point(0, 0);
  const p2 = new Point(100, 0);
  return new Graph([p1, p2], [new Segment(p1, p2, false, false, metadata)]);
}

/** What a save file holds: the graph after a real JSON round trip. */
function saved(graph: Graph): GraphInfo {
  return JSON.parse(JSON.stringify(graph)) as GraphInfo;
}

const only = (key: SegmentMetadataKey, value: unknown): SegmentRoadMetadata =>
  ({ [key]: value }) as SegmentRoadMetadata;

describe('SEGMENT_METADATA_KEYS', () => {
  it('is the full list of segment metadata fields', () => {
    expect([...SEGMENT_METADATA_KEYS].sort()).toEqual(
      [
        'highwayType',
        'name',
        'lanes',
        'surface',
        'maxSpeed',
        'ref',
        'destination',
        'destinationRef',
        'bridge',
        'layer',
        'laneMarkings',
        'roundabout',
        'nameEn',
        'nameHe',
        'nameAr',
        'nameRu',
        'maxspeedType',
        'parkingLeft',
        'parkingRight',
      ].sort(),
    );
    expect(Object.keys(ALL_METADATA).sort()).toEqual(
      [...SEGMENT_METADATA_KEYS].sort(),
    );
  });

  it('classifies every field by the kind of value it holds', () => {
    for (const key of SEGMENT_METADATA_KEYS) {
      expect(typeof ALL_METADATA[key]).toBe(SEGMENT_METADATA_KINDS[key]);
    }
  });

  it('the constructor copies exactly the listed fields', () => {
    const extra = { ...ALL_METADATA, notMetadata: 'x', p1: 'nope' };
    const p1 = new Point(0, 0);
    const seg = new Segment(p1, new Point(1, 0), false, false, extra);
    for (const key of SEGMENT_METADATA_KEYS) {
      expect(seg[key]).toBe(ALL_METADATA[key]);
    }
    expect('notMetadata' in seg).toBe(false);
    expect(seg.p1).toBe(p1);
  });
});

describe('Segment.toJSON', () => {
  it('writes only endpoints and flags for a segment without metadata', () => {
    const seg = new Segment(new Point(1, 2), new Point(3, 4), true);
    const info = seg.toJSON();
    expect(Object.keys(info)).toEqual(SEGMENT_BASE_KEYS);
    expect(info).toEqual({
      p1: { x: 1, y: 2 },
      p2: { x: 3, y: 4 },
      oneWay: true,
      separated: false,
    });
  });

  it('writes every metadata field that is set, in list order', () => {
    const seg = new Segment(
      new Point(0, 0),
      new Point(1, 0),
      false,
      true,
      ALL_METADATA,
    );
    const info = seg.toJSON();
    expect(Object.keys(info)).toEqual([
      ...SEGMENT_BASE_KEYS,
      ...SEGMENT_METADATA_KEYS,
    ]);
    expect(info).toEqual({
      p1: { x: 0, y: 0 },
      p2: { x: 1, y: 0 },
      oneWay: false,
      separated: true,
      ...ALL_METADATA,
    });
  });

  it('keeps a false flag but leaves an unset field out', () => {
    const seg = new Segment(new Point(0, 0), new Point(1, 0), false, false, {
      bridge: false,
      lanes: 0,
      name: '',
    });
    expect(Object.keys(seg.toJSON())).toEqual([
      ...SEGMENT_BASE_KEYS,
      'name',
      'lanes',
      'bridge',
    ]);
  });

  it('writes endpoints as bare x/y, whatever else the point carries', () => {
    const p1 = new Point(1, 2, 7);
    p1.intersection = true;
    (p1 as Point & { id?: number }).id = 42; // as the OSM importer does
    const info = new Segment(p1, new Point(3, 4)).toJSON();
    expect(Object.keys(info.p1)).toEqual(['x', 'y']);
    expect(Object.keys(info.p2)).toEqual(['x', 'y']);
    expect(info.p1).not.toBe(p1);
  });
});

describe('Graph.toJSON', () => {
  it('writes points and segments, nothing else', () => {
    const graph = graphWith(ALL_METADATA);
    graph.points[0].z = 5;
    const info = saved(graph);
    expect(Object.keys(info)).toEqual(['points', 'segments']);
    expect(info.points).toEqual([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ]);
    for (const point of info.points) {
      expect(Object.keys(point)).toEqual(['x', 'y']);
    }
    expect(info.segments).toHaveLength(1);
    expect(Object.keys(info.segments[0])).toEqual([
      ...SEGMENT_BASE_KEYS,
      ...SEGMENT_METADATA_KEYS,
    ]);
  });

  it('returns plain data, not the live points and segments', () => {
    const graph = graphWith();
    const info = graph.toJSON();
    expect(info.points[0]).not.toBe(graph.points[0]);
    expect(info.segments[0]).not.toBeInstanceOf(Segment);
    // Plain data survives JSON unchanged.
    expect(saved(graph)).toEqual(info);
  });

  it('an empty graph saves as two empty lists', () => {
    expect(JSON.stringify(new Graph())).toBe('{"points":[],"segments":[]}');
  });

  it('round-trips every field through a save and Graph.load', () => {
    const graph = graphWith(ALL_METADATA);
    graph.segments[0].oneWay = true;
    graph.segments[0].separated = true;
    const loaded = Graph.load(saved(graph));

    expect(loaded.hash()).toBe(graph.hash());
    const seg = loaded.segments[0];
    expect(seg.oneWay).toBe(true);
    expect(seg.separated).toBe(true);
    for (const key of SEGMENT_METADATA_KEYS) {
      expect(seg[key]).toBe(ALL_METADATA[key]);
    }
    // Saving the loaded graph gives the same bytes.
    expect(JSON.stringify(loaded)).toBe(JSON.stringify(graph));
  });
});

describe('Graph.load of older files', () => {
  it('accepts points with z / OSM id and ignores what it does not know', () => {
    const legacy = {
      points: [
        { x: 0, y: 0, z: 0, id: 129595895 },
        { x: 100, y: 0, z: 0, id: 129595896 },
      ],
      segments: [
        {
          p1: { x: 0, y: 0, z: 0, id: 129595895 },
          p2: { x: 100, y: 0, z: 0, id: 129595896 },
          oneWay: true,
          name: 'Main',
          lanes: 3,
          bridge: false,
          somethingDerived: [1, 2, 3],
        },
      ],
    } as unknown as GraphInfo;
    const loaded = Graph.load(legacy);

    expect(loaded.segments[0].p1).toBe(loaded.points[0]);
    expect(loaded.segments[0].oneWay).toBe(true);
    expect(loaded.segments[0].separated).toBe(false);
    expect(loaded.segments[0].name).toBe('Main');
    expect(loaded.segments[0].lanes).toBe(3);
    expect(loaded.segments[0].bridge).toBe(false);
    expect('somethingDerived' in loaded.segments[0]).toBe(false);
    expect(Object.keys(saved(loaded).segments[0])).toEqual([
      ...SEGMENT_BASE_KEYS,
      'name',
      'lanes',
      'bridge',
    ]);
  });

  it('loads a live Graph the same as its saved form', () => {
    const graph = graphWith(ALL_METADATA);
    expect(Graph.load(graph).hash()).toBe(Graph.load(saved(graph)).hash());
    expect(JSON.stringify(Graph.load(graph))).toBe(JSON.stringify(graph));
  });
});

describe.each(SEGMENT_METADATA_KEYS)('segment metadata field %s', (key) => {
  const value = ALL_METADATA[key];

  it('changes Graph.hash() when set', () => {
    expect(graphWith(only(key, value)).hash()).not.toBe(graphWith().hash());
    expect(graphWith(only(key, value)).hash()).not.toBe(graphWith({}).hash());
  });

  it('changes Graph.hash() when its value changes', () => {
    const other: Record<string, unknown[]> = {
      string: [`${String(value)}x`, 'x', ''],
      number: [Number(value) + 1, Number(value) + 0.5, Number(value) + 1000],
      boolean: [!value],
    };
    const hashes = [value, ...other[SEGMENT_METADATA_KINDS[key]]].map((v) =>
      graphWith(only(key, v)).hash(),
    );
    expect(new Set(hashes).size).toBe(hashes.length);
    for (const hash of hashes) expect(hash).not.toBe(graphWith().hash());
  });

  it('survives a save / load round trip', () => {
    const graph = graphWith(only(key, value));
    const info = saved(graph);
    expect(Object.keys(info.segments[0])).toEqual([...SEGMENT_BASE_KEYS, key]);

    const loaded = Graph.load(info);
    expect(loaded.segments[0][key]).toBe(value);
    expect(loaded.hash()).toBe(graph.hash());
    for (const otherKey of SEGMENT_METADATA_KEYS) {
      if (otherKey !== key)
        expect(loaded.segments[0][otherKey]).toBeUndefined();
    }
  });
});

describe('Graph.hash across metadata fields', () => {
  it('tells every single-field graph apart from every other', () => {
    const hashes = SEGMENT_METADATA_KEYS.map((key) =>
      graphWith(only(key, ALL_METADATA[key])).hash(),
    );
    expect(new Set([graphWith().hash(), ...hashes]).size).toBe(
      SEGMENT_METADATA_KEYS.length + 1,
    );
  });

  it('does not confuse the same text in two different string fields', () => {
    const stringKeys = SEGMENT_METADATA_KEYS.filter(
      (key) => SEGMENT_METADATA_KINDS[key] === 'string',
    );
    const hashes = stringKeys.map((key) => graphWith(only(key, 'A1')).hash());
    expect(new Set(hashes).size).toBe(stringKeys.length);
  });

  it('does not confuse a split of the same characters across two fields', () => {
    expect(graphWith({ name: 'ab', ref: 'c' }).hash()).not.toBe(
      graphWith({ name: 'a', ref: 'bc' }).hash(),
    );
  });

  it('tells a zero, false or empty value from an unset field', () => {
    const unset = graphWith().hash();
    for (const key of SEGMENT_METADATA_KEYS) {
      const zero = { string: '', number: 0, boolean: false }[
        SEGMENT_METADATA_KINDS[key]
      ];
      expect(graphWith(only(key, zero)).hash()).not.toBe(unset);
    }
  });

  it('does not throw on a non-string in a string field (hand-edited file)', () => {
    const info = saved(graphWith());
    (info.segments[0] as unknown as Record<string, unknown>).name = null;
    (info.segments[0] as unknown as Record<string, unknown>).ref = 12;
    expect(() => Graph.load(info).hash()).not.toThrow();
  });
});
