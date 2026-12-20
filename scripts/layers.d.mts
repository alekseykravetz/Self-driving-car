/** Types of scripts/layers.mjs, for the tests that import it. */
export const LAYER_NAMES: string[];
export const CLASSIFY: [RegExp, number][];
export const ALLOWED_UPWARD: Set<string>;
export const RESTRICTIONS: {
  from: RegExp;
  to: RegExp;
  why: string;
  valueOnly?: boolean;
}[];
export function layerOf(relPath: string): number;
export function importViolation(
  fromRel: string,
  toRel: string,
  typeOnly?: boolean,
): string | null;
