import { generateKeyPairSync, sign } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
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
import { asFile, button, example, fits, loadFile, save, tabKey, test } from './setup.ts';

// Delay only a file bearing a specific name. This exercises genuine UI reads
// finishing in reverse order without sleeping or slowing the application.
async function delayed(page: Page, label: string, data: unknown) {
  const chooser = page.waitForEvent('filechooser');
  await button(page, label).click();
  await (await chooser).setFiles({ ...asFile(data), name: 'delayed.json' });
  await page.waitForFunction(() => document.documentElement.dataset.waiting === 'true');
  return async () => {
    await page.evaluate(() => window.dispatchEvent(new Event('release-file')));
    await page.waitForFunction(() => document.documentElement.dataset.waiting === 'false');
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
  };
}
async function holdFile(page: Page) {
  await page.addInitScript(() => {
    const text = File.prototype.text;
    File.prototype.text = async function () {
      if (this.name === 'delayed.json') {
        document.documentElement.dataset.waiting = 'true';
        await new Promise<void>((resolve) =>
          window.addEventListener('release-file', () => resolve(), { once: true }),
        );
        document.documentElement.dataset.waiting = 'false';
      }
      return text.call(this);
    };
  });
}

test('the sample profile is the snapshot profile, and pasted serials search the unfiltered history', async ({
  page,
  vault,
}) => {
  await page.goto(`${vault.url}/#receipt`);
  await button(page, 'Compare list').click();
  await button(page, 'Profile and network').click();
  expect(await save(page, 'Download profile')).toEqual(example('manifest'));
  await page.keyboard.press('Escape');
  await page.locator('.series-tools summary').click();
  const filter = button(page, 'Past due without a file');
  await filter.focus();
  await page.keyboard.press('Space');
  await expect(filter).toBeFocused();
  await expect(page.locator('.sequence li')).toHaveCount(1);
  await expect(page.locator('.row-status')).toHaveAttribute('data-state', 'Overdue');
  const field = page.getByLabel('Record number', { exact: true });
  for (const query of ['', '0000', 'abc', '-1', '1234567890', '999']) {
    await field.fill(query);
    await field.press('Enter');
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    await expect(field).toBeFocused();
    await expect(page.locator('#jump-error')).toContainText(query === '999' ? 'absent' : 'positive');
    await expect(page.locator('.series-result')).toContainText('omits № 0002');
  }
  for (const query of ['1', '0001', '№ 0001', '№\u00a00001', '№\u202f0001']) {
    await field.fill(query);
    await field.press('Enter');
    await expect(page.locator('[data-number="1"]')).toBeFocused();
    await expect(page.locator('.seq-detail')).toContainText('BTC');
    await expect(page.locator('#jump-error')).toBeEmpty();
    await expect(page.locator('.sequence li')).toHaveCount(2);
  }
});

test('a superseded or cancelled list, profile, snapshot or disclosure cannot restore an earlier result', async ({
  page,
  vault,
}) => {
  await holdFile(page);
  await page.goto(`${vault.url}/#receipt`);
  await button(page, 'Compare list').click();
  await page.locator('.series-tools summary').click();
  const first = await delayed(page, 'Open a signed list', example('truncated'));
  await expect(page.locator('.series-result')).toBeEmpty();
  await loadFile(page, 'Open a signed list', example('series'));
  await expect(page.locator('.series-result')).toContainText('in order');
  await first();
  await expect(page.locator('.gap')).toHaveCount(0);
  const second = await delayed(page, 'Open a signed list', []);
  await button(page, 'Cancel reading').click();
  await second();
  for (const [width, height] of [
    [320, 700],
    [390, 844],
    [1280, 720],
  ]) {
    await page.setViewportSize({ width, height });
    await fits(page);
    await expect(page.locator('.series-result')).toBeEmpty();
    await expect(page.locator('.gap')).toHaveCount(0);
    await expect(page.locator('.seq-row')).toHaveCount(2);
  }

  await page.goto(`${vault.url}/#verify`);
  const a = await delayed(page, 'Open author profile', (await vault.service.snapshot()).manifest);
  await loadFile(page, 'Open author profile', example('manifest'));
  await expect(button(page, 'Import snapshot')).toBeVisible();
  await a();
  await expect(button(page, 'Import snapshot')).toBeVisible();
  const b = await delayed(page, 'Import snapshot', {});
  await loadFile(page, 'Import snapshot', example('receipt'));
  await expect(button(page, 'Snapshot loaded')).toBeVisible();
  await b();
  await expect(page.getByRole('alert')).toHaveCount(0);
  const c = await delayed(page, 'Open forecast file', example('changed'));
  await button(page, 'Cancel reading').click();
  await c();
  await expect(button(page, 'Check saved files')).toHaveCount(0);
  const d = await delayed(page, 'Open forecast file', example('changed'));
  await loadFile(page, 'Open forecast file', example('reveal'));
  await expect(button(page, 'Check saved files')).toBeEnabled();
  await d();
  await button(page, 'Check saved files').click();
  await expect(page.locator('.reader h1')).toHaveText('Content matches.');
  await expect(page.locator('.gap')).toHaveCount(0);
  await expect(page.locator('.series-result')).toBeEmpty();
  await expect(page.locator('.copy-slot')).toHaveCount(2);
});

test('aborting a replacement preserves gaps and a late success cannot clear the latest refusal', async ({
  page,
  vault,
}) => {
  await holdFile(page);
  await page.goto(`${vault.url}/#receipt`);
  const tools = page.locator('.series-tools summary');
  const result = page.locator('.series-result');
  const gap = page.locator('.gap .seq-no');
  const open = 'Open a signed list';
  await tools.click();
  await loadFile(page, open, example('truncated'));
  await expect(result).toContainText('№ 0002');
  const complete = await delayed(page, open, example('series'));
  await tools.click();
  await expect(gap).toContainText('№ 0002');
  await expect(result).toBeEmpty();
  await button(page, 'Cancel reading').click();
  await complete();
  await expect(page.locator('.list-feedback')).toContainText('Reading cancelled');
  await expect(gap).toContainText('№ 0002');
  await expect(page.locator('.series')).not.toContainText('present in order');
  await tools.click();
  expect(await save(page, 'Save this list copy')).toEqual(example('truncated'));
  const lateSuccess = await delayed(page, open, example('series'));
  await loadFile(page, open, { list: [] });
  await expect(page.getByRole('alert')).toContainText('New file rejected');
  await lateSuccess();
  await expect(page.getByRole('alert')).toContainText('New file rejected');
  await expect(gap).toContainText('№ 0002');
  const lateFailure = await delayed(page, 'Try another file', { list: [] });
  await loadFile(page, open, example('series'));
  await expect(result).toContainText('present in order');
  await lateFailure();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(result).toContainText('present in order');
  await expect(gap).toHaveCount(0);
});

for (const lang of ['en', 'ru']) {
  test.describe(`focus while clearing a list · ${lang}`, () => {
    test.use({ locale: lang === 'ru' ? 'ru-RU' : 'en-GB', viewport: { width: 390, height: 844 } });
    test('cancelling, clearing and moving on survives a late read', async ({
      page,
      vault,
      browserName,
    }) => {
      const t = (en: string, ru: string) => (lang === 'ru' ? ru : en);
      const open = t('Open a signed list', 'Открыть подписанный список');
      const clear = button(page, t('Clear comparison', 'Убрать сравнение'));
      const retry = button(page, t('Try another file', 'Выбрать другой файл'));
      const original = button(page, t('Save signed list', 'Сохранить список'));
      await holdFile(page);
      await page.goto(`${vault.url}/#receipt`);
      await page.locator('.series-tools summary').press('Enter');
      for (const cancel of [true, false]) {
        await loadFile(page, open, example('series'));
        await expect(page.locator('.series-result')).toContainText(
          t('present in order', 'идут по порядку'),
        );
        const release = await delayed(page, open, example('truncated'));
        if (cancel) {
          await button(page, t('Cancel reading', 'Отменить чтение')).press('Space');
          await expect(retry).toBeFocused();
        }
        await clear.press('Enter');
        await expect(button(page, open)).toBeFocused();
        await page.keyboard.press(tabKey(browserName));
        await expect(original).toBeFocused();
        await release();
        await expect(original).toBeFocused();
        await expect(page.locator('.gap,.list-feedback')).toHaveCount(0);
        await expect(page.locator('.series-result')).toBeEmpty();
        await expect(clear).toHaveCount(0);
      }
    });
  });
}

test('a deadline expires during a slow reopen. A new time is explicit and the old file no longer works', async ({
  page,
  vault,
}) => {
  await holdFile(page);
  const posts: string[] = [];
  page.on('request', (req) => {
    if (req.method() === 'POST') posts.push(req.url());
  });
  const now = Date.now();
  await page.clock.install({ time: now });
  await page.goto(`${vault.url}/#seal`);
  await page.getByLabel('Asset', { exact: true }).selectOption('ETH');
  await page.getByLabel('Direction').selectOption('lt');
  await page.getByLabel('Price in USD').fill('99.99');
  await page.locator('.resume summary').click();
  await button(page, 'Add a private note').click();
  await page.getByLabel('Private note', { exact: true }).fill('Keep this draft');
  await button(page, 'Set a short deadline 30–90 s').click();
  await button(page, 'Continue').click();
  const old = await save(page, 'Save recovery file');
  const release = await delayed(page, 'Reopen saved file', old);
  await page.clock.fastForward(120000);
  await release();
  await expect(button(page, 'Save forecast')).toHaveCount(0);
  await expect(page.locator('.review [role=alert]')).toContainText('passed');
  await expect(page.locator('.private-preview .dates')).toContainText(old.deadline.slice(11, 16));
  await button(page, 'Set a new deadline · 15 min from now').click();
  await expect(page.getByLabel('Observation date in UTC')).toBeFocused();
  await expect(page.getByLabel('Price in USD')).toHaveValue('99.99');
  await expect(page.getByLabel('Asset', { exact: true })).toHaveValue('ETH');
  await expect(page.getByLabel('Direction')).toHaveValue('lt');
  await expect(page.getByLabel('Private note', { exact: true })).toHaveValue('Keep this draft');
  await button(page, 'Continue').click();
  await expect(button(page, 'Reopen saved file')).toHaveCount(0);
  const fresh = await save(page, 'Save recovery file');
  expect(Date.parse(fresh.deadline)).toBeGreaterThan(Date.parse(old.deadline));
  expect(fresh.salt).not.toBe(old.salt);
  await loadFile(page, 'Reopen saved file', old);
  await expect(page.getByRole('alert')).toContainText('does not match');
  await expect(button(page, 'Save forecast')).toHaveCount(0);
  const superseded = await delayed(page, 'Reopen saved file', old);
  await loadFile(page, 'Reopen saved file', fresh);
  await superseded();
  await expect(button(page, 'Save forecast')).toBeEnabled();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(posts).toEqual([]);
});

test('the decimal columns and all changed digits survive a carry and an upper-bound subtraction', async ({
  page,
  vault,
}) => {
  const state = await vault.service.snapshot();
  let previous = GENESIS;
  let number = 1;
  for (const [cents, value, delta, digits] of [
    ['9999', '100.00', '+0.01 USD', '10000'],
    ['99999', '1,000.00', '+0.01 USD', '100000'],
    ['99999999999999', '999,999,999,999.98', '−0.01 USD', '8'],
  ]) {
    const r = reveal({
      ...example('reveal'),
      network: 'fixture',
      profile: state.manifest.profile,
      deadline: utc(nowSeconds() + 180),
      number: String(number++),
      previous,
      cents,
      salt: nonce(),
    });
    const h = await commitment(r);
    await vault.service.seal(h);
    previous = h.digest;
    await page.goto(`${vault.url}/#verify`);
    await loadFile(page, 'Open forecast file', r);
    await button(page, 'Check forecast').click();
    await page.locator('.personal-result > details > summary').click();
    await expect(page.locator('.gap')).toHaveCount(0);
    await button(page, 'Change copy by 1 cent').click();
    await expect(page.locator('.delta')).toContainText(delta);
    await expect(page.locator('.local-value .value > span')).toHaveText(value);
    expect((await page.locator('.digit.changed').allTextContents()).join('')).toBe(digits);
    for (const [width, height] of [
      [320, 700],
      [390, 844],
      [768, 1024],
      [1280, 720],
    ]) {
      await page.setViewportSize({ width, height });
      await fits(page);
      const alignment = await page.locator('.values .value > span').evaluateAll((nodes) =>
        nodes.map((node) => {
          const chars = Array.from(node.querySelectorAll('.digit'));
          return {
            axis: chars.at(-3)?.getBoundingClientRect().x ?? -1,
            lines: new Set(chars.map((d) => d.getBoundingClientRect().y)).size,
          };
        }),
      );
      expect(alignment[0].lines).toBe(1);
      expect(alignment[1].lines).toBe(1);
      expect(Math.abs(alignment[0].axis - alignment[1].axis)).toBeLessThan(1);
    }
    await button(page, 'Restore original').click();
    await expect(page.locator('.digit.changed')).toHaveCount(0);
    await button(page, 'Check another record').click();
  }
});

test('list and price changes keep keyboard focus, handle rapid input and announce separate conclusions once', async ({
  page,
  vault,
  browserName,
}) => {
  await page.goto(`${vault.url}/#receipt`);
  const list = page.locator('.compare-action');
  await list.focus();
  await page.keyboard.press('Enter');
  await expect(list).toBeFocused();
  await expect(page.locator('.series-result[role=status]')).toHaveCount(1);
  for (let i = 0; i < 10; i++) {
    await page.keyboard.press('Enter');
    await expect(list).toBeFocused();
  }
  await expect(page.locator('.gap')).toHaveCount(1);
  await page.keyboard.press(tabKey(browserName));
  await expect(page.locator('.price-toggle')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.price-toggle')).toHaveAttribute('aria-expanded', 'true');
  const change = page.locator('.experiment');
  await change.focus();
  await page.evaluate(() => {
    const node = document.querySelector('.decision');
    if (!node) throw new Error('Missing decision');
    document.documentElement.dataset.changes = '0';
    new MutationObserver(() => {
      const data = document.documentElement.dataset;
      data.changes = String(Number(data.changes) + 1);
    }).observe(node, { subtree: true, characterData: true, childList: true });
  });
  // Both synchronous dispatches see the same UI. Only one edit may run.
  await change.evaluate((el) => {
    (el as HTMLButtonElement).click();
    (el as HTMLButtonElement).click();
  });
  await expect(change).toHaveText('Restore original');
  await expect(change).toBeFocused();
  await expect(page.locator('.decision[role=status]')).toHaveCount(1);
  await expect(page.locator('html')).toHaveAttribute('data-changes', '1');
  await expect(page.locator('.digit.changed')).toHaveCSS('animation-duration', '0.12s');
  await expect(page.locator('.gap .bridge')).toHaveCSS('transition-duration', '0.16s');
  for (let i = 0; i < 11; i++) {
    await page.keyboard.press('Enter');
    await expect(change).toHaveText(i % 2 ? 'Restore original' : 'Change copy by 1 cent');
    await expect(change).toBeFocused();
  }
  await expect(page.locator('.digit.changed')).toHaveCount(0);
  await expect(page.locator('.gap')).toHaveCount(1);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await list.click();
  await list.click();
  await change.click();
  await expect(page.locator('.digit.changed')).toHaveText('1');
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
  expect(await page.evaluate(() => scrollY)).toBe(0);
});

// Ephemeral test-only signer and in-memory transport. No on-chain claims.
async function synthetic() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const pub: Manifest = {
    ...example('manifest'),
    authorKey: publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('hex'),
  };
  pub.profile = await hash(profileBytes(pub));
  const opening = reveal({ ...example('reveal'), profile: pub.profile });
  const signed = (h: Header) => pack(h, sign(null, signedBytes(h), privateKey).toString('hex'));
  const original = signed(await commitment(opening));
  const other = signed(await commitment({ ...opening, cents: '42' }));
  const scan = example('receipt');
  scan.tip.time = nowSeconds();
  scan.notes = [{ ...scan.notes[0], memo: original }];
  return {
    state: {
      manifest: pub,
      mode: 'watch',
      payment: 'none',
      scan,
      pending: [],
      disclosures: {},
      warning: null as string | null,
    },
    opening,
    other,
  };
}

test('live screen withdraws the prior success on conflict, loss of connectivity, regression or a replacement profile', async ({
  page,
  vault,
}) => {
  const { state, opening, other } = await synthetic();
  let data = structuredClone(state);
  await page.route('**/api/*', (route) =>
    route.fulfill({ json: data, headers: { 'X-PV-Session': 'mock' } }),
  );
  for (const reason of ['conflict', 'offline', 'regression', 'profile', 'timeout']) {
    data = structuredClone(state);
    if (page.url() === 'about:blank') await page.goto(`${vault.url}/#verify`);
    else {
      await page.evaluate(() => document.fonts.ready);
      await page.reload();
    }
    await loadFile(page, 'Open forecast file', opening);
    await button(page, 'Run independent scan').click();
    await expect(page.locator('.reader h1')).toHaveText('Record verified.');
    if (reason === 'offline') await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    else {
      if (reason === 'conflict')
        data.scan.notes.push({ ...data.scan.notes[0], txid: nonce(), memo: other });
      if (reason === 'regression') {
        data.scan.tip.height--;
        data.scan.blocks--;
        data.scan.tip.hash = nonce();
      }
      if (reason === 'profile') data.manifest = example('manifest');
      if (reason === 'timeout')
        data = { ...data, warning: 'Incomplete scan, stale tip or wrong source.' };
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
    }
    await expect(page.locator('.proof h1')).toContainText('Check the chain again');
    await expect(page.locator('.decision,.facts,.series-result')).toHaveCount(0);
    await expect(page.getByText('Record verified.')).toHaveCount(0);
  }
});

test('conflicts and unconfirmed records never look like disclosed rows, even with matching content', async ({
  page,
  vault,
}) => {
  const { state, opening, other } = await synthetic();
  await page.goto(`${vault.url}/#verify`);
  await loadFile(page, 'Open author profile', state.manifest);
  await loadFile(page, 'Open forecast file', opening);
  const scan = state.scan;
  const base = scan.notes[0];
  for (const [s, notes] of [
    ['Conflict', [base, { ...base, txid: nonce(), memo: other }]],
    ['Pending', [{ ...base, height: 0, time: null, hash: null }]],
  ] as const) {
    await loadFile(page, s === 'Conflict' ? 'Import snapshot' : 'Snapshot loaded', { ...scan, notes });
    await button(page, 'Check saved files').click();
    await page.locator('.personal-result > details > summary').click();
    await expect(page.locator('.row-status')).toHaveAttribute('data-state', s);
    await expect(page.locator('.decision')).toHaveClass(/bad/);
    await expect(page.locator('.experiment')).toBeDisabled();
    await page.locator('.series-tools summary').click();
    await loadFile(page, 'Open a signed list', [base.memo]);
    await expect(page.locator('.series-result')).toContainText('Cannot confirm');
    await expect(page.locator('.series-result')).toHaveClass(/bad/);
    await button(page, 'Check another record').click();
    await loadFile(page, 'Open forecast file', opening);
  }
});
