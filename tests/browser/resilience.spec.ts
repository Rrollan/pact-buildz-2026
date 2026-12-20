import { expect } from '@playwright/test';
import { canonical } from '../../src/core/format.ts';
import { button, example, fits, loadFile, navigate, save, test } from './setup.ts';

test.describe('small touch displays', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 }, locale: 'ru-RU' });
  test('switch locales, navigate and resume a private draft without changing the bytes', async ({
    page,
    vault,
  }) => {
    const posted: string[] = [];
    page.on('request', (req) => {
      if (req.method() !== 'GET') posted.push(req.url());
    });
    await page.goto(`${vault.url}/#seal`);
    const price = page.locator('[inputmode="decimal"]');
    await expect(price).toBeVisible();
    await price.tap();
    await price.fill('156,23');
    await page.locator('.deadline-edit summary').tap();
    await page.getByLabel('Дата наблюдения в UTC').fill('2032-09-30');
    await page.getByLabel('Время наблюдения в UTC').fill('22:31');
    await expect(page.locator('.time-tools')).toContainText('03:31');
    await page.locator('.resume summary').tap();
    await button(page, 'Добавить заметку').tap();
    const note = 'ф'.repeat(120);
    await page.getByLabel('Личная заметка', { exact: true }).fill(`${note}x`);
    await expect(page.getByLabel('Личная заметка', { exact: true })).toHaveValue(note);
    await page.locator('.lang').tap();
    await expect(price).toHaveValue('156.23');
    await navigate(page, 'Ledger');
    await navigate(page, 'Create');
    await expect(price).toHaveValue('156.23');
    await button(page, 'Continue').tap();
    await expect(page.locator('.review')).toContainText('156.23');
    await expect(page.locator('.review .paper')).not.toContainText('156.23');
    await expect(page.locator('.review .boundaries')).toContainText('Stays with you');
    await fits(page);
    const original = await save(page, 'Save recovery file');
    expect(original.deadline).toBe('2032-09-30T22:31:00Z');
    expect(original.comment).toBe(note);
    expect(original.cents).toBe('15623');
    await page.locator('.lang').tap();
    await expect(page.locator('.review')).toContainText('156,23');
    await expect(page.locator('.review .paper')).not.toContainText('156,23');
    const second = await save(page, 'Скачать ещё раз');
    expect(canonical(second)).toBe(canonical(original));
    await loadFile(page, 'Выбрать файл', second);
    await expect(button(page, 'Сохранить прогноз')).toBeEnabled();
    await page.locator('.lang').tap();
    await expect(button(page, 'Save forecast')).toBeEnabled();
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(price).not.toHaveValue('156.23');
    await page.locator('.resume summary').click();
    await loadFile(page, 'Resume from recovery file', { ...original, number: '2' });
    await expect(page.getByRole('alert')).toContainText('no longer next');
    await loadFile(page, 'Resume from recovery file', original);
    await expect(button(page, 'Save forecast')).toHaveCount(0);
    expect(await save(page, 'Save again')).toEqual(original);
    await loadFile(page, 'Reopen saved file', original);
    await expect(button(page, 'Save forecast')).toBeEnabled();
    expect(posted).toEqual([]);
    expect(await page.evaluate(() => [Object.keys(localStorage), sessionStorage.length])).toEqual([
      ['pv-language'],
      0,
    ]);
  });
  test('200% text keeps the comparison, reset and file tools usable', async ({ page, vault }) => {
    await page.goto(`${vault.url}/#receipt`);
    await expect(page.locator('.compare-action')).toBeVisible();
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '200%';
    });
    await fits(page);
    await page.locator('.compare-action').tap();
    await page.locator('.price-toggle').tap();
    await expect(page.locator('.local-value')).toBeVisible();
    await page.locator('.experiment').tap();
    await expect(page.locator('.digit.changed')).toHaveText('1');
    await fits(page);
    await page.locator('.series-tools summary').tap();
    await page.locator('.technical summary').tap();
    await fits(page);
    await page.locator('.experiment').tap();
    await expect(page.locator('.local-value')).toContainText('000,00');
    await navigate(page, 'Создать');
    await expect(page.locator('.compose')).toBeVisible();
    await fits(page);
  });
});

test('clipboard denial keeps commands readable and exports only the separately signed recipient', async ({
  page,
  vault,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async () => {
          throw new Error('Denied');
        },
      },
    });
  });
  const traffic: string[] = [];
  page.on('request', (r) => {
    if (!r.url().startsWith(vault.url) && !r.url().startsWith('blob:')) traffic.push(r.url());
  });
  await page.goto(`${vault.url}/#receipt`);
  await page.locator('.zingo summary').click();
  await expect(page.locator('.zingo')).toContainText('has not proved control');
  await button(page, 'Copy data link').click();
  await expect(page.locator('.zingo [role="status"]')).toContainText('Clipboard unavailable');
  const good = await save(page, 'Save Zingo request');
  const bad = await save(page, 'Save a tampered request for testing');
  expect(good).toEqual(example('support'));
  expect(bad).toEqual({ ...good, binding: { ...good.binding, address: good.manifest.address } });
  expect(JSON.stringify(good)).not.toContain(example('reveal').salt);
  await button(page, 'Compare list').click();
  await page.locator('.price-toggle').click();
  await button(page, 'Change copy by 1 cent').click();
  await expect(page.locator('.zingo')).toContainText('Restore');
  await expect(button(page, 'Save Zingo request')).toHaveCount(0);
  await page.locator('.technical summary').click();
  await button(page, 'Copy profile fingerprint').click();
  await expect(page.locator('.technical')).toContainText('Select text');
  await button(page, 'Verify independently').click();
  await button(page, 'Copy command').first().click();
  await expect(page.locator('.command').first()).toContainText('Select and copy');
  await expect(page.locator('.guide')).toContainText('trusted channel');
  await expect(page.locator('.guide')).toContainText('--pin "$PIN"');
  expect(traffic).toEqual([]);
});

test('a snapshot can be inspected and exported without supplying any disclosure', async ({
  page,
  vault,
}) => {
  await page.goto(`${vault.url}/#verify`);
  await loadFile(page, 'Open author profile', example('manifest'));
  const scan = example('receipt');
  const extra = {
    ...scan,
    disclosures: { 1: example('reveal') },
    notes: [...scan.notes, { ...scan.notes[0], memo: 'private' }],
  };
  await loadFile(page, 'Import snapshot', extra);
  await expect(button(page, 'Check saved files')).toHaveCount(0);
  await button(page, 'Browse snapshot without disclosures').click();
  await expect(page.locator('.row-status')).toHaveText([
    'No disclosure file received',
    'No disclosure file received',
  ]);
  await page.locator('.seq-row').last().click();
  await expect(page.locator('.seq-detail')).toContainText('in the available data');
  expect(await save(page, 'Save public receipt')).toEqual(scan);
  await button(page, 'Review inputs').click();
  await loadFile(page, 'Open forecast file', { ...example('reveal'), currency: 'EUR' });
  await expect(page.getByRole('alert')).toContainText('currency');
  await loadFile(page, 'Open forecast file', { ...example('reveal'), profile: 'a'.repeat(64) });
  await expect(page.getByRole('alert')).toContainText('Wrong profile');
  await expect(button(page, 'Snapshot loaded')).toBeVisible();
  await expect(button(page, 'Check saved files')).toHaveCount(0);
  await loadFile(page, 'File loaded', example('reveal'));
  await button(page, 'Check saved files').click();
  await expect(page.locator('.fact.limited')).toHaveCount(3);
});

test('offline local experiments work on loaded data and a failed example fetch never shows success', async ({
  page,
  vault,
}) => {
  await page.goto(`${vault.url}/#receipt`);
  await button(page, 'Compare list').click();
  await page.locator('.price-toggle').click();
  await expect(button(page, 'Change copy by 1 cent')).toBeEnabled();
  await page.context().setOffline(true);
  await expect(page.getByRole('alert')).toBeVisible();
  await button(page, 'Change copy by 1 cent').click();
  await expect(page.locator('.decision')).toContainText('amount in the copy differs');
  await button(page, 'Restore original').click();
  await expect(page.locator('.decision')).toContainText('amounts match');
  await expect(page.locator('.fact.limited')).toHaveCount(3);
  await page.context().setOffline(false);
  await page.route('**/examples/**', (r) => r.abort());
  await page.reload();
  await expect(page.locator('.startup [role="alert"]')).toBeVisible();
  await expect(page.locator('.decision')).toHaveCount(0);
  await page.unroute('**/examples/**');
  await button(page, 'Retry').click();
  await expect(page.locator('.series-result')).toBeEmpty();
  await button(page, 'Compare list').click();
  await page.locator('.price-toggle').click();
  await expect(page.locator('.decision')).toContainText('amounts match');
});

test('a disappearing tail in a partial refresh removes the old live verdict, including for #1', async ({
  page,
  vault,
}) => {
  const scan = example('receipt');
  scan.tip.time = Math.floor(Date.now() / 1000);
  const state = {
    mode: 'watch',
    payment: 'none',
    manifest: example('manifest'),
    scan,
    pending: [],
    disclosures: {},
    warning: null,
  };
  await page.route('**/api/*', (route) =>
    route.fulfill({ json: state, headers: { 'X-PV-Session': 'mock' } }),
  );
  await page.goto(`${vault.url}/#verify`);
  await loadFile(page, 'Open forecast file', example('reveal'));
  await button(page, 'Run independent scan').click();
  await expect(page.locator('.reader h1')).toHaveText('Record verified.');
  scan.blocks -= 1;
  scan.notes.pop();
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.locator('.proof h1')).toContainText('Check the chain again');
  await expect(page.locator('.facts')).toHaveCount(0);
  await navigate(page, /Ledger/);
  await expect(page.locator('.scan-summary')).toContainText('Scan incomplete');
  await expect(page.locator('.ledger')).toContainText('0 of 1 checked');
  await expect(page.locator('.item')).toContainText('Recheck');
  await expect(page.locator('.item')).not.toContainText('Checked here');
});

test('the list survives a price edit. Back, forward and home clear an old rejection', async ({
  page,
  vault,
}) => {
  await page.goto(vault.url);
  const manual = async () => {
    await page.locator('.publication').click();
    await button(page, 'Compare the records myself').click();
    await button(page, 'Compare list').click();
  };
  await manual();
  await page.locator('.price-toggle').click();
  await expect(page.locator('.gap .seq-no')).toContainText('№ 0002');
  await button(page, 'Change copy by 1 cent').click();
  await expect(page.locator('.decision')).toContainText('amount in the copy differs');
  await page.goBack();
  await expect(button(page, 'Check example')).toBeVisible();
  await expect(page.locator('.gap')).toHaveCount(0);
  await expect(page.locator('.decision')).toHaveCount(0);
  await expect(page.locator('.series-result')).toHaveCount(0);
  await page.goForward();
  await expect(button(page, 'Compare list')).toBeVisible();
  await expect(page.locator('.series-result')).toBeEmpty();
  await expect(page.locator('.setup')).toContainText('One entry in the copy, two in the snapshot.');
  await expect(page.locator('.copy-slot')).toContainText(['№ 0001', '—']);
  await expect(page.locator('.seq-no')).toContainText(['№ 0001', '№ 0002']);
  await expect(page.locator('.gap,.decision')).toHaveCount(0);
  await button(page, 'pact · PredictionVault home').click();
  await manual();
  await page.locator('.price-toggle').click();
  await expect(page.locator('.local-value .value')).toContainText('100,000.00');
  await expect(page.locator('.fact.failed')).toHaveCount(0);
});
