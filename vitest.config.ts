import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Vite cache directory (Vitest 4: replaces test.cache.dir)
  cacheDir: 'node_modules/.vitest',

  test: {
    include: ['tests/**/*.test.ts'],
    exclude: ['tests/visual/**', 'tests/e2e/**', 'node_modules/**'],
    pool: 'forks',
    coverage: {
      provider: 'v8',
      // Measure every source module, including ones no test imports — without
      // `include`, untested files are silently left out of the percentage.
      include: ['ts/**/*.ts'],
      exclude: ['ts/**/*.d.ts'],
      // Floors, re-measured on 2026-12-20 over ALL of ts/ (70.8 / 61.3 /
      // 70.5 / 71.3). Raise them when coverage rises; never lower them.
      // One correction, same day: statements and functions were set to 71 on
      // a measurement (72.2 / 72.3) inflated by tests that globbed ts/ sources
      // with `?raw`, which hid untested files from the report. Those tests now
      // read sources with scripts/sources.mjs and lint forbids the glob.
      thresholds: {
        statements: 70,
        branches: 61,
        functions: 70,
        lines: 71,
      },
    },
  },
});
