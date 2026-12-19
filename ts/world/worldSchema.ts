/**
 * The `.world` file format: its version, its shape, and the validator that
 * every world must pass before the app trusts it.
 *
 * World files are shared between users and also sit in `localStorage`, so a
 * wrong file (a `.car`, raw OpenStreetMap JSON, a truncated save, a file from
 * a newer version) must be rejected at the door with a reason — not stored,
 * selected, and then crash every page at boot.
 *
 * Pure data checks: no DOM, no `World` import (so `World` can import this).
 */

import type { ParseResult } from '../math/serialization.js';
import { isFiniteNumber, isRecord, isXY } from '../math/serialization.js';

/**
 * Version written by `World.toJSON()`. Bump it when the saved shape changes,
 * and add the upgrade step to `WORLD_MIGRATIONS` in `world.ts`. A file with a
 * HIGHER version comes from a newer build and is refused, never "migrated".
 */
export const WORLD_SCHEMA_VERSION = 3;

/** Marking `type` values the loader can construct. */
export const MARKING_TYPES = [
  'marking',
  'crossing',
  'parking',
  'light',
  'start',
  'stop',
  'yield',
  'target',
] as const;

interface XY {
  x: number;
  y: number;
}

/** A saved marking, as far as the validator guarantees it. */
export interface MarkingFileInfo {
  type: (typeof MARKING_TYPES)[number];
  center: XY;
  directionVector: XY;
  width: number;
  height?: number;
  anchor?: unknown;
}

/** A saved world, as far as the validator guarantees it. */
export interface WorldFileInfo {
  /** Absent in the oldest saves (treated as version 1). */
  version?: number;
  graph: { points: XY[]; segments: { p1: XY; p2: XY }[] };
  markings?: MarkingFileInfo[];
  roadWidth?: number;
  roadRoundness?: number;
  buildingWidth?: number;
  buildingMinLength?: number;
  spacing?: number;
  treeSize?: number;
  zoom?: number;
  offset?: XY;
  corridors?: unknown[];
  corridor?: unknown;
  decoration?: { trees?: unknown[]; buildings?: unknown[] };
  trees?: unknown[];
  buildings?: unknown[];
  buildingSource?: 'osm' | 'generated';
}

const NUMERIC_FIELDS = [
  'roadWidth',
  'roadRoundness',
  'buildingWidth',
  'buildingMinLength',
  'spacing',
  'treeSize',
  'zoom',
] as const;

const fail = (error: string): { ok: false; error: string } => ({
  ok: false,
  error,
});

function isMarking(value: unknown): value is MarkingFileInfo {
  return (
    isRecord(value) &&
    (MARKING_TYPES as readonly unknown[]).includes(value.type) &&
    isXY(value.center) &&
    isXY(value.directionVector) &&
    isFiniteNumber(value.width) &&
    (value.height === undefined || isFiniteNumber(value.height))
  );
}

/** Says what the data is when it is recognisably not a world. */
function describeWrongKind(raw: Record<string, unknown>): string | null {
  if (Array.isArray(raw.elements)) {
    return 'this is raw OpenStreetMap data, not a saved world — import it in the world editor (OSM import)';
  }
  if (isRecord(raw.sensor) || 'maxSpeed' in raw) {
    return 'this is a car file, not a world';
  }
  return null;
}

/**
 * Validate untrusted data as a saved world. On success the value is a shallow
 * copy with unusable markings dropped; nothing else is changed.
 */
export function parseWorldInfo(raw: unknown): ParseResult<WorldFileInfo> {
  if (!isRecord(raw)) return fail('a world file must contain a JSON object');

  const { graph, version } = raw;
  if (!isRecord(graph)) {
    return fail(describeWrongKind(raw) ?? 'the world has no road graph');
  }
  if (!Array.isArray(graph.points) || !graph.points.every(isXY)) {
    return fail('the road graph has missing or malformed points');
  }
  if (
    !Array.isArray(graph.segments) ||
    !graph.segments.every((s) => isRecord(s) && isXY(s.p1) && isXY(s.p2))
  ) {
    return fail('the road graph has missing or malformed segments');
  }

  if (version !== undefined) {
    if (!isFiniteNumber(version))
      return fail('the world version is not a number');
    if (version > WORLD_SCHEMA_VERSION) {
      return fail(
        `the world was saved by a newer version of the app (format ${version}; this build reads up to ${WORLD_SCHEMA_VERSION})`,
      );
    }
  }

  for (const field of NUMERIC_FIELDS) {
    if (raw[field] !== undefined && !isFiniteNumber(raw[field])) {
      return fail(`"${field}" is not a number`);
    }
  }
  if (raw.offset !== undefined && !isXY(raw.offset)) {
    return fail('"offset" is not a point');
  }
  for (const field of ['markings', 'corridors', 'trees', 'buildings']) {
    if (raw[field] !== undefined && !Array.isArray(raw[field])) {
      return fail(`"${field}" is not a list`);
    }
  }
  if (raw.decoration !== undefined) {
    const d = raw.decoration;
    if (
      !isRecord(d) ||
      (d.trees !== undefined && !Array.isArray(d.trees)) ||
      (d.buildings !== undefined && !Array.isArray(d.buildings))
    ) {
      return fail('"decoration" is malformed');
    }
  }
  if (
    raw.buildingSource !== undefined &&
    raw.buildingSource !== 'osm' &&
    raw.buildingSource !== 'generated'
  ) {
    return fail('"buildingSource" is not a known value');
  }

  const value = { ...raw } as unknown as WorldFileInfo;
  if (Array.isArray(raw.markings)) {
    // One marking of an unknown type (or a broken one) must not cost the
    // whole world: drop it and keep the rest.
    const kept = raw.markings.filter(isMarking);
    const dropped = raw.markings.length - kept.length;
    if (dropped > 0) {
      console.warn(`World: ignored ${dropped} unusable marking(s).`);
    }
    value.markings = kept;
  }
  return { ok: true, value };
}
