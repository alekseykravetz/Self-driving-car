/** Types of scripts/sources.mjs, for the tests that import it. */
export function readTsSources(roots: string[]): Record<string, string>;

/** One other file as text, e.g. a stylesheet (repo-relative path). */
export function readSource(file: string): string;
