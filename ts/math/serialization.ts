export function safeJsonParse<T>(raw: string | null | undefined): T | null {
  if (raw == null) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function stripFileExtension(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

/** Outcome of validating untrusted data: the typed value, or why it failed. */
export type ParseResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

/** A non-null, non-array object (the shape of any JSON object). */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A real number: not NaN, not Infinity, and not a numeric string. */
export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** The saved form of a point: its 2D position and nothing else. */
export interface XY {
  x: number;
  y: number;
}

/** An object with finite numeric `x` and `y`. */
export function isXY(value: unknown): value is XY {
  return isRecord(value) && isFiniteNumber(value.x) && isFiniteNumber(value.y);
}

/**
 * What a save writes for a point. Explicit so that a field added to `Point`
 * (or its `z` / `intersection` scratch fields) never reaches a saved file.
 */
export function toXY(point: XY): XY {
  return { x: point.x, y: point.y };
}
