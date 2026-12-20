/// <reference types="vite/client" />
/**
 * Simulation randomness is injected (AGENTS.md): the code that creates and
 * evolves brains, spawns training traffic and places trees draws from a
 * `RandomSource` parameter that DEFAULTS to `Math.random` — so a seeded run
 * is repeatable. A bare `Math.random()` call in those files would silently
 * escape the seed; this test finds one by reading the sources.
 */
import { describe, expect, it } from 'vitest';

/** The seeded modules, as source text keyed by path. */
const SOURCES = import.meta.glob<string>(
  [
    '../../../ts/neural-network/**/*.ts',
    '../../../ts/car/brain/**/*.ts',
    '../../../ts/car/car.ts',
    '../../../ts/simulation/genetics/**/*.ts',
    '../../../ts/simulator/training/**/*.ts',
    '../../../ts/world/generation/**/*.ts',
  ],
  { query: '?raw', import: 'default', eager: true },
);

/** Source text without comments, so prose may mention the call. */
function code(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

describe('simulation randomness is injected', () => {
  const files = Object.keys(SOURCES);

  it('covers the seeded modules (test precondition)', () => {
    expect(files.length).toBeGreaterThan(20);
    for (const name of ['network.ts', 'car.ts', 'treeGenerator.ts']) {
      expect(files.some((file) => file.endsWith(`/${name}`))).toBe(true);
    }
  });

  it('no seeded module calls Math.random() directly', () => {
    const offenders = files.filter((file) =>
      /Math\.random\s*\(/.test(code(SOURCES[file])),
    );
    expect(offenders).toEqual([]);
  });

  it('the random source still defaults to Math.random', () => {
    const network = files.find((file) => file.endsWith('/network.ts'))!;
    expect(code(SOURCES[network])).toMatch(/rng[^=]*= Math\.random\b/);
  });
});
