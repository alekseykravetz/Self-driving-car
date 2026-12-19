/**
 * Validator for `.car` files (and any stored `CarInfo`).
 *
 * Car files are shared between users. Every field is checked to be the type
 * the app assumes — in particular numbers must be real numbers, because the
 * panels display them and the physics multiplies them.
 *
 * Pure data checks: no DOM and no neural-network import (the brain is only
 * checked structurally; `brainsCompatible` still guards its dimensions).
 */

import type { ParseResult } from '../math/serialization.js';
import { isFiniteNumber, isRecord } from '../math/serialization.js';
import type { CarInfo } from './car.js';

const PHYSICS_MODELS: readonly unknown[] = ['arcade', 'realistic'];

const fail = (error: string): { ok: false; error: string } => ({
  ok: false,
  error,
});

const isNumberList = (v: unknown): v is number[] =>
  Array.isArray(v) && v.every(isFiniteNumber);

/** A serialized network: `levels` of inputs / outputs / biases / weights. */
function isBrain(value: unknown): boolean {
  return (
    isRecord(value) &&
    Array.isArray(value.levels) &&
    value.levels.every(
      (level) =>
        isRecord(level) &&
        isNumberList(level.inputs) &&
        isNumberList(level.outputs) &&
        isNumberList(level.biases) &&
        Array.isArray(level.weights) &&
        level.weights.every(isNumberList),
    )
  );
}

/** Validate untrusted data as a car. The value is returned unchanged. */
export function parseCarInfo(raw: unknown): ParseResult<CarInfo> {
  if (!isRecord(raw)) return fail('a car file must contain a JSON object');
  if (isRecord(raw.graph)) return fail('this is a world file, not a car');

  for (const field of [
    'maxSpeed',
    'friction',
    'acceleration',
    'width',
    'height',
  ]) {
    if (!isFiniteNumber(raw[field])) return fail(`"${field}" is not a number`);
  }

  const sensor = raw.sensor;
  if (!isRecord(sensor)) return fail('the car has no sensor settings');
  for (const field of ['rayCount', 'raySpread', 'rayLength', 'rayOffset']) {
    if (!isFiniteNumber(sensor[field])) {
      return fail(`sensor "${field}" is not a number`);
    }
  }
  if (!Number.isInteger(sensor.rayCount) || (sensor.rayCount as number) < 0) {
    return fail('sensor "rayCount" must be a whole number, 0 or more');
  }
  if (
    sensor.stateAware !== undefined &&
    typeof sensor.stateAware !== 'boolean'
  ) {
    return fail('sensor "stateAware" must be true or false');
  }

  if (raw.hiddenLayers !== undefined) {
    const layers = raw.hiddenLayers;
    if (
      !isNumberList(layers) ||
      !layers.every((n) => Number.isInteger(n) && n > 0)
    ) {
      return fail('"hiddenLayers" must be a list of positive whole numbers');
    }
  }
  if (
    raw.physicsModel !== undefined &&
    !PHYSICS_MODELS.includes(raw.physicsModel)
  ) {
    return fail('"physicsModel" is not a known value');
  }
  if (raw.brain !== undefined && raw.brain !== null && !isBrain(raw.brain)) {
    return fail('the saved brain is malformed');
  }

  return { ok: true, value: raw as unknown as CarInfo };
}
