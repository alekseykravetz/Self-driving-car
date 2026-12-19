import type { Point } from './point.js';
import {
  distance,
  normalize,
  subtract,
  dot,
  add,
  scale,
  magnitude,
} from '../utils.js';
import type { XY } from '../serialization.js';
import { toXY } from '../serialization.js';

/**
 * Road metadata a segment may carry (OSM tags on imported roads, the editor
 * brush on hand-drawn ones). Every field is optional: hand-drawn segments and
 * legacy worlds have none.
 *
 * Adding a field: declare it here, on `Segment`, and in
 * `SEGMENT_METADATA_KINDS` — the compiler refuses to build until all three
 * agree, and from then on the field is copied, saved, loaded and hashed.
 */
export interface SegmentRoadMetadata {
  highwayType?: string;
  name?: string;
  lanes?: number;
  surface?: string;
  maxSpeed?: number;
  ref?: string;
  destination?: string;
  destinationRef?: string;
  bridge?: boolean;
  layer?: number;
  laneMarkings?: boolean;
  roundabout?: boolean;
  nameEn?: string;
  nameHe?: string;
  nameAr?: string;
  nameRu?: string;
  maxspeedType?: string;
  parkingLeft?: boolean;
  parkingRight?: boolean;
}

export type SegmentMetadataKey = keyof SegmentRoadMetadata;

/** How `Graph.hash()` folds a metadata value (see there). */
export type SegmentMetadataKind = 'string' | 'number' | 'boolean';

type KindOf<V> = V extends string
  ? 'string'
  : V extends number
    ? 'number'
    : V extends boolean
      ? 'boolean'
      : never;

/**
 * THE list of segment metadata fields, each with the kind of value it holds.
 * The `Segment` constructor, `Segment.toJSON()`, `Graph.load()` and
 * `Graph.hash()` are all driven by it, so a field cannot be saved but not
 * loaded, or loaded but not hashed.
 *
 * The `satisfies` clause makes a missing key, a key that is not a
 * `SegmentRoadMetadata` field, or a wrong kind a compile error.
 */
export const SEGMENT_METADATA_KINDS = {
  highwayType: 'string',
  name: 'string',
  lanes: 'number',
  surface: 'string',
  maxSpeed: 'number',
  ref: 'string',
  destination: 'string',
  destinationRef: 'string',
  bridge: 'boolean',
  layer: 'number',
  laneMarkings: 'boolean',
  roundabout: 'boolean',
  nameEn: 'string',
  nameHe: 'string',
  nameAr: 'string',
  nameRu: 'string',
  maxspeedType: 'string',
  parkingLeft: 'boolean',
  parkingRight: 'boolean',
} as const satisfies {
  [K in SegmentMetadataKey]-?: KindOf<NonNullable<SegmentRoadMetadata[K]>>;
};

/** Every segment metadata field name, in the order a save writes them. */
export const SEGMENT_METADATA_KEYS = Object.keys(
  SEGMENT_METADATA_KINDS,
) as SegmentMetadataKey[];

/** A saved segment: exactly what `Segment.toJSON()` writes. */
export interface SegmentInfo extends SegmentRoadMetadata {
  p1: XY;
  p2: XY;
  oneWay?: boolean;
  separated?: boolean;
}

function copyMetadataField<K extends SegmentMetadataKey>(
  target: SegmentRoadMetadata,
  source: SegmentRoadMetadata,
  key: K,
): void {
  target[key] = source[key];
}

export class Segment implements SegmentRoadMetadata {
  p1: Point;
  p2: Point;
  oneWay: boolean;
  separated: boolean;
  // One declaration per SEGMENT_METADATA_KINDS key (`toJSON` below does not
  // compile if one is missing).
  highwayType?: string;
  name?: string;
  lanes?: number;
  surface?: string;
  maxSpeed?: number;
  ref?: string;
  destination?: string;
  destinationRef?: string;
  bridge?: boolean;
  layer?: number;
  laneMarkings?: boolean;
  roundabout?: boolean;
  nameEn?: string;
  nameHe?: string;
  nameAr?: string;
  nameRu?: string;
  maxspeedType?: string;
  parkingLeft?: boolean;
  parkingRight?: boolean;

  constructor(
    p1: Point,
    p2: Point,
    oneWay = false,
    separated = false,
    metadata?: SegmentRoadMetadata,
  ) {
    this.p1 = p1;
    this.p2 = p2;
    this.oneWay = oneWay;
    this.separated = separated;
    if (metadata) {
      for (const key of SEGMENT_METADATA_KEYS) {
        copyMetadataField(this, metadata, key);
      }
    }
  }

  /**
   * The saved form: endpoints as bare positions, the two flags, and each
   * metadata field that is set. `Graph.load()` reads back exactly these.
   */
  toJSON(): SegmentInfo {
    const info: SegmentInfo = {
      p1: toXY(this.p1),
      p2: toXY(this.p2),
      oneWay: this.oneWay,
      separated: this.separated,
    };
    for (const key of SEGMENT_METADATA_KEYS) {
      if (this[key] !== undefined) copyMetadataField(info, this, key);
    }
    return info;
  }

  length(): number {
    return distance(this.p1, this.p2);
  }

  directionVector(): Point {
    return normalize(subtract(this.p2, this.p1));
  }

  equals(segment: Segment): boolean {
    return this.includes(segment.p1) && this.includes(segment.p2);
  }

  includes(point: Point): boolean {
    return this.p1.equals(point) || this.p2.equals(point);
  }

  distanceToPoint(point: Point): number {
    const proj = this.projectPoint(point);
    if (proj.offset > 0 && proj.offset < 1) {
      return distance(point, proj.point);
    }
    const distToP1 = distance(point, this.p1);
    const distToP2 = distance(point, this.p2);
    return Math.min(distToP1, distToP2);
  }

  projectPoint(point: Point): { point: Point; offset: number } {
    const a = subtract(point, this.p1);
    const b = subtract(this.p2, this.p1);
    const normB = normalize(b);
    const scaler = dot(a, normB);
    return {
      point: add(this.p1, scale(normB, scaler)),
      offset: scaler / magnitude(b),
    };
  }
}
