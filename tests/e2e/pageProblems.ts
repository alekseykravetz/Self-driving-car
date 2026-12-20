import type { Page } from '@playwright/test';

/** What went wrong while a page ran: thrown errors and failed requests. */
export interface Problems {
  errors: string[];
  failedRequests: string[];
}

/** Start recording the problems of `page`. Call before `page.goto`. */
export function watch(page: Page): Problems {
  const problems: Problems = { errors: [], failedRequests: [] };
  const sameOrigin = (url: string): boolean =>
    url.startsWith('http://localhost:9090');

  page.on('pageerror', (err) =>
    problems.errors.push(`uncaught: ${err.message}`),
  );
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    // A blocked web-font CDN must not fail the suite; our own files must.
    const from = msg.location().url;
    if (from && !sameOrigin(from)) return;
    problems.errors.push(`console.error: ${msg.text()}`);
  });
  page.on('requestfailed', (req) => {
    if (sameOrigin(req.url())) {
      problems.failedRequests.push(
        `${req.url()} (${req.failure()?.errorText})`,
      );
    }
  });
  page.on('response', (res) => {
    if (sameOrigin(res.url()) && res.status() >= 400) {
      problems.failedRequests.push(`${res.url()} (HTTP ${res.status()})`);
    }
  });
  return problems;
}
