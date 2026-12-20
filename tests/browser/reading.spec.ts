import { generateKeyPairSync, sign } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import type { Note, Scan } from '../../src/core/archive.ts';
import {
  commitment,
  GENESIS,
  hash,
  type Manifest,
  nonce,
  pack,
  profileBytes,
  reveal,
  signedBytes,
} from '../../src/core/format.ts';
import { button, example, fits, loadFile, tabKey, test } from './setup.ts';

const sizes = [
  [320, 700],
  [390, 844],
  [1280, 720],
] as const;

async function checkWidths(page: Page) {
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width + 1,
    );
    const shifted = await page
      .locator('.seq-row')
      .evaluateAll((rows) => rows.some((row) => row.scrollWidth > row.clientWidth + 1));
    expect(shifted).toBe(false);
  }
}

async function fontGate(page: Page, fonts: boolean) {
  if (!fonts) {
    await page.route('**/*.css', async (route) => {
      const response = await route.fetch();
      const body = (await response.text()).replace(/@font-face\s*\{[^}]*\}/gi, '');
      await route.fulfill({ response, body });
    });
    return () => {};
  }
  let release = () => {};
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/*.woff2', async (route) => {
    await ready;
    await route.continue();
  });
  return release;
}

// Test-only signed headers. These are never submitted or used as evidence of mining.
async function syntheticSeries() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const m: Manifest = {
    ...example('manifest'),
    authorKey: publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('hex'),
  };
  m.profile = await hash(profileBytes(m));
  const scan: Scan = example('receipt');
  const notes: Note[] = [];
  let previous = GENESIS;
  for (let i = 1; i <= 200; i++) {
    const entry = await commitment(
      reveal({ ...example('reveal'), profile: m.profile, number: String(i), previous, salt: nonce() }),
    );
    previous = entry.digest;
    notes.push({
      ...scan.notes[0],
      txid: nonce(),
      memo: pack(entry, sign(null, signedBytes(entry), privateKey).toString('hex')),
    });
  }
  return { m, scan, notes };
}

for (const fonts of [true, false]) {
  test(`Saved history with ${fonts ? 'delayed' : 'no'} web fonts, a long label and 0/1/2/200 records`, async ({
    page,
    vault,
  }) => {
    const release = await fontGate(page, fonts);
    try {
      await page.goto(`${vault.url}/#receipt`, { waitUntil: 'domcontentloaded' });
      await page.locator('.compare-action').waitFor();
      await checkWidths(page);
      if (fonts) await expect.poll(() => page.evaluate(() => document.fonts.status)).toBe('loading');
      // Real profiles are fingerprinted. Stress the display label only without changing signed data.
      await page.locator('.author b').evaluate((el) => {
        el.textContent = 'ОбозревательМеждународныхПрогнозов'.repeat(3);
      });
      await checkWidths(page);
    } finally {
      release();
    }
    await fits(page);
    expect(
      await page.evaluate(() => Array.from(document.fonts).some((f) => f.status === 'loaded')),
    ).toBe(fonts);
    await checkWidths(page);
    await page.locator('.compare-action').click();
    await page.locator('.price-toggle').click();
    await page.locator('.experiment').click();
    await expect(page.locator('.local-value .digit.changed')).toHaveText('1');
    await checkWidths(page);
    await page.locator('.series-tools summary').click();
    await loadFile(page, 'Open a signed list', { invalid: true });
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.locator('.series-result')).toBeEmpty();
    await checkWidths(page);
    await button(page, 'Clear comparison').click();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await checkWidths(page);

    const { m, scan, notes } = await syntheticSeries();
    await page.goto(`${vault.url}/#verify`);
    await loadFile(page, 'Open author profile', m);
    for (const count of [0, 1, 2, 200]) {
      const rows = notes.slice(0, count);
      await loadFile(page, count === 0 ? 'Import snapshot' : 'Snapshot loaded', {
        ...scan,
        notes: rows,
      });
      await button(page, 'Browse snapshot without disclosures').click();
      await expect(page.locator('.edition')).toHaveText('Zcash testnet snapshot');
      await expect(page.locator('.scope-line')).toContainText('freshness');
      await expect(page.locator('.seq-row')).toHaveCount(count);
      await expect(page.locator('.row-block')).toHaveCount(count);
      if (count)
        await expect(page.locator('.row-block').last()).toHaveText(`Block ${rows[count - 1].height}`);
      await expect(page.locator('.series-result')).toBeEmpty();
      await expect(page.locator('.gap')).toHaveCount(0);
      await checkWidths(page);
      const tools = page.locator('.series-tools summary');
      if (count === 200) await expect(tools).toBeInViewport({ ratio: 1 });
      await tools.click();
      await loadFile(
        page,
        'Open a signed list',
        rows.map((r) => r.memo),
      );
      await expect(page.locator('.series-result')).toContainText(
        count ? 'present in order' : 'Cannot confirm',
      );
      if (count) {
        await loadFile(page, 'Open a signed list', []);
        await expect(page.locator('.gap')).toHaveCount(count);
        await checkWidths(page);
        if (count === 200) {
          await loadFile(
            page,
            'Open a signed list',
            rows.slice(0, -1).map((r) => r.memo),
          );
          // The 200 gaps stay visible until the replacement finishes reading.
          await expect(page.locator('.series-result')).toContainText('№ 0200');
          await expect(page.locator('.gap')).toHaveCount(1);
          await expect(page.locator('.gap .seq-no')).toHaveText('History № 0200');
          const field = page.getByLabel('Record number', { exact: true });
          for (const n of ['0200', '0001']) {
            await field.fill(`№ ${n}`);
            await field.press('Enter');
            await expect(page.locator(`[data-number="${Number(n)}"]`)).toBeFocused();
          }
        }
      } else await expect(page.locator('.empty-list')).toBeVisible();
      await button(page, 'Review inputs').click();
    }
  });
}

test('Price disclosure can reverse mid-transition and keeps both the comparison and keyboard order', async ({
  page,
  vault,
  browserName,
}) => {
  await page.goto(`${vault.url}/#receipt`);
  await page.locator('.compare-action').click();
  await page.evaluate(() => document.fonts.ready);
  const toggle = page.locator('.price-toggle');
  const fold = page.locator('.price-fold');
  await toggle.focus();
  await page.keyboard.press(tabKey(browserName));
  await expect(page.locator('.series-tools summary')).toBeFocused();
  await page.keyboard.press(`Shift+${tabKey(browserName)}`);
  await expect(toggle).toBeFocused();
  await expect(fold).toHaveCSS('transition-duration', '0.18s');
  await expect(toggle.locator('svg')).toHaveCSS('transition-duration', '0.18s');
  // Seek CSS transitions to a deterministic intermediate frame. No sleeps and
  // no dependency on compositor load. A reversal must start at that frame.
  const trace = await toggle.evaluate(async (el) => {
    const btn = el as HTMLButtonElement;
    const panel = document.querySelector<HTMLElement>('.price-fold');
    const icon = el.querySelector('svg');
    if (!panel || !icon) throw new Error('No disclosure');
    const frame = () => ({
      height: panel.getBoundingClientRect().height,
      angle: new DOMMatrix(getComputedStyle(icon).transform).m12,
    });
    const move = async () => {
      btn.click();
      await Promise.resolve();
      return frame();
    };
    const start = frame();
    await move();
    const transitions = [...panel.getAnimations(), ...icon.getAnimations()];
    for (const a of transitions) {
      a.pause();
      a.currentTime = 62;
    }
    const middle = frame();
    const reversing = await move();
    await Promise.all(
      [...panel.getAnimations(), ...icon.getAnimations()].map((a) => a.finished.catch(() => null)),
    );
    const end = frame();
    await move();
    await Promise.all(
      [...panel.getAnimations(), ...icon.getAnimations()].map((a) => a.finished.catch(() => null)),
    );
    const full = frame();
    return { start, middle, reversing, end, full, count: transitions.length };
  });
  expect(trace.count).toBe(2);
  expect(trace.start.height).toBe(0);
  expect(trace.end.height).toBe(0);
  expect(trace.middle.height).toBeGreaterThan(0);
  expect(trace.middle.height).toBeLessThan(trace.full.height);
  expect(trace.middle.angle).toBeGreaterThan(0);
  expect(trace.middle.angle).toBeLessThan(1);
  expect(Math.abs(trace.middle.height - trace.reversing.height)).toBeLessThan(1);
  expect(Math.abs(trace.middle.angle - trace.reversing.angle)).toBeLessThan(0.02);
  await page.keyboard.press(tabKey(browserName));
  await expect(page.locator('.experiment')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.digit.changed')).toHaveText('1');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await toggle.click();
  await expect(toggle).toContainText('+0.01 USD');
  await expect(fold).toHaveCSS('height', '0px');
  await toggle.click();
  await expect(page.locator('.decision')).toContainText('The amount in the copy differs');
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
  await expect(page.locator('.gap')).toHaveCount(1);
});
