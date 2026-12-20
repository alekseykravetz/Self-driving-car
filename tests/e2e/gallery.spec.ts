import { test, expect, type Page } from '@playwright/test';
import { watch } from './pageProblems.js';

/**
 * The component gallery (`html/gallery.html`) mounts every UI element on its
 * own, from the same compiled modules the pages load. Visiting each exhibit
 * is the check that an element still constructs, renders and cleans up
 * outside the page it was written for.
 */

const GALLERY = '/html/gallery.html';

async function exhibitIds(page: Page): Promise<string[]> {
  return page
    .locator('#galleryNav a[data-exhibit]')
    .evaluateAll((links) =>
      links.map((link) => link.getAttribute('data-exhibit') ?? ''),
    );
}

/** The exhibit on the stage rendered something, and nothing is undefined. */
async function expectExhibitRendered(page: Page, id: string): Promise<void> {
  const stage = page.locator(`#galleryStage[data-exhibit="${id}"]`);
  await expect(stage, `stage shows ${id}`).toBeVisible();

  const state = await stage.evaluate((el) => {
    const tag = el.getAttribute('data-tag') ?? '';
    const subject = tag ? el.querySelector(tag) : el.firstElementChild;
    // An overlay's host has no box of its own; its content does.
    const boxes = subject
      ? [subject, ...subject.querySelectorAll('*')].map((node) =>
          node.getBoundingClientRect(),
        )
      : [];
    return {
      tag,
      found: subject !== null,
      rendered:
        subject !== null &&
        (subject.childElementCount > 0 || subject.shadowRoot !== null),
      area: Math.max(0, ...boxes.map((box) => box.width * box.height)),
      undefinedTags: [
        ...new Set(
          [...document.querySelectorAll(':not(:defined)')].map(
            (node) => node.localName,
          ),
        ),
      ],
      pageError: document.querySelector('.page-error') !== null,
    };
  });

  expect(state.found, `${id}: the exhibit is on the stage`).toBe(true);
  expect(state.rendered, `${id}: it rendered its content`).toBe(true);
  expect(state.area, `${id}: it takes up space`).toBeGreaterThan(0);
  expect(state.undefinedTags, `${id}: undefined custom elements`).toEqual([]);
  expect(state.pageError, `${id}: the page shows an error banner`).toBe(false);
}

test('the gallery lists its exhibits and opens the first', async ({ page }) => {
  const problems = watch(page);
  await page.goto(GALLERY, { waitUntil: 'load' });

  const ids = await exhibitIds(page);
  expect(ids.length).toBeGreaterThan(20);
  expect(new Set(ids).size, 'exhibit ids are unique').toBe(ids.length);
  await expectExhibitRendered(page, ids[0]);
  await expect(page.locator('#galleryNav a[aria-current="page"]')).toHaveCount(
    1,
  );

  expect(problems.failedRequests).toEqual([]);
  expect(problems.errors).toEqual([]);
});

test('every exhibit mounts on a fresh page', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto(GALLERY, { waitUntil: 'load' });
  const ids = await exhibitIds(page);

  for (const id of ids) {
    const problems = watch(page);
    await page.goto(`${GALLERY}?show=${id}`, { waitUntil: 'load' });
    await expectExhibitRendered(page, id);
    await expect(page.locator('#galleryTitle')).not.toBeEmpty();
    expect(problems.failedRequests, `${id}: failed requests`).toEqual([]);
    expect(problems.errors, `${id}: errors`).toEqual([]);
    page.removeAllListeners();
  }
});

test('switching exhibits in place replaces the previous one', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const problems = watch(page);
  await page.goto(GALLERY, { waitUntil: 'load' });
  const ids = await exhibitIds(page);

  // Forward through every exhibit, then back through them: each element is
  // connected, disconnected and connected again in one document.
  for (const id of [...ids, ...[...ids].reverse()]) {
    await page.locator(`#galleryNav a[data-exhibit="${id}"]`).click();
    await expectExhibitRendered(page, id);
    expect(new URL(page.url()).searchParams.get('show')).toBe(id);
  }

  await page.goBack();
  await expectExhibitRendered(page, ids[1]);

  expect(problems.failedRequests).toEqual([]);
  expect(problems.errors).toEqual([]);
});

test('an unknown exhibit falls back to the first one', async ({ page }) => {
  await page.goto(`${GALLERY}?show=no-such-thing`, { waitUntil: 'load' });
  const ids = await exhibitIds(page);
  await expectExhibitRendered(page, ids[0]);
});
