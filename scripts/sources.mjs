// Reads TypeScript sources as text, for the tests that check a rule by
// reading code (who imports a module, which tags are registered, …).
//
// A test must not get that text with Vite's `import.meta.glob(…, '?raw')`: the
// coverage provider then treats every file it globbed as loaded, and a file
// no test really runs drops out of the report instead of counting as 0 % — the
// total rises without one more line being covered.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function walk(rel, out) {
  const abs = join(ROOT, rel);
  if (statSync(abs).isDirectory()) {
    for (const name of readdirSync(abs).sort()) walk(`${rel}/${name}`, out);
  } else if (rel.endsWith('.ts') && !rel.endsWith('.d.ts')) {
    out[rel] = readFileSync(abs, 'utf8');
  }
}

/**
 * The `.ts` files under each root (a directory or one file, repo-relative,
 * forward slashes — e.g. `ts/ui`, `ts/car/car.ts`), as `{ path: text }`.
 */
export function readTsSources(roots) {
  const out = {};
  for (const root of roots) walk(root.replace(/\/+$/, ''), out);
  return out;
}

/** One other file as text, e.g. a stylesheet (repo-relative path). */
export function readSource(file) {
  return readFileSync(join(ROOT, file), 'utf8');
}
