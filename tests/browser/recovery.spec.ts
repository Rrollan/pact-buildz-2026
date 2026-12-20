import { expect, type Page } from '@playwright/test';
import { asFile, button, example, fits, loadFile, tabKey, test } from './setup.ts';

const full = example('series');
const oversized = ['x'.repeat(513)];

async function fileByKey(page: Page, label: string, file: unknown) {
  const dialog = page.waitForEvent('filechooser');
  await button(page, label).press('Enter');
  await (await dialog).setFiles(asFile(file));
}

for (const lang of ['ru', 'en']) {
  const t = (en: string, ru: string) => (lang === 'ru' ? ru : en);
  const open = t('Open a signed list', 'Открыть подписанный список');
  const clear = t('Clear comparison', 'Убрать сравнение');
  const original = t('Save signed list', 'Сохранить список');
  const match = t('present in order', 'идут по порядку');
  const compare = t('Compare list', 'Сверить список');
  const retry = t('Try another file', 'Выбрать другой файл');
  const again = t('Retry', 'Повторить');
  const unavailable = t('The example is temporarily unavailable.', 'Пример временно недоступен.');
  const unreadable = t('Could not read the example data.', 'Не удалось прочитать данные примера.');
  const locale = lang === 'ru' ? 'ru-RU' : 'en-GB';

  for (const reducedMotion of ['no-preference', 'reduce'] as const) {
    const viewport = lang === 'ru' ? { width: 390, height: 844 } : { width: 1280, height: 720 };
    test.describe(`recovery · ${lang} · ${reducedMotion}`, () => {
      test.use({ locale, reducedMotion, viewport });
      test('clearing with Enter or Space returns visible focus to the same picker and preserves Tab order', async ({
        page,
        vault,
        browserName,
      }) => {
        await page.goto(`${vault.url}/#receipt`);
        const tools = page.locator('.series-tools summary');
        const result = page.locator('.series-result');
        const picker = button(page, open);
        await tools.press('Enter');
        for (const key of ['Enter', 'Space']) {
          await fileByKey(page, open, full);
          await expect(result).toContainText(match);
          if (key === 'Space') {
            await fileByKey(page, open, oversized);
            await expect(page.locator('.list-feedback [role=alert]')).toBeVisible();
            await expect(result).toBeEmpty();
          }
          await expect(picker).toBeFocused();
          await page.keyboard.press(tabKey(browserName));
          await expect(button(page, clear)).toBeFocused();
          await page.keyboard.press(key);
          await expect(button(page, clear)).toHaveCount(0);
          await expect(picker).toBeFocused();
          await expect(picker).toBeInViewport({ ratio: 1 });
          expect(
            await picker.evaluate(
              (e) => e.matches(':focus-visible') && getComputedStyle(e).outlineStyle !== 'none',
            ),
          ).toBe(true);
          await expect(page.locator('.series-result')).toBeEmpty();
          await expect(page.locator('.list-feedback')).toHaveCount(0);
          await page.keyboard.press(tabKey(browserName));
          await expect(button(page, original)).toBeFocused();
          await page.keyboard.press(`Shift+${tabKey(browserName)}`);
          await expect(picker).toBeFocused();
        }
        await fileByKey(page, open, full);
        await expect(result).toContainText(match);
        await tools.focus();
        await button(page, clear).evaluate((el) => (el as HTMLButtonElement).click());
        await expect(button(page, clear)).toHaveCount(0);
        await expect(tools).toBeFocused();
      });

      test('a 502 HTML response never reaches the reader and only Retry reveals the example', async ({
        page,
        vault,
      }) => {
        let calls = 0;
        await page.route('**/examples/receipt.json', (route) =>
          ++calls === 1
            ? route.fulfill({
                status: 502,
                contentType: 'text/html',
                body: '<html>Bad Gateway</html>',
              })
            : route.continue(),
        );
        await page.goto(`${vault.url}/#receipt`);
        await expect(page.locator('.startup [role=alert]')).toHaveText(unavailable);
        await expect(page.locator('body')).not.toContainText(/Bad Gateway|SyntaxError|JSON|<html>|502/i);
        await expect(page.locator('.decision,.seq-row,.series-result,.compare-action')).toHaveCount(0);
        await expect(button(page, again)).toBeEnabled();
        expect(calls).toBe(1);
        await fits(page);
        await button(page, again).press('Enter');
        await expect(page.locator('.seq-row')).toHaveCount(2);
        await expect(page.locator('.series-result')).toBeEmpty();
        await expect(page.locator('[role=alert]')).toHaveCount(0);
        await expect(button(page, compare)).toBeInViewport({ ratio: 1 });
        await expect(button(page, compare)).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(page.locator('.gap .seq-no')).toContainText('№ 0002');
        expect(calls).toBe(2);
      });

      test('the first row stays put on a 513-character entry and after a valid retry', async ({
        page,
        vault,
      }) => {
        await page.goto(`${vault.url}/#receipt`);
        const tools = page.locator('.series-tools summary');
        const result = page.locator('.series-result');
        const row = page.locator('.seq-row').first();
        const y = async () => {
          await page.evaluate(async () => {
            await document.fonts.ready;
            window.scrollTo(0, 0);
          });
          await fits(page);
          return row.evaluate((el) => el.getBoundingClientRect().top + scrollY);
        };
        await tools.click();
        await loadFile(page, open, full);
        await expect(result).toContainText(match);
        await tools.click();
        const before = await y();
        await tools.click();
        await loadFile(page, open, oversized);
        await expect(page.locator('.list-feedback [role=alert]')).toBeVisible();
        await tools.click();
        await expect(result).toBeEmpty();
        await expect(page.locator('.series')).not.toContainText(match);
        await expect(page.locator('.series-head')).toContainText(
          t('Previous list', 'Предыдущий список'),
        );
        expect(Math.abs((await y()) - before)).toBeLessThanOrEqual(1);
        await loadFile(page, retry, full);
        await expect(result).toContainText(match);
        await expect(page.locator('.list-feedback')).toHaveCount(0);
        expect(Math.abs((await y()) - before)).toBeLessThanOrEqual(1);
      });
    });
  }

  test.describe(`small screens and service responses · ${lang}`, () => {
    test.use({ locale, viewport: { width: 320, height: 700 } });
    test('a second failure keeps Retry focused and a slow recovery respects a new focus', async ({
      page,
      vault,
    }) => {
      const endpoint = '**/examples/receipt.json';
      await page.route(endpoint, (route) => route.fulfill({ status: 502, body: '' }), { times: 2 });
      await page.goto(`${vault.url}/#receipt`);
      const retryButton = button(page, again);
      await expect(retryButton).toBeVisible();
      const response = page.waitForResponse(endpoint);
      await retryButton.press('Enter');
      expect((await response).status()).toBe(502);
      await expect(page.locator('.startup [role=alert]')).toHaveText(unavailable);
      await expect(retryButton).toBeFocused();
      let release = () => {};
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route(endpoint, async (route) => {
        await gate;
        await route.continue();
      });
      const next = page.locator('.brand');
      try {
        await page.keyboard.press('Space');
        await expect(page.locator('.startup [role=status]')).toBeVisible();
        await expect(page.locator('.seq-row,.decision,.series-result')).toHaveCount(0);
        await next.focus();
      } finally {
        release();
      }
      await expect(page.locator('.seq-row')).toHaveCount(2);
      await expect(next).toBeFocused();
    });
    test('the previous heading fits at 320 px, including with double text size', async ({
      page,
      vault,
    }) => {
      await page.goto(`${vault.url}/#receipt`);
      const tools = page.locator('.series-tools summary');
      await tools.click();
      await loadFile(page, open, full);
      await expect(page.locator('.series-result')).toContainText(match);
      await loadFile(page, open, oversized);
      await expect(button(page, retry)).toBeVisible();
      await tools.click();
      const heading = page.locator('.sequence-columns > span').first();
      for (const scale of [100, 200]) {
        await page.evaluate((n) => {
          document.documentElement.style.fontSize = `${n}%`;
        }, scale);
        await fits(page);
        await expect(heading).toHaveText(t('Previous list', 'Предыдущий список'));
        const rect = await heading.evaluate((el) => {
          const text = document.createRange();
          text.selectNodeContents(el);
          const cells = el.parentElement?.children;
          if (!cells?.[1]) throw new Error('Missing adjacent history column');
          return {
            left: text.getBoundingClientRect().left,
            right: text.getBoundingClientRect().right,
            bottom: text.getBoundingClientRect().bottom,
            next: cells[1].getBoundingClientRect().left,
            edge: el.getBoundingClientRect().bottom,
          };
        });
        expect(rect.left).toBeGreaterThanOrEqual(0);
        expect(rect.right).toBeLessThanOrEqual(rect.next + 1);
        expect(rect.bottom).toBeLessThanOrEqual(rect.edge + 1);
      }
      await loadFile(page, retry, full);
      await expect(page.locator('.series-result')).toContainText(match);
      await fits(page);
    });

    test('blank and malformed responses get a short explanation and normal JSON diagnostics survive', async ({
      page,
      vault,
    }) => {
      for (const [status, contentType, body, reason] of [
        [200, 'application/json', '', unreadable],
        [204, 'application/json', '', unreadable],
        [200, 'application/json', '<html>Bad Gateway</html>', unreadable],
        [200, 'application/json', 'null', unreadable],
        [200, 'application/json', '[]', unreadable],
        [200, 'application/json', '{}', t('Invalid scan metadata.', 'Неверные данные снимка.')],
        [
          200,
          'application/json',
          JSON.stringify({ error: 'Example file not installed.' }),
          t('Example file not installed.', 'Файл примера отсутствует. Проверьте установку.'),
        ],
        [502, 'text/plain', '', unavailable],
        [502, 'application/json', JSON.stringify({ error: '<html>Bad Gateway</html>' }), unavailable],
        [
          502,
          'application/json',
          JSON.stringify({
            error: 'Signed content matches. Chain inclusion and completeness require a live scan.',
          }),
          unavailable,
        ],
        [502, 'application/json', JSON.stringify({ error: 'constructor' }), unavailable],
        [
          500,
          'application/json',
          JSON.stringify({ error: 'Vault unavailable. Check your local setup.' }),
          t(
            'Vault unavailable. Check your local setup.',
            'Журнал недоступен. Проверьте локальную установку.',
          ),
        ],
        [
          404,
          'application/json',
          JSON.stringify({ error: 'Example file not installed.' }),
          t('Example file not installed.', 'Файл примера отсутствует. Проверьте установку.'),
        ],
        [
          429,
          'application/json',
          JSON.stringify({ error: 'Too many requests. Wait one minute.' }),
          t('Too many requests. Wait one minute.', 'Слишком много запросов. Подождите минуту.'),
        ],
      ] as const) {
        await page.route(
          '**/examples/receipt.json',
          (route) => route.fulfill({ status, contentType, body }),
          { times: 1 },
        );
        await page.goto(`${vault.url}/#receipt`);
        await expect(page.locator('.startup [role=alert]')).toHaveText(reason);
        await expect(page.locator('.seq-row,.decision,.series-result')).toHaveCount(0);
        await expect(button(page, again)).toBeEnabled();
        await fits(page);
        await button(page, again).click();
        await expect(page.locator('.seq-row')).toHaveCount(2);
        await expect(button(page, compare)).toBeEnabled();
      }
    });
  });
}
