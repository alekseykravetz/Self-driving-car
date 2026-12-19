import type { CarInfo } from '../car.js';
import { parseCarInfo } from '../carSchema.js';
import type { ParseResult } from '../../math/serialization.js';

/**
 * Parse a .car file content string into a CarInfo object.
 * Expects pure JSON `{...}`. Returns null if the content cannot be parsed or
 * is not a car (see `parseCarInfo` in `ts/car/carSchema.ts`).
 *
 * Defined as a top-level (global) function rather than a static class method so
 * that callers never reference it through the class name. TypeScript compiles an
 * in-class static self-reference into a shared global `_a` temp, which collides
 * across the classic (non-module) script files this project loads via <script>.
 */
export function parseCarFileContent(content: string): CarInfo | null {
  const result = readCarFile(content);
  if (result.ok) return result.value;
  console.error(`Error parsing car file: ${result.error}.`);
  return null;
}

/**
 * Parse AND validate a .car file's text. Unlike {@link parseCarFileContent}
 * it says why a file was refused, so the UI can tell the user.
 */
export function readCarFile(content: string): ParseResult<CarInfo> {
  let raw: unknown;
  try {
    raw = JSON.parse(content.trim());
  } catch {
    return { ok: false, error: 'the file is not valid JSON' };
  }
  return parseCarInfo(raw);
}

/**
 * Normalize the stateAware field — old files may omit it, default to false.
 */
function normalizeStateAware(info: CarInfo): boolean {
  return info.sensor.stateAware ?? false;
}

/**
 * Compare two CarInfo objects by their physical parameters (excluding brain).
 * Returns true if all params match.
 *
 * Top-level (global) function — see {@link parseCarFileContent} for the rationale.
 */
export function compareCarInfoParams(a: CarInfo, b: CarInfo): boolean {
  const aHidden = a.hiddenLayers ?? [6];
  const bHidden = b.hiddenLayers ?? [6];
  // raySpread is a radian float (e.g. Math.PI / 2 = 1.5707963…). Different save
  // points may store it at different precisions (the UI default is "1.57"), so
  // compare it with a small tolerance instead of strict equality.
  const RAY_SPREAD_EPSILON = 1e-2;
  return (
    a.maxSpeed === b.maxSpeed &&
    a.acceleration === b.acceleration &&
    a.friction === b.friction &&
    a.width === b.width &&
    a.height === b.height &&
    aHidden.length === bHidden.length &&
    aHidden.every((v, i) => v === bHidden[i]) &&
    a.sensor.rayCount === b.sensor.rayCount &&
    a.sensor.rayLength === b.sensor.rayLength &&
    Math.abs(a.sensor.raySpread - b.sensor.raySpread) <= RAY_SPREAD_EPSILON &&
    a.sensor.rayOffset === b.sensor.rayOffset &&
    normalizeStateAware(a) === normalizeStateAware(b)
  );
}

/**
 * Reusable car loader utility.
 * Handles file input, reading, and parsing of one or multiple pure-JSON .car files.
 */
export class CarLoader {
  #input: HTMLInputElement;
  #onLoad: (cars: CarInfo[]) => void;

  /**
   * @param onLoad - Callback invoked with an array of parsed CarInfo objects.
   * @param inputId - ID of an existing file input element (default: "loadCarInput").
   *                  If the element doesn't exist, one will be created.
   */
  constructor(onLoad: (cars: CarInfo[]) => void, inputId = 'loadCarInput') {
    this.#onLoad = onLoad;

    let input = document.getElementById(inputId) as HTMLInputElement | null;
    if (!input) {
      input = this.#createInput(inputId);
    }
    this.#input = input;
    this.#input.multiple = true;
    this.#input.addEventListener('change', this.#handleFilesChange.bind(this));
  }

  #createInput(inputId: string): HTMLInputElement {
    const input = document.createElement('input');
    input.type = 'file';
    input.id = inputId;
    input.accept = '.car,.json';
    input.multiple = true;
    input.style.display = 'none';
    document.body.appendChild(input);
    return input;
  }

  #handleFilesChange(e: Event): void {
    const input = e.target as HTMLInputElement;
    const files = input.files;

    if (!files || files.length === 0) {
      input.value = '';
      return;
    }

    const fileArray = Array.from(files);
    const results: CarInfo[] = [];
    let completed = 0;

    for (const file of fileArray) {
      const reader = new FileReader();
      reader.onload = (event) => {
        completed++;
        if (event.target?.result) {
          const content = event.target.result as string;
          const carInfo = parseCarFileContent(content);
          if (carInfo) {
            results.push(carInfo);
          } else {
            console.warn(`Failed to parse car file: ${file.name}`);
          }
        }
        if (completed === fileArray.length) {
          input.value = '';
          if (results.length > 0) {
            this.#onLoad(results);
          } else {
            alert('No valid car files could be parsed.');
          }
        }
      };
      reader.onerror = () => {
        completed++;
        console.error(`Error reading file: ${file.name}`);
        if (completed === fileArray.length) {
          input.value = '';
          if (results.length > 0) {
            this.#onLoad(results);
          }
        }
      };
      reader.readAsText(file);
    }
  }

  /**
   * Parse a .car file content string into a CarInfo object.
   * Delegates to the shared {@link parseCarFileContent} helper.
   * Kept for backwards compatibility / discoverability on the class.
   */
  static parseCarFile(content: string): CarInfo | null {
    return parseCarFileContent(content);
  }

  /**
   * Compare two CarInfo objects by their physical parameters (excluding brain).
   * Delegates to the shared {@link compareCarInfoParams} helper.
   */
  static compareCarParams(a: CarInfo, b: CarInfo): boolean {
    return compareCarInfoParams(a, b);
  }

  /**
   * Check if all CarInfo objects in an array have the same physical parameters.
   */
  static allParamsMatch(cars: CarInfo[]): boolean {
    if (cars.length <= 1) return true;
    for (let i = 1; i < cars.length; i++) {
      if (!compareCarInfoParams(cars[0], cars[i])) return false;
    }
    return true;
  }
}
