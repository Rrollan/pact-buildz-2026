import { AxeBuilder } from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { when } from '../../src/ui/client.ts';
import { amount } from '../../src/ui/language.ts';
import { button, example, fits, loadFile, save, test } from './setup.ts';

const disclosed = example('reveal');
async function targetSizes(page: Page) {
  await fits(page);
  expect(
    await page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLElement>('button:not(.skip),summary'))
        .filter((el) => {
          const { width, height } = el.getBoundingClientRect();
          return !!(width || height) && (width < 43.99 || height < 43.99);
        })
        .map((el) => el.className),
    ),
  ).toEqual([]);
}

for (const lang of ['ru', 'en'] as const) {
  const t = (en: string, ru: string) => (lang === 'ru' ? ru : en);
  const locale = t('en-GB', 'ru-RU');
  const open = t('Check example', 'Проверить пример');
  const copy = t('Restore in copy', 'Вернуть в копию');
  const undo = t('Remove from copy', 'Убрать из копии');
  const patch = t('Add 1 cent to the copy', 'Прибавить 1 цент к копии');
  const restore = t('Restore original', 'Вернуть оригинал');
  test.describe(`first look · ${lang}`, () => {
    test.use({
      locale,
      viewport: lang === 'ru' ? { width: 390, height: 844 } : { width: 705, height: 738 },
      hasTouch: true,
    });
    test('the public condition is visible before a click and opens a genuine, reversible comparison', async ({
      page,
      vault,
    }) => {
      const unexpected: string[] = [];
      page.on('request', (req) => {
        if (
          req.method() !== 'GET' ||
          (!req.url().startsWith(`${vault.url}/`) && !req.url().startsWith('blob:'))
        )
          unexpected.push(req.method());
      });
      await page.goto(vault.url);
      const pub = page.locator('.publication');
      await expect(pub).toHaveAttribute('aria-expanded', 'false');
      for (const label of [
        t('Beacon', 'Маяк'),
        'BTC/USD',
        '≥',
        t('$100,000', '100 000 $'),
        when(disclosed.deadline, lang),
      ])
        await expect(pub).toContainText(label);
      await expect(page.locator('main')).not.toContainText(/0001|0002|4762768|4762832|PV1|Zcash/);
      await expect(page.locator('.seq-row,.series-result,.ledger,.decision,.compose')).toHaveCount(0);
      for (const [width, height] of [
        [320, 700],
        [390, 844],
        [705, 738],
        [1280, 720],
        [1440, 900],
      ]) {
        await page.setViewportSize({ width, height });
        await targetSizes(page);
        for (const item of [
          button(page, t('Create a forecast', 'Создать прогноз')),
          button(page, open),
          pub,
        ])
          await expect(item).toBeInViewport({ ratio: 1 });
      }
      await page.setViewportSize({ width: 390, height: 844 });
      await pub.press('Enter');
      await expect(pub).toHaveAttribute('aria-expanded', 'true');
      await expect(page.locator('.origin')).toContainText('Zcash testnet');
      for (const [width, height] of [
        [320, 700],
        [390, 844],
        [705, 738],
        [1280, 720],
      ]) {
        await page.setViewportSize({ width, height });
        await expect(button(page, open)).toBeInViewport({ ratio: 1 });
      }
      await page.setViewportSize({ width: 390, height: 844 });
      await pub.press('Space');
      await expect(page.locator('.origin')).toBeHidden();
      await button(page, open).tap();
      await expect(page.locator('.first-record')).toContainText('№ 0001');
      await expect(page.locator('.first-record')).toContainText('BTC/USD');
      await expect(page.locator('.first-record')).toContainText(when(disclosed.deadline, lang));
      const last = page.locator('.second-record');
      await expect(last).toContainText('№ 0002');
      await expect(last).toContainText(t('Price hidden', 'Цена скрыта'));
      const reportSizes = [
        [320, 700],
        [390, 844],
        [705, 738],
        [705, 640],
        [1280, 640],
        [1280, 720],
        [1440, 900],
      ];
      for (const [width, height] of reportSizes) {
        await page.setViewportSize({ width, height });
        await expect(button(page, patch)).toBeInViewport({ ratio: 1 });
        await expect(page.locator('.proof-door')).toBeInViewport({ ratio: 1 });
        const buttonBox = await button(page, copy).boundingBox();
        const edge = await last.boundingBox();
        expect(
          buttonBox && edge && edge.x + edge.width - buttonBox.x - buttonBox.width,
        ).toBeGreaterThanOrEqual(12);
      }
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(page.locator('.verdict-copy')).toContainText(t('We removed', 'мы убрали'));
      await expect(page.locator('.proof-door')).toContainText('Zcash testnet');
      await expect(page.locator('.seq-row,.facts')).toHaveCount(0);
      await targetSizes(page);
      await button(page, copy).press('Enter');
      await expect(button(page, undo)).toBeFocused();
      await expect(last).toHaveAttribute('data-included', 'true');
      await expect(last).toContainText(t('Price hidden', 'Цена скрыта'));
      await button(page, undo).press('Space');
      await expect(button(page, copy)).toBeFocused();
      await expect(last).toHaveAttribute('data-included', 'false');
      await button(page, copy).tap();
      await button(page, patch).press('Enter');
      await expect(button(page, restore)).toBeFocused();
      await expect(page.locator('.entries')).toHaveCount(0);
      const numbers = page.locator('.prices dd');
      await expect(numbers).toHaveCount(2);
      await expect(numbers.first()).toContainText(amount(disclosed.cents, lang));
      await expect(numbers.last()).toContainText(amount(String(BigInt(disclosed.cents) + 1n), lang));
      await expect(page.locator('.prices .digit.changed')).toHaveText('1');
      await expect(page.locator('.prices .digit.changed')).toHaveCSS(
        'text-decoration-line',
        'underline',
      );
      await targetSizes(page);
      for (const [width, height] of reportSizes) {
        await page.setViewportSize({ width, height });
        await expect(page.locator('.proof-door')).toBeInViewport({ ratio: 1 });
      }
      await page.setViewportSize({ width: 390, height: 844 });
      const left = await numbers.first().boundingBox();
      const right = await numbers.last().boundingBox();
      expect(left?.x).toEqual(right?.x);
      expect(left?.y).toBeLessThan(right?.y ?? 0);
      const url = page.url();
      await page.reload();
      await expect(page.locator('.prices .digit.changed')).toHaveText('1');
      await page.locator('.lang').tap();
      await expect(page.locator('.prices .digit.changed')).toHaveText('1');
      await expect(page.locator('.prices dd').last()).toContainText(t('100 000,01', '100,000.01'));
      await page.locator('.lang').tap();
      await page.locator('.proof-door').tap();
      await expect(page.locator('.series-result')).toContainText(
        t('present in order', 'идут по порядку'),
      );
      await expect(page.locator('.decision')).toContainText(
        t('amount in the copy differs', 'в копии не совпала'),
      );
      await expect(page.locator('.row-block')).toHaveCount(2);
      await page.setViewportSize({ width: 320, height: 700 });
      await expect(page.locator('.row-status').first()).toHaveText(
        t('Price changed in copy', 'Цена в копии изменена'),
      );
      await expect(page.locator('.row-status').first()).toBeInViewport({ ratio: 1 });
      await expect(page.locator('.series-result')).toBeInViewport({ ratio: 1 });
      await page.setViewportSize(
        lang === 'ru' ? { width: 390, height: 844 } : { width: 705, height: 738 },
      );
      await expect(page.locator('.row-block').first()).toContainText(
        String(example('receipt').notes[0].height),
      );
      await expect(page.locator('.row-block').last()).toContainText(
        String(example('receipt').notes[1].height),
      );
      await page.locator('.reader .back').click();
      await expect(page).toHaveURL(url);
      await button(page, restore).click();
      await expect(button(page, undo)).toBeVisible();
      await page.goBack();
      await expect(page.locator('.prices .digit.changed')).toHaveText('1');
      await page.goForward();
      await expect(button(page, undo)).toBeVisible();
      await page.locator('.proof-door').click();
      await page.locator('.series-tools summary').click();
      expect(await save(page, t('Save signed list', 'Сохранить список'))).toEqual(example('series'));
      await loadFile(page, t('Open a signed list', 'Открыть подписанный список'), []);
      await expect(page.locator('.gap')).toHaveCount(2);
      await expect(page.locator('.series-result')).not.toContainText(
        t('present in order', 'идут по порядку'),
      );
      await page.reload();
      await expect(page.locator('.series-result')).toBeEmpty();
      await expect(page.locator('.setup')).toContainText(t('Open a list', 'Откройте список'));
      await expect(page.locator('.gap')).toHaveCount(0);
      await expect(page.locator('.copy-slot')).toContainText(['№ 0001', '№ 0002']);
      expect(unexpected).toEqual([]);
    });
    test('the lesson remains readable without artwork, at 200% and with reduced motion', async ({
      page,
      vault,
    }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.route('**/art/*', (r) => r.abort());
      await page.goto(vault.url);
      for (const [selector, next] of [
        ['.front', '.front-actions'],
        ['.entries', '.experiment-price'],
        ['.prices', '.experiment-price'],
      ]) {
        await page.locator(selector).waitFor();
        await page.evaluate(() => document.fonts.ready);
        expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
        const audit = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
          .analyze();
        expect(
          audit.violations.map((v) => [v.id, v.nodes.map((n) => [n.target, n.failureSummary])]),
        ).toEqual([]);
        for (const width of [320, 705, 1280]) {
          await page.setViewportSize({ width, height: 740 });
          await page.evaluate(() => {
            document.documentElement.style.fontSize = '200%';
          });
          await targetSizes(page);
          await page.evaluate(() => {
            document.documentElement.style.fontSize = '';
          });
        }
        if (selector === '.front') await button(page, open).press('Enter');
        else await page.locator(next).click();
      }
    });
  });
}

test('a bad or revoked sample never leaves a fictional verdict behind', async ({ page, vault }) => {
  await page.route('**/examples/reveal.json', (r) => r.fulfill({ json: example('changed') }), {
    times: 1,
  });
  await page.goto(vault.url);
  await expect(page.locator('.startup [role=alert]')).toBeVisible();
  await expect(page.locator('.front,.readout')).toHaveCount(0);
  await button(page, 'Retry').press('Enter');
  await expect(button(page, 'Check example')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.entries')).toBeVisible();
  await page.route('**/examples/receipt.json', (r) =>
    r.fulfill({ status: 502, body: '<html>Internal</html>' }),
  );
  await page.reload();
  await expect(page.locator('.startup [role=alert]')).toBeVisible();
  await expect(page.locator('.front,.readout,.series-result')).toHaveCount(0);
  await expect(page.locator('.startup')).not.toContainText('Internal');
  await page.locator('.startup').getByRole('button', { name: 'Check a file' }).click();
  await expect(page.locator('.import-page')).toBeVisible();
});

// Hold the next *completed* calculation. Its real value is unchanged. This
// makes a quick switch of record or screen reproducible without a clock mock.
async function delayResult(page: Page) {
  await page.evaluate(() => {
    const service = crypto.subtle;
    const calculate = service.digest.bind(service);
    service.digest = async (...args) => {
      service.digest = calculate;
      const result = await calculate(...args);
      document.documentElement.dataset.held = 'yes';
      await new Promise<void>((resolve) => {
        window.addEventListener('continue-check', () => resolve(), { once: true });
      });
      delete document.documentElement.dataset.held;
      return result;
    };
  });
}
test('an edit in flight cannot replace newer evidence or a different list', async ({ page, vault }) => {
  await page.goto(`${vault.url}/#example/gap`);
  const edit = page.locator('.experiment-price');
  const release = async () => {
    await page.evaluate(() => window.dispatchEvent(new Event('continue-check')));
    await page.waitForFunction(() => !document.documentElement.dataset.held);
  };
  await edit.waitFor();
  await delayResult(page);
  await edit.click();
  await page.waitForFunction(() => document.documentElement.dataset.held);
  await page.locator('.toggle').click();
  await release();
  await expect(edit).toHaveAttribute('aria-disabled', 'false');
  await expect(page).toHaveURL(/#example\/full$/);
  await expect(page.locator('.second-record')).toHaveAttribute('data-included', 'true');
  await delayResult(page);
  await edit.click();
  await page.waitForFunction(() => document.documentElement.dataset.held);
  await page.locator('.proof-door').click();
  await release();
  await page.locator('.price-toggle').click();
  await expect(page.locator('.experiment')).toHaveAttribute('aria-disabled', 'false');
  await expect(page).toHaveURL(/#receipt\/full$/);
  await expect(page.locator('.series-result')).toContainText('present in order');
  await expect(page.locator('.value .digit.changed')).toHaveCount(0);
  await page.locator('.experiment').click();
  await expect(page.locator('.value .digit.changed')).toHaveText('1');
  await page.reload();
  await expect(page.locator('.value .digit.changed')).toHaveText('1');
  await page.locator('.series-tools summary').click();
  await loadFile(page, 'Open a signed list', ['x'.repeat(513)]);
  await expect(page.getByRole('alert')).toContainText('New file rejected');
  await page.reload();
  await expect(page.locator('.series-result')).toBeEmpty();
  await expect(page.locator('.value .digit.changed')).toHaveText('1');
  await page.locator('.compare-action').click();
  await expect(page.locator('.series-result')).toContainText('omits № 0002');
  await page.locator('.compare-action').click();
  await page.reload();
  await expect(page.locator('.series-result')).toContainText('present in order');
});

test('a failed calculation withdraws the previous result until retry', async ({ page, vault }) => {
  await page.goto(`${vault.url}/#example/full`);
  await page.locator('.entries').waitFor();
  await page.evaluate(() => {
    const calculate = crypto.subtle.digest.bind(crypto.subtle);
    crypto.subtle.digest = async () => {
      crypto.subtle.digest = calculate;
      throw new Error('untrusted browser detail');
    };
  });
  await page.locator('.experiment-price').click();
  await expect(page.getByRole('alert')).toHaveText('Could not read the example data.');
  await expect(page.locator('.entries,.decision,.series-result')).toHaveCount(0);
  await button(page, 'Retry').click();
  await expect(page.locator('.second-record')).toHaveAttribute('data-included', 'true');
  await page.locator('.experiment-price').click();
  await expect(page.locator('.prices .digit.changed')).toHaveText('1');
});
test('file directions and help distinguish a snapshot from an independent network check', async ({
  page,
  vault,
}) => {
  await page.goto(`${vault.url}/#verify`);
  await expect(page.locator('.import-page .lead')).toContainText(
    'Ask the author for their public files',
  );
  await expect(page.locator('.chosen,.hash,.kicker')).toHaveCount(0);
  await expect(button(page, 'Open author profile')).toBeVisible();
  await button(page, 'How it works').click();
  await expect(page.getByRole('dialog')).toContainText('Checking the time requires a fresh scan');
  await page.keyboard.press('Escape');
  await expect(button(page, 'How it works')).toBeFocused();
  await button(page, 'Check example').click();
  await page.locator('.experiment-price').click();
  await expect(page.locator('.prices .digit.changed')).toHaveText('1');
  await page.locator('.proof-door').click();
  await expect(button(page, 'Back to example')).toBeVisible();
  await button(page, 'Home').click();
  await expect(page.locator('.publication')).toBeVisible();
  await page.goBack();
  await expect(page.locator('.row-status').first()).toHaveAttribute('data-state', 'Edited');
  await button(page, 'Back to example').click();
  await expect(page.locator('.prices .digit.changed')).toHaveText('1');
});
test('the mobile menu remains the focus destination when a second panel replaces it', async ({
  page,
  vault,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(vault.url);
  const menu = button(page, 'Menu');
  const close = button(page, 'Close dialog');
  for (const target of ['How it works', 'Profile and network']) {
    await menu.click();
    await expect(close).toBeFocused();
    await button(page, target).click();
    await expect(page.locator('.nav-menu')).toHaveCount(0);
    await expect(close).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menu).toBeFocused();
  }
});
