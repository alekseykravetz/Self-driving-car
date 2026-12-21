/** Types of scripts/css-layers.mjs, for the tests that import it. */
export const CSS_LAYERS: string[];
export const LAYER_ORDER: string;
export const ENTRY: string;
export function layerOfStylesheet(file: string): string | null;
export function topLevelItems(
  css: string,
): { prelude: string; body: string | null }[];
export function splitSelectorList(list: string): string[];
export function stylesheetLayerProblems(
  sources: Record<string, string>,
): string[];
export function pageStylesheetProblems(page: string, html: string): string[];
