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
      // Floors, re-measured on 2026-12-19 over ALL of ts/ (57.2 / 46.8 /
      // 55.5 / 57.5). Raise them when coverage rises; never lower them.
      thresholds: {
        statements: 56,
        branches: 46,
        functions: 55,
        lines: 56,
      },
    },
  },
});
