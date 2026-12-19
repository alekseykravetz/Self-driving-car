import { showPageError } from './pageError.js';

/**
 * Runs a page's start-up and reports a failure on screen.
 *
 * Every page entry is `bootPage(async () => { ... })`. Without it a throw
 * during boot (a missing element, a refused fetch, a bad stored value) is an
 * unhandled rejection: a blank page and one console line.
 *
 * Returns a promise that resolves once start-up has finished or failed — it
 * never rejects, so the entry module needs no `catch` of its own.
 */
export async function bootPage(
  start: () => void | Promise<void>,
): Promise<void> {
  try {
    await start();
  } catch (error) {
    showPageError('This page could not start', error);
  }
}
