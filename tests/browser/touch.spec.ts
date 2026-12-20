import { expect, type Page } from '@playwright/test';
import { button, example, fits, loadFile, navigate, test } from './setup.ts';

async function targets(page: Page) {
  await fits(page);
  const issues = await page.evaluate(() => {
    const bounds = document.querySelector('dialog[open]') ?? document;
    return Array.from(
      bounds.querySelectorAll<HTMLElement>('button,summary,select,input:not([type=hidden]),a[href]'),
    ).flatMap((el) => {
      if (!el.getClientRects().length || el.classList.contains('skip')) return [];
      const target = el.closest('label') ?? el;
      const { width, height } = target.getBoundingClientRect();
      if (width >= 43.99 && height >= 43.99) return [];
      return [{ name: el.getAttribute('aria-label') || el.textContent?.slice(0, 30), width, height }];
    });
  });
  expect(issues).toEqual([]);
}

test.describe('compact layouts and touch targets', () => {
  test.use({ hasTouch: true });
  for (const lang of ['en', 'ru']) {
    test(`${lang} · controls retain a 44 px target, content reflows at twice the text size`, async ({
      page,
      vault,
    }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`${vault.url}/#receipt`);
      await page.locator('.compare-action').waitFor();
      if (lang === 'ru') await page.locator('.lang').tap();
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await targets(page);
      await page.locator('.compare-action').tap();
      await page.locator('.price-toggle').tap();
      await page.locator('.experiment').tap();
      await page.locator('.series-tools summary').tap();
      await page.locator('.technical summary').tap();
      await page.locator('.zingo summary').tap();
      await page.locator('.seq-row').last().tap();
      for (const width of [320, 390, 768]) {
        await page.setViewportSize({ width, height: 844 });
        await targets(page);
        await page.evaluate(() => {
          document.documentElement.style.fontSize = '200%';
        });
        await targets(page);
        await page.evaluate(() => {
          document.documentElement.style.fontSize = '';
        });
      }
      const list = lang === 'ru' ? 'Открыть подписанный список' : 'Open a signed list';
      const [first, second] = example('series');
      await loadFile(page, list, [first, second, second]);
      await expect(page.locator('.extra-positions')).toContainText('№ 0002');
      await loadFile(page, list, { list: [] });
      await expect(page.locator('.list-feedback [role=alert]')).toBeVisible();
      await page.locator('.series-tools summary').tap();
      await expect(page.locator('.previous-issues .extra-positions')).toContainText('№ 0002');
      for (const width of [320, 390, 768]) {
        await page.setViewportSize({ width, height: 844 });
        await page.evaluate(() => {
          document.documentElement.style.fontSize = '200%';
        });
        await targets(page);
        await page.evaluate(() => {
          document.documentElement.style.fontSize = '';
        });
        await targets(page);
      }
      const chooser = page.waitForEvent('filechooser');
      await page.locator('.list-feedback button').tap();
      await (await chooser).setFiles('examples/truncated.json');
      await expect(page.locator('.gap .seq-no')).toContainText('№ 0002');
      await expect(page.locator('.list-feedback')).toHaveCount(0);
      await page.locator('.network').tap();
      await targets(page);
      await page.keyboard.press('Escape');
      await navigate(page, lang === 'ru' ? 'Создать' : 'Create');
      await targets(page);
      await page.locator('.compose .main-cta').tap();
      await page.locator('.review').waitFor();
      await targets(page);
      await navigate(page, lang === 'ru' ? 'Проверить' : 'Verify');
      await targets(page);
      await button(page, lang === 'ru' ? 'Меню' : 'Menu').tap();
      await targets(page);
    });
  }
});
