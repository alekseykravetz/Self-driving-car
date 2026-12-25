import { test, expect } from '@playwright/test';

/**
 * Real interaction flows for Human Backpropagation training. The page opens a
 * config modal on load; we start a car, then drive the actual keyboard/toggle
 * surfaces and assert the panel state the app updates in response.
 */
async function startSession(page: import('@playwright/test').Page) {
  await page.goto('/html/human-training.html');
  // A config modal blocks on load — start with the default car config.
  const startBtn = page.locator('#htcStartBtn');
  await startBtn.waitFor({ state: 'visible', timeout: 15000 });
  await startBtn.click();
  await page
    .locator('#htLearningState')
    .waitFor({ state: 'visible', timeout: 10000 });
}

test.describe('Human training interaction flows', () => {
  test('the L key toggles online learning on and off', async ({ page }) => {
    await startSession(page);
    const state = page.locator('#htLearningState');

    // Learning is ON by default.
    await expect(state).toHaveText('LEARNING');

    await page.keyboard.press('l');
    await expect(state).toHaveText('PAUSED');

    await page.keyboard.press('l');
    await expect(state).toHaveText('LEARNING');
  });

  test('enabling autopilot shows the banner without changing learning state', async ({
    page,
  }) => {
    await startSession(page);
    const banner = page.locator('#htAutopilotBanner');
    const state = page.locator('#htLearningState');

    await expect(banner).toBeHidden();
    await expect(state).toHaveText('LEARNING');

    await page.keyboard.press('p');
    await expect(banner).toBeVisible();
    // Autopilot no longer pauses learning — DAgger corrections still train the
    // brain, so the L-driven learning state is unchanged.
    await expect(state).toHaveText('LEARNING');

    await page.keyboard.press('p');
    await expect(banner).toBeHidden();
    await expect(state).toHaveText('LEARNING');
  });

  test('driving forward increases the reported speed', async ({ page }) => {
    const fatalErrors: string[] = [];
    page.on('pageerror', (err) => fatalErrors.push(err.message));

    await startSession(page);
    const speed = page.locator('#htSpeed');
    await expect(speed).toHaveText('0.0 km/h');

    // Hold the accelerator for a moment — the car should pick up speed.
    await page.keyboard.down('ArrowUp');
    await expect
      .poll(
        async () =>
          parseFloat(
            (await speed.textContent())?.replace(/[^\d.]/g, '') || '0',
          ),
        {
          timeout: 8000,
        },
      )
      .toBeGreaterThan(0);
    await page.keyboard.up('ArrowUp');

    expect(fatalErrors).toEqual([]);
  });

  test('show, it drives, correct: one lesson', async ({ page }) => {
    await startSession(page);
    const current = page.locator('.ht-step[aria-current="step"]');
    const banner = page.locator('#htAutopilotBanner');
    await expect(current).toHaveAttribute('data-step', 'show');

    // Half a minute of driving, stepped at once instead of waited for.
    await page.keyboard.down('ArrowUp');
    await page.evaluate(() => {
      const sim = (window as unknown as { __sim: { update(): void } }).__sim;
      for (let i = 0; i < 2400; i++) sim.update();
    });
    await expect(banner, 'the car takes the wheel').toBeVisible();
    await expect(current).toHaveAttribute('data-step', 'correct');

    await page.keyboard.up('ArrowUp');
    await expect(current).toHaveAttribute('data-step', 'drive');
    await page.keyboard.down('ArrowLeft');
    await expect(current).toHaveAttribute('data-step', 'correct');
    await page.keyboard.up('ArrowLeft');
    await expect(current).toHaveAttribute('data-step', 'drive');

    await page.locator('#htHandOver').click();
    await expect(banner).toBeHidden();
    await expect(current).toHaveAttribute('data-step', 'show');
    // The arrow keys work right after a click on the button.
    await page.keyboard.press('p');
    await expect(banner).toBeVisible();
  });

  test('a saved brain drives as soon as the page opens again', async ({
    page,
  }) => {
    await startSession(page);
    await page.locator('#htSave').click();
    await startSession(page);
    await expect(page.locator('#htStatus')).toContainText('loaded from save');
    await expect(page.locator('#htAutopilotBanner')).toBeVisible();
  });
});
