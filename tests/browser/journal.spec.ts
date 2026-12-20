import { generateKeyPairSync, sign } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import type { Scan } from '../../src/core/archive.ts';
import {
  commitment,
  GENESIS,
  type Header,
  hash,
  type Manifest,
  nonce,
  nowSeconds,
  pack,
  profileBytes,
  reveal,
  signedBytes,
  utc,
} from '../../src/core/format.ts';
import type { Snapshot } from '../../src/core/session.ts';
import { asFile, button, example, fits, loadFile, save, tabKey, test } from './setup.ts';

const layouts = [
  [320, 700],
  [390, 844],
  [705, 738],
  [1280, 720],
] as const;

async function reviewLayout(page: Page) {
  for (const [width, height] of layouts) {
    await page.setViewportSize({ width, height });
    for (const size of ['200%', '100%']) {
      await page.evaluate((value) => {
        document.documentElement.style.fontSize = value;
      }, size);
      await fits(page);
      const unusable = await page
        .locator('.ledger button:visible, .ledger summary:visible')
        .evaluateAll((elements) =>
          elements
            .filter((element) => {
              const rect = element.getBoundingClientRect();
              return (
                rect.height < 44 || rect.width < 44 || element.scrollWidth > element.clientWidth + 2
              );
            })
            .map((el) => el.className || el.tagName),
        );
      expect(unusable, `${width}px at ${size}`).toEqual([]);
    }
  }
}

test('the empty practice ledger offers a single start action in both languages', async ({
  page,
  vault,
}) => {
  await page.goto(`${vault.url}/#ledger`);
  const ledger = page.locator('.ledger');
  await expect(ledger.locator('h2')).toHaveText('No records yet');
  await expect(ledger.locator('.primary')).toHaveCount(1);
  await reviewLayout(page);
  await page.setViewportSize({ width: 320, height: 700 });
  await page.locator('.lang').click();
  await expect(ledger).not.toContainText('Тренировка');
  await expect(ledger).toContainText('После срока');
  await expect(ledger.locator('.stamp')).toHaveCount(0);
  const create = button(page, 'Создать прогноз');
  await expect(create).toBeInViewport({ ratio: 1 });
  await create.press('Enter');
  await expect(page).toHaveURL(/#seal$/);
  await page.goBack();
  await expect(ledger.locator('h2')).toHaveText('Записей пока нет');
});

test('recovery respects the real deadline, cancellation and keyboard focus, even if a write acknowledgement is lost', async ({
  page,
  vault,
  browserName,
}) => {
  const { manifest } = await vault.service.snapshot();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    const read = File.prototype.text;
    File.prototype.text = async function () {
      if (this.name === 'hold.json') {
        await new Promise<void>((resolve) =>
          window.addEventListener('finish-read', () => resolve(), { once: true }),
        );
        document.documentElement.dataset.resumed = 'yes';
      }
      return read.call(this);
    };
  });
  const opening = reveal({
    format: 'PV1',
    network: manifest.network,
    profile: manifest.profile,
    number: '1',
    previous: GENESIS,
    asset: 'SOL',
    comparison: 'lt',
    currency: 'USD',
    cents: '93564011',
    salt: nonce(),
    comment: 'Read this only in the private preview',
    deadline: utc(nowSeconds() + 8),
  });
  await vault.service.seal(await commitment(opening));
  let leaks = false;
  let writes = 0;
  page.on('request', (req) => {
    if (req.url().endsWith('/api/reveal')) writes++;
    else if (
      [opening.salt, opening.comment, opening.cents].some((field) =>
        (req.url() + (req.postData() ?? '')).includes(field),
      )
    )
      leaks = true;
  });
  await page.goto(`${vault.url}/#ledger`);
  const row = button(page, /Open record 1,/);
  const dialog = page.getByRole('dialog');
  const picker = button(page, 'Import recovery file');
  await expect(row.locator('img')).toHaveAttribute('src', '/art/midnight.webp');
  await expect(row.getByRole('timer')).toBeVisible();
  await row.press('Enter');
  await expect(dialog.getByRole('timer')).toBeVisible();
  await expect(dialog.locator('.record-deadline')).toContainText('Deadline');
  await expect(picker).toHaveCount(0);
  await expect(button(page, 'Back to ledger')).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape');
  await expect(row).toBeFocused();
  await page.reload();
  await row.press('Enter');
  await expect(picker).toBeVisible({ timeout: 15000 });
  await expect(row.locator('img')).toHaveAttribute('src', '/art/rise.svg');
  await expect(row.getByRole('timer')).toHaveCount(0);
  await expect(row).not.toContainText('SOL');
  await expect(dialog.locator('.receipt-side')).toHaveAttribute('data-ready', 'true');
  await expect(picker).toBeInViewport({ ratio: 1 });
  await expect(button(page, 'Close dialog')).toBeFocused();
  await page.keyboard.press(tabKey(browserName));
  await expect(picker).toBeFocused();

  const chooser = page.waitForEvent('filechooser');
  await picker.press('Enter');
  await (await chooser).setFiles({ ...asFile(opening), name: 'hold.json' });
  await button(page, 'Cancel reading').press('Enter');
  await expect(picker).toBeFocused();
  await page.evaluate(() => window.dispatchEvent(new Event('finish-read')));
  await expect(page.locator('html')).toHaveAttribute('data-resumed', 'yes');
  await loadFile(page, 'Import recovery file', { ...opening, number: '2' });
  await expect(dialog.getByRole('alert')).toContainText('Recovery mismatch');
  await expect(picker).toBeFocused();
  await expect(button(page, 'Reveal prediction')).toHaveCount(0);
  await loadFile(page, 'Import recovery file', opening);
  await expect(dialog.locator('.match')).toBeFocused();
  await expect(dialog).toContainText(opening.comment);
  await expect(dialog.locator('.paper')).toHaveAttribute('data-stage', 'sealed');
  await expect(button(page, 'Reveal prediction')).toBeInViewport({ ratio: 1 });
  await page.keyboard.press(tabKey(browserName));
  await expect(button(page, 'Reveal prediction')).toBeFocused();
  await page.keyboard.press(tabKey(browserName));
  await expect(button(page, 'Cancel')).toBeFocused();
  await page.keyboard.press('Space');
  await expect(picker).toBeFocused();
  await expect(dialog).not.toContainText(opening.comment);
  await loadFile(page, 'Import recovery file', opening);
  await expect(dialog.locator('.match')).toBeFocused();
  expect(leaks).toBe(false);
  expect(writes).toBe(0);

  let finish = () => {};
  const hold = new Promise<void>((resolve) => {
    finish = resolve;
  });
  await page.route('**/api/reveal', async (route) => {
    const response = await route.fetch();
    expect(response.status()).toBe(200);
    await hold;
    await route.abort('connectionreset');
  });
  try {
    await button(page, 'Reveal prediction').press('Enter');
    await expect(dialog).toContainText('Saving the disclosure');
    await page.keyboard.press('Escape');
    await row.press('Enter');
    await expect(dialog).toContainText('Saving the disclosure');
    await expect(picker).toHaveCount(0);
  } finally {
    finish();
  }
  await expect(dialog).toContainText('Revealed in this ledger');
  await expect(dialog.locator('.paper')).toHaveAttribute('data-stage', 'opened');
  await expect(button(page, 'Verify this record')).toBeInViewport({ ratio: 1 });
  expect(writes).toBe(1);
  expect(await save(page, 'Save disclosure')).toEqual(opening);
  await dialog.locator('summary').press('Enter');
  await dialog.locator('.hash').first().press('Enter');
  await reviewLayout(page);
  await page.keyboard.press('Escape');
  await expect(row).toBeFocused();
  await expect(page.locator('.ledger-info')).toContainText('1 of 1 revealed');
  await expect(row.locator('img')).toHaveAttribute('src', '/art/openletter.webp');
  await expect(row).toContainText('SOL');
  const list = await save(page, 'Export signed list');
  expect(list).toHaveLength(1);
  for (const field of [opening.salt, opening.comment])
    expect(JSON.stringify(list).includes(field)).toBe(false);
});

// A transport double supplies signed test records only. No wallet or scanner.
async function synthetic() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const m: Manifest = {
    ...example('manifest'),
    authorKey: publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('hex'),
  };
  m.profile = await hash(profileBytes(m));
  const opening = reveal({ ...example('reveal'), profile: m.profile, comment: 'Previously available' });
  const signed = (header: Header) =>
    pack(header, sign(null, signedBytes(header), privateKey).toString('hex'));
  const first = await commitment(opening);
  const alternate = await commitment({ ...opening, cents: '42' });
  const scan: Scan = example('receipt');
  scan.tip.time = nowSeconds();
  scan.notes = [{ ...scan.notes[0], memo: signed(first) }];
  const state: Snapshot = {
    mode: 'live',
    payment: 'zip321',
    manifest: m,
    scan,
    pending: [],
    disclosures: { 1: opening },
    warning: null,
  };
  return { state, scan, opening, alternate, signed };
}

test('pending, conflict and stale evidence withdraw disclosure actions in the open record and in the list', async ({
  page,
  vault,
}) => {
  const { state, scan, opening, alternate, signed } = await synthetic();
  const base = scan.notes[0];
  const posts: string[] = [];
  await page.route('**/api/*', (route) => {
    if (route.request().method() === 'POST') posts.push(route.request().url().slice(vault.url.length));
    return route.fulfill({ json: state, headers: { 'X-PV-Session': 'synthetic' } });
  });
  await page.goto(`${vault.url}/#ledger`);
  const row = page.locator('.item');
  const dialog = page.getByRole('dialog');
  const reload = () => page.evaluate(() => window.dispatchEvent(new Event('online')));
  await row.click();
  await expect(dialog.locator('.paper')).toHaveAttribute('data-stage', 'opened');
  await expect(dialog).toContainText(opening.comment);
  for (const problem of ['Pending', 'Conflict', 'Recheck', 'Conflict'] as const) {
    if (problem === 'Pending') scan.notes = [{ ...base, height: 0, time: null, hash: null }];
    else if (problem === 'Recheck') {
      scan.notes = [base];
      state.warning = 'Incomplete scan, stale tip or wrong source.';
    } else if (state.warning) {
      state.warning = null;
      state.pending = [
        {
          header: alternate,
          memo: signed(alternate),
          phase: 'request',
          created: nowSeconds(),
          txid: null,
        },
      ];
    } else scan.notes = [base, { ...base, txid: nonce(), memo: signed(alternate) }];
    await reload();
    await expect(row.locator('.badge')).toHaveText(problem);
    await expect(page.locator('.ledger-info')).not.toContainText('1 of 1 revealed');
    await expect(dialog.locator('.paper')).toHaveAttribute('data-stage', 'waiting');
    await expect(dialog.locator('.stamp,.statement,.match,.file-picker,.payment')).toHaveCount(0);
    await expect(dialog).not.toContainText(opening.comment);
    await expect(button(page, 'Save disclosure')).toHaveCount(0);
    await expect(button(page, 'Verify this record')).toHaveCount(0);
    await expect(button(page, 'Check now')).toBeEnabled();
  }
  await page.keyboard.press('Escape');
  expect(await save(page, 'Export signed list')).toEqual([base.memo, signed(alternate)]);
  expect(posts).toEqual([]);
});

test('the overdue filter counts only eligible rows, retains the denominator and returns focus on reset', async ({
  page,
  vault,
}) => {
  const { state, scan, opening, signed } = await synthetic();
  const previous = (await commitment(opening)).digest;
  const second = await commitment({
    ...opening,
    previous,
    number: '2',
    comment: 'Private',
    salt: nonce(),
  });
  scan.notes.push({ ...scan.notes[0], txid: nonce(), memo: signed(second) });
  await page.route('**/api/*', (route) => route.fulfill({ json: state }));
  await page.goto(`${vault.url}/#ledger`);
  const filter = button(page, /Past due without a file/);
  await expect(filter).toContainText('· 1');
  await filter.press('Space');
  await expect(filter).toBeFocused();
  await expect(page.locator('.item')).toHaveCount(1);
  await expect(page.locator('.item')).toContainText('Overdue');
  await expect(page.locator('.ledger-info')).toContainText('1 of 2 revealed');
  await page.locator('.lang').click();
  await expect(page.locator('.item')).toContainText('Просрочено');
  await reviewLayout(page);
  // Drop the selected overdue row, as a new scan can after a reorganisation.
  await page.locator('.item').press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  const last = scan.notes.pop();
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.locator('.empty-filter')).toContainText('нет просроченных');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.ledger [tabindex="-1"]')).toBeFocused();
  await button(page, 'Показать все записи').press('Enter');
  await expect(page.locator('.ledger .filter')).toBeFocused();
  await expect(page.locator('.item')).toHaveCount(1);
  await expect(page.locator('.item')).toContainText('Раскрыто');
  if (!last) throw new Error('Missing test record');
  scan.notes.push(last);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.locator('.item')).toHaveCount(2);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test.describe('journal on a small touch screen', () => {
  test.use({ hasTouch: true, viewport: { width: 320, height: 700 }, locale: 'ru-RU' });
  test('an interrupted preview is discarded and a rejected publication never shows a success', async ({
    page,
    vault,
  }) => {
    const { state, opening } = await synthetic();
    state.disclosures = {};
    let attempts = 0;
    await page.route('**/api/*', (route) => {
      if (route.request().url().endsWith('/api/reveal')) {
        attempts++;
        return route.fulfill({ status: 502, contentType: 'text/html', body: '<h1>Bad gateway</h1>' });
      }
      return route.fulfill({ json: state, headers: { 'X-PV-Session': 'synthetic' } });
    });
    await page.goto(`${vault.url}/#ledger`);
    const dialog = page.getByRole('dialog');
    const picker = button(page, 'Выбрать файл');
    const release = button(page, 'Раскрыть прогноз');
    await page.locator('.item').tap();
    await expect(picker).toBeInViewport({ ratio: 1 });
    await loadFile(page, 'Выбрать файл', opening);
    await expect(release).toBeInViewport({ ratio: 1 });
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await expect(dialog).toContainText('Нет свежих данных');
    await expect(dialog).not.toContainText(opening.comment);
    await expect(release).toHaveCount(0);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(picker).toBeEnabled();
    await expect(release).toHaveCount(0);
    expect(attempts).toBe(0);
    await loadFile(page, 'Выбрать файл', opening);
    await release.tap();
    await expect(dialog.getByRole('alert')).toHaveText('Журнал недоступен.');
    await expect(dialog).not.toContainText('Bad gateway');
    await expect(dialog.locator('.paper')).toHaveAttribute('data-stage', 'sealed');
    await expect(button(page, 'Скачать открытую копию')).toHaveCount(0);
    await expect(release).toHaveCount(0);
    await button(page, 'Проверить сейчас').tap();
    await expect(picker).toBeVisible();
    await expect(dialog.getByRole('alert')).toHaveCount(0);
    expect(attempts).toBe(1);
    await reviewLayout(page);
  });
});

test('a 200-record ledger keeps the whole signed export and the last keyboard target when filtered', async ({
  page,
  vault,
}) => {
  const { state, scan, opening, signed } = await synthetic();
  let previous = (await commitment(opening)).digest;
  for (let n = 2; n <= 200; n++) {
    const header = await commitment({ ...opening, number: String(n), previous, salt: nonce() });
    previous = header.digest;
    scan.notes.push({ ...scan.notes[0], memo: signed(header), txid: nonce() });
  }
  await page.route('**/api/*', (route) => route.fulfill({ json: state }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${vault.url}/#ledger`);
  await expect(page.locator('.item')).toHaveCount(200);
  await button(page, /Past due without a file/).press('Space');
  await expect(page.locator('.item')).toHaveCount(199);
  await expect(page.locator('.ledger-info')).toContainText('1 of 200 revealed');
  const last = page.locator('.item').last();
  await expect(last).toHaveAttribute('data-number', '200');
  await last.press('Enter');
  await expect(page.getByRole('dialog')).toContainText('0200');
  await page.keyboard.press('Escape');
  await expect(last).toBeFocused();
  await fits(page);
  const exported = await save(page, 'Export signed list');
  expect(exported).toHaveLength(200);
  expect(scan.notes.every((note, index) => note.memo === exported[index])).toBe(true);
});
