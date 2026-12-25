/**
 * Display-language preference for street-name signage.
 *
 * OSM ways carry names in several languages (`name`, `name:en`, `name:he`,
 * `name:ar`, `name:ru`). This module holds the user's chosen display language
 * as a module-level singleton, persisted to `localStorage`. `roadSignage.ts`
 * reads it when resolving each street's display name; the signage cache key in
 * `worldSignageRenderer.ts` folds it so a language change invalidates the cache.
 */

import type { SegmentRoadMetadata } from '../math/primitives/segment.js';
import { LS_KEYS, readString, writeString } from '../storage/localStore.js';

export type SignageLanguage = 'native' | 'en' | 'he' | 'ar' | 'ru';

const VALID: readonly SignageLanguage[] = ['native', 'en', 'he', 'ar', 'ru'];

function isValid(v: string | null): v is SignageLanguage {
  return v !== null && (VALID as readonly string[]).includes(v);
}

let current: SignageLanguage = load();

function load(): SignageLanguage {
  const stored = readString(LS_KEYS.signageLanguage);
  return isValid(stored) ? stored : 'native';
}

/** The current signage display language (default `native`). */
export function getSignageLanguage(): SignageLanguage {
  return current;
}

/** Set and persist the signage display language. */
export function setSignageLanguage(lang: SignageLanguage): void {
  current = lang;
  // A display preference: losing it when storage is unavailable is harmless.
  writeString(LS_KEYS.signageLanguage, lang);
}

const NAME_FIELD = {
  native: 'name',
  en: 'nameEn',
  he: 'nameHe',
  ar: 'nameAr',
  ru: 'nameRu',
} as const satisfies Record<SignageLanguage, keyof SegmentRoadMetadata>;

/** The name of a road as its signs show it, or in any language it has. */
export function streetNameOf(road: SegmentRoadMetadata): string | undefined {
  const fields = [NAME_FIELD[current], ...Object.values(NAME_FIELD)];
  return fields.map((field) => road[field]).find((name) => name);
}
