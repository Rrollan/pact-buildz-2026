import { expect } from '@playwright/test';
import { button, example, fits, loadFile, test } from './setup.ts';

test('preview changes the audience without sharing the draft or changing the saved data', async ({
  page,
  vault,
}) => {
  const writes: string[] = [];
  page.on('request', (r) => {
    if (r.method() !== 'GET') writes.push(r.url());
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${vault.url}/#seal`);
  await expect(page.locator('.deadline-edit')).not.toHaveAttribute('open');
  await expect(page.locator('.resume')).not.toHaveAttribute('open');
  await page.getByLabel('Price in USD').fill('275.19');
  await page.locator('.resume summary').click();
  await button(page, 'Add a private note').click();
  await page.getByLabel('Private note', { exact: true }).fill('Only I see this');
  await button(page, 'Continue').click();
  const author = page.getByRole('radio', { name: 'Author' });
  const reader = page.getByRole('radio', { name: 'Reader' });
  const preview = page.locator('.private-preview');
  await expect(author).toBeChecked();
  await expect(preview).toContainText('Only I see this');
  await author.press('ArrowLeft');
  await expect(reader).toBeChecked();
  await expect(reader).toBeFocused();
  await expect(preview).not.toContainText(/Only I see this|275|BTC/);
  await expect(preview.locator('.dates')).toContainText('UTC');
  await page.locator('.lang').click();
  await expect(page.getByRole('radio', { name: 'Читатель' })).toBeChecked();
  await expect(preview).not.toContainText(/275|Only I see this/);
  await fits(page);
  await page.getByRole('radio', { name: 'Читатель' }).press('ArrowRight');
  await expect(preview).toContainText('275,19');
  await expect(preview).toContainText('Only I see this');
  await expect(page.locator('.review .primary')).toHaveCount(1);
  expect(writes).toEqual([]);
});
test('guide selects one offline command and clears stale copy feedback', async ({ page, vault }) => {
  await page.goto(`${vault.url}/#guide`);
  const panel = page.locator('.replay');
  for (const [label, reveal, series] of [
    ['Original', 'reveal', 'series'],
    ['One-cent edit', 'changed', 'series'],
    ['Missing entry', 'reveal', 'truncated'],
  ]) {
    await button(page, label).click();
    await expect(button(page, label)).toHaveAttribute('aria-pressed', 'true');
    await expect(panel.locator('code')).toHaveText(
      `node cli/verify.ts --network testnet --manifest examples/manifest.json --pin "$PIN" --reveal examples/${reveal}.json --offline examples/receipt.json --ledger examples/${series}.json`,
    );
    await button(page, 'Copy command').click();
    await expect(panel.locator('[aria-live]')).toHaveText(/Copied|Select and copy/);
  }
});

test('imported forecasts show a short answer before the list and technical records', async ({
  page,
  vault,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${vault.url}/#verify`);
  await loadFile(page, 'Open author profile', example('manifest'));
  const profile = page.locator('.chosen summary');
  await profile.click();
  await page.locator('.chosen .hash').click();
  await expect(page.locator('.chosen')).toContainText(example('manifest').profile);
  await profile.click();
  await loadFile(page, 'Import snapshot', example('receipt'));
  await expect(button(page, 'Check saved files')).toHaveCount(0);
  await loadFile(page, 'Open forecast file', example('reveal'));
  await expect(button(page, 'Check saved files')).toBeInViewport({ ratio: 1 });
  await button(page, 'Check saved files').click();
  await expect(page.locator('.personal-result>p')).toContainText('saved receipt');
  await expect(page.locator('.series')).toBeHidden();
  await expect(page.locator('.personal-result .statement').first()).toContainText('100,000.00');
  await page.locator('.personal-result > details > summary').click();
  await expect(page.locator('.series')).toBeVisible();
  await fits(page);
});

test('the pact logo loads on narrow screens and returns from each illustrated step', async ({
  page,
  vault,
}) => {
  await page.setViewportSize({ width: 320, height: 700 });
  let resume = () => {};
  const gate = new Promise<void>((resolve) => {
    resume = resolve;
  });
  await page.route(
    '**/api/state',
    async (route) => {
      await gate;
      await route.continue();
    },
    { times: 1 },
  );
  try {
    await page.goto(vault.url);
    await expect(page.locator('.startup .wordmark')).toBeVisible();
    await fits(page);
  } finally {
    resume();
  }
  const brand = page.locator('button.brand');
  await expect(brand.locator('img')).toHaveCount(2);
  for (const part of ['img:first-child', '.wordmark']) {
    const image = brand.locator(part);
    await expect(image).toBeVisible();
    await expect
      .poll(() => image.evaluate((node: HTMLImageElement) => node.naturalWidth))
      .toBeGreaterThan(0);
  }
  for (const [i, route] of ['seal', 'ledger', 'verify'].entries()) {
    const step = page.locator('.choices .story button').nth(i);
    await step.click();
    await expect(page).toHaveURL(new RegExp(`#${route}$`));
    await fits(page);
    await brand.click();
    await expect(step).toBeVisible();
  }
});

test('public block check is opt-in, sends no files, and clears success on failure', async ({
  page,
  vault,
}) => {
  const receipt = example('receipt');
  let calls = 0;
  await page.route('**/api/example-blocks', (route) => {
    calls++;
    expect(route.request().postData()).toBe('null');
    return route.fulfill({
      status: calls === 1 ? 200 : 503,
      json: { tip: { ...receipt.tip, time: Math.floor(Date.now() / 1000) }, records: receipt.notes },
    });
  });
  await page.goto(`${vault.url}/#receipt/gap`);
  const panel = page.locator('.network-check');
  await panel.locator('summary').click();
  expect(calls).toBe(0);
  await panel.locator('button').click();
  await expect(panel).toContainText('Both transactions found');
  await expect(panel).toContainText('4762832');
  await panel.locator('button').click();
  await expect(panel).toContainText('could not confirm');
  await expect(panel).not.toContainText('Both transactions found');
  expect(calls).toBe(2);
});
