import { AxeBuilder } from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { button, fits, loadFile, navigate, save, tabKey, test, viewports } from './setup.ts';

async function accessible(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    );
  });
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    results.violations.map((v) => [v.id, v.nodes.map((n) => [n.target, n.failureSummary])]),
  ).toEqual([]);
}
for (const [width, height] of viewports) {
  test(`Seal, review, receipt and profile fit ${width}×${height} without motion`, async ({
    page,
    vault,
  }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`${vault.url}/#seal`);
    const prepare = button(page, 'Continue');
    await expect(prepare).toBeVisible();
    await fits(page);
    await expect(prepare).toBeInViewport({ ratio: 0.95 });
    await expect(page.locator('.compose .paper[data-stage="draft"]')).toBeVisible();
    await expect(page.getByTestId('wax')).toHaveCount(0);
    await prepare.click();
    await expect(button(page, 'Save recovery file')).toBeVisible();
    await fits(page);
    await expect(page.locator('.review .paper[data-stage="folded"]')).toBeVisible();
    await expect(page.getByTestId('wax')).toHaveCount(0);
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
    const original = await save(page, 'Save recovery file');
    await loadFile(page, 'Reopen saved file', original);
    await button(page, 'Save forecast').click();
    await expect(page.getByRole('dialog')).toContainText('Saved on this device');
    await fits(page);
    await expect(page.locator('dialog .paper[data-stage="sealed"][data-practice="true"]')).toBeVisible();
    await expect(page.locator('dialog [data-testid="wax"]')).toBeVisible();
    await page.locator('dialog .record-receipt summary').click();
    await page.locator('dialog .hash').first().click();
    await fits(page);
    await button(page, 'Close dialog').click();
    await fits(page);
    await button(page, 'Profile and network').click();
    await expect(page.getByRole('dialog')).toContainText('Profile details and files');
    await fits(page);
    await page.keyboard.press('Escape');
    await navigate(page, 'Verify');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Check a forecast');
    await fits(page);
  });
}

test('keyboard entry, focus, modal return and WCAG checks on all three pages', async ({
  page,
  vault,
  browserName,
}) => {
  await page.goto(`${vault.url}/#seal`);
  await expect(button(page, 'Continue')).toBeVisible();
  await page.keyboard.press(tabKey(browserName));
  await expect(button(page, 'Skip to content')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('main')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Asset', { exact: true })).toBeFocused();
  expect(await page.locator('.asset').evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('solid');
  await accessible(page);
  await button(page, 'How it works').first().focus();
  await page.keyboard.press('Enter');
  await expect(button(page, 'Close dialog')).toBeFocused();
  await accessible(page);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(button(page, 'How it works').first()).toBeFocused();
  await button(page, 'Continue').click();
  await accessible(page);
  await button(page, 'Ledger').click();
  await expect(page.locator('.ledger h2')).toContainText('No records yet');
  await accessible(page);
  await navigate(page, 'Verify');
  await accessible(page);
  await button(page, 'Check example').click();
  await expect(page.locator('.second-record')).toContainText('№ 0002');
  await accessible(page);
  await page.locator('.return').click();
  await page.locator('.publication').click();
  await button(page, 'Compare the records myself').click();
  await expect(page.locator('.series-result')).toBeEmpty();
  await accessible(page);
  await button(page, 'Compare list').click();
  await accessible(page);
  await page.locator('.price-toggle').click();
  await expect(page.locator('.decision')).toContainText('amounts match');
  await accessible(page);
  await button(page, 'Change copy by 1 cent').click();
  await expect(page.locator('.series-result')).toContainText('omits');
  await accessible(page);
  await button(page, 'Verify independently').click();
  await expect(page.locator('.guide')).toBeVisible();
  await accessible(page);
});
test('local validation rejects ambiguous prices and past or missing UTC inputs without posting', async ({
  page,
  vault,
}) => {
  const posted: string[] = [];
  page.on('request', (req) => {
    if (req.method() === 'POST') posted.push(req.url());
  });
  await page.goto(`${vault.url}/#seal`);
  for (const value of ['', '0', '-1', '+20', '1.001', '1e10', 'NaN', '1,200', '0.00']) {
    await page.getByLabel('Price in USD').fill(value);
    await button(page, 'Continue').click();
    await expect(page.getByRole('alert')).toBeVisible();
  }
  await page.getByLabel('Price in USD').fill('150.00');
  await page.locator('.deadline-edit summary').click();
  for (const date of ['2001-01-01', '']) {
    await page.getByLabel('Observation date in UTC').fill(date);
    await button(page, 'Continue').click();
    await expect(page.getByRole('alert')).toBeVisible();
  }
  expect(posted).toHaveLength(0);
});

test('offline banner blocks sealing, reconnect restores the draft', async ({ page, vault }) => {
  await page.goto(`${vault.url}/#seal`);
  await page.getByLabel('Price in USD').fill('82.15');
  await page.context().setOffline(true);
  await expect(page.getByRole('alert')).toContainText(/Connection lost|Cannot reach/);
  await expect(button(page, 'Continue')).toBeDisabled();
  await page.context().setOffline(false);
  await expect(button(page, 'Continue')).toBeEnabled();
  await expect(page.getByLabel('Price in USD')).toHaveValue('82.15');
});

test('lost acknowledgement after a successful write reconciles once on the next read', async ({
  page,
  vault,
}) => {
  let writes = 0;
  await page.route('**/api/seal', async (route) => {
    writes++;
    const accepted = await route.fetch();
    expect(accepted.status()).toBe(200);
    await route.abort('connectionreset');
  });
  await page.goto(`${vault.url}/#seal`);
  await button(page, 'Continue').click();
  const file = await save(page, 'Save recovery file');
  await loadFile(page, 'Reopen saved file', file);
  await button(page, 'Save forecast').click();
  await expect(page.getByRole('dialog')).toContainText('Saved on this device');
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(page.locator('.item')).toHaveCount(1);
  expect(writes).toBe(1);
  expect((await vault.service.snapshot()).scan?.notes.length).toBe(1);
});

test('a new draft has fresh randomness even when all the entered fields stay the same', async ({
  page,
  vault,
}) => {
  await page.goto(`${vault.url}/#seal`);
  await button(page, 'Continue').click();
  const first = await save(page, 'Save recovery file');
  await button(page, 'Edit prediction').click();
  await button(page, 'Continue').click();
  const second = await save(page, 'Save recovery file');
  expect(first.salt === second.salt).toBe(false);
  expect({ ...first, salt: undefined }).toEqual({ ...second, salt: undefined });
  await loadFile(page, 'Reopen saved file', first);
  await expect(button(page, 'Save forecast')).toHaveCount(0);
  await expect(page.getByRole('alert')).toContainText('does not match');
});

test('foreign or invalid files cannot be used for verification', async ({ page, vault }) => {
  await page.goto(`${vault.url}/#verify`);
  await loadFile(page, 'Open forecast file', { totally: 'unrelated' });
  await expect(button(page, 'Check forecast')).toHaveCount(0);
  await expect(page.getByRole('alert')).toContainText('Unexpected file format');
  await loadFile(page, 'Open author profile', { oversize: 'x'.repeat(20000) });
  await expect(page.locator('.file-set > div').first().getByRole('alert')).toContainText('too large');
  const { manifest } = await vault.service.snapshot();
  await loadFile(page, 'Open author profile', { ...manifest, authorKey: 'f'.repeat(64) });
  await expect(page.locator('.file-set > div').first().getByRole('alert')).toContainText(
    'fingerprint mismatch',
  );
});
