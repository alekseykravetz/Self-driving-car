import type { ParseResult } from '../../math/serialization.js';
import type { WorldFileInfo } from '../worldSchema.js';
import { parseWorldInfo } from '../worldSchema.js';

/**
 * Parse a .world file content string into a plain world info object.
 * Expects pure JSON `{...}`. Returns null if the content cannot be parsed or
 * is not a world (see `parseWorldInfo` in `ts/world/worldSchema.ts`).
 *
 * Defined as a top-level (global) function rather than a static class method so
 * that callers never reference it through the class name. TypeScript compiles an
 * in-class static self-reference into a shared global `_a` temp, which collides
 * across the classic (non-module) script files this project loads via <script>.
 */
export function parseWorldFileContent(content: string): object | null {
  const result = readWorldFile(content);
  if (result.ok) return result.value;
  console.error(`Error parsing world file: ${result.error}.`);
  return null;
}

/**
 * Parse AND validate a .world file's text. Unlike {@link parseWorldFileContent}
 * it says why a file was refused, so the UI can tell the user.
 */
export function readWorldFile(content: string): ParseResult<WorldFileInfo> {
  let raw: unknown;
  try {
    raw = JSON.parse(content.trim());
  } catch {
    return { ok: false, error: 'the file is not valid JSON' };
  }
  return parseWorldInfo(raw);
}

/**
 * Reusable world loader utility.
 * Handles file input, reading, and JSON extraction from .world files.
 * Binds to an existing `#loadWorldInput` element provided by the page markup
 * (static HTML in world.html, or the shared <world-setup> template).
 */
export class WorldLoader {
  #input: HTMLInputElement;
  #onLoad: (worldInfo: object) => void;

  /**
   * @param onLoad - Callback invoked with the parsed world JSON object.
   * @param inputId - ID of the existing file input element (default: "loadWorldInput").
   */
  constructor(onLoad: (worldInfo: object) => void, inputId = 'loadWorldInput') {
    this.#onLoad = onLoad;

    const input = document.getElementById(inputId) as HTMLInputElement | null;
    if (!input) {
      throw new Error(
        `WorldLoader: no element with id "${inputId}" found. ` +
          'Ensure the page provides the file input before constructing WorldLoader.',
      );
    }
    this.#input = input;
    this.#input.addEventListener('change', this.#handleFileChange.bind(this));
  }

  #handleFileChange(e: Event): void {
    const input = e.target as HTMLInputElement;
    const worldFile = input.files?.[0];

    if (!worldFile) {
      alert('No file selected');
      input.value = '';
      return;
    }

    const reader = new FileReader();
    reader.readAsText(worldFile);
    reader.onload = (event) => this.#onFileRead(event);
    reader.onerror = () => {
      alert(`Error reading file: ${reader.error}`);
      input.value = '';
    };
  }

  #onFileRead(e: ProgressEvent<FileReader>): void {
    if (!e.target?.result) {
      alert('Could not read file content');
      return;
    }
    const worldFileContent = e.target.result as string;

    const worldInfo = parseWorldFileContent(worldFileContent);
    if (!worldInfo) {
      alert(
        'Could not parse world data from the file. Ensure it contains a valid JSON object.',
      );
      this.#input.value = '';
      return;
    }

    this.#onLoad(worldInfo);
    this.#input.value = '';
  }

  /**
   * Parse a .world file content string into a plain world info object.
   * Delegates to the shared {@link parseWorldFileContent} helper.
   * Kept for backwards compatibility / discoverability on the class.
   */
  static parseWorldFile(content: string): object | null {
    return parseWorldFileContent(content);
  }
}
