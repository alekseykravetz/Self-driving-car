import { defineConfig } from '@playwright/test';

/**
 * Blocking browser tests: does every page boot, and do the core flows work?
 * No screenshots here — pixel comparisons live in tests/visual/ (advisory in
 * CI because font rendering differs across platforms). These must pass.
 *
 * There is no bundler, so "it compiles" does not mean "it loads": a wrong
 * import path, a missing `customElements.define` side-effect import or a
 * renamed file only fails in a real browser. This suite is that check.
 */
export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: [
    ['list'],
    ['html', { outputFolder: '../../playwright-report/e2e', open: 'never' }],
  ],
  use: {
    baseURL: 'http://localhost:9090',
    viewport: { width: 1280, height: 720 },
    actionTimeout: 10000,
    screenshot: 'only-on-failure',
    // PW_CHANNEL=chrome (or msedge) runs against the installed browser, so a
    // local run needs no `playwright install` download. CI leaves it unset.
    channel: process.env.PW_CHANNEL || undefined,
  },
  webServer: {
    command: 'npx serve -p 9090',
    url: 'http://localhost:9090',
    reuseExistingServer: !process.env.CI,
    timeout: 30000,
    cwd: '../../',
  },
});
