import { ATOM_EXHIBITS } from './atomExhibits.js';
import { ELEMENT_EXHIBITS } from './elementExhibits.js';
import type { Exhibit } from './exhibit.js';
import { ICON_EXHIBITS } from './iconExhibits.js';
import { TOKEN_EXHIBIT } from './tokenExhibit.js';

/** Everything the gallery shows, in list order. */
export const EXHIBITS: readonly Exhibit[] = [
  TOKEN_EXHIBIT,
  ...ICON_EXHIBITS,
  ...ATOM_EXHIBITS,
  ...ELEMENT_EXHIBITS,
];
