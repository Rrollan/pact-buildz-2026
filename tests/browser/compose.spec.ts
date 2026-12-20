import { expect, type Page } from '@playwright/test';
import { asFile, button, fits, loadFile, navigate, save, tabKey, test } from './setup.ts';

const sizes = [
  [320, 700],
  [390, 844],
  [705, 738],
  [1280, 720],
] as const;

async function checkLayout(page: Page, selector: '.compose' | '.review') {
  const panel = page.locator(selector);
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    for (const size of ['100%', '200%']) {
      await page.evaluate((value) => {
        document.documentElement.style.fontSize = value;
      }, size);
      await fits(page);
      const problems = await panel.evaluate((el) => {
        const screen = el.getBoundingClientRect();
        return [...el.querySelectorAll('button, input:not([type=file]), select')].flatMap((control) => {
          if (control.closest('details:not([open])')) return [];
          const box = control.getBoundingClientRect();
          return box.width < 44 ||
            box.height < 44 ||
            box.left < screen.left - 1 ||
            box.right > screen.right + 1
            ? [`${control.tagName}.${control.className}`]
            : [];
        });
      });
      expect(problems, `${selector} at ${width}px and ${size} text`).toEqual([]);
      if (size === '100%')
        await expect(panel.locator('.button.primary')).toBeInViewport({ ratio: 0.95 });
    }
  }
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '';
  });
}

for (const locale of ['ru-RU', 'en-GB']) {
  test.describe(`Author · ${locale}`, () => {
    test.use({ locale, reducedMotion: 'reduce' });
    const ru = locale === 'ru-RU';
    const t = (en: string, russian: string) => (ru ? russian : en);
    const prepare = t('Continue', 'Дальше');
    const saveFile = t('Save recovery file', 'Скачать файл');

    test('the live sentence and recovery steps reflow without losing touch targets', async ({
      page,
      vault,
    }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`${vault.url}/#seal`);
      const form = page.locator('.compose');
      await expect(form).not.toContainText(t('Practice', 'Тренировка'));
      await expect(form).toContainText(t('30–90 s', '30–90 с'));
      await checkLayout(page, '.compose');
      const shortcut = button(page, t('Set a short deadline 30–90 s', 'Короткий срок 30–90 с'));
      const before = await page.evaluate(() => Date.now());
      await shortcut.getByText(t('30–90 s', '30–90 с')).click();
      const at = Date.parse((await form.locator('output time').getAttribute('datetime')) ?? '');
      const after = await page.evaluate(() => Date.now());
      expect(at).toBeGreaterThanOrEqual(before + 30_000);
      expect(at).toBeLessThanOrEqual(after + 90_000);
      await page.locator('.deadline-edit summary').click();
      await page.getByLabel(t('Observation date in UTC', 'Дата наблюдения в UTC')).fill('2032-09-30');
      await button(page, prepare).click();
      await expect(page.locator('.review .lead')).toContainText(t('secret', 'секрет'));
      await expect(page.locator('.review .lead')).toContainText(t('cannot reveal', 'не получится'));
      await expect(page.locator('main .stamp')).toHaveCount(0);
      await checkLayout(page, '.review');
      const file = await save(page, saveFile);
      await loadFile(page, t('Reopen saved file', 'Выбрать файл'), file);
      await expect(button(page, t('Save forecast', 'Сохранить прогноз'))).toBeEnabled();
      await expect(page.locator('.seal-warning')).toContainText(t('no transfer', 'без перевода'));
      await checkLayout(page, '.review');
    });

    test('local errors identify price and date, and corrected fields produce the exact file', async ({
      page,
      vault,
    }) => {
      const posts: string[] = [];
      page.on('request', (request) => {
        if (request.method() === 'POST') posts.push(request.url());
      });
      await page.goto(`${vault.url}/#seal`);
      const price = page.getByLabel(t('Price in USD', 'Цена в USD'));
      await page.locator('.deadline-edit summary').click();
      const date = page.getByLabel(t('Observation date in UTC', 'Дата наблюдения в UTC'));
      const time = page.getByLabel(t('Observation time in UTC', 'Время наблюдения в UTC'));
      const preview = page.locator('output.sentence');
      await page.getByLabel(t('Asset', 'Актив'), { exact: true }).selectOption('ZEC');
      await page.getByLabel(t('Direction', 'Условие')).selectOption('lt');
      await expect(preview).toContainText('ZEC');
      await price.fill('');
      await date.fill('2001-01-01');
      await time.fill('22:31');
      await button(page, prepare).click();
      await expect(price).toBeFocused();
      await expect(price).toHaveAccessibleDescription(t('Enter a price in USD.', 'Укажите цену в USD.'));
      await expect(date).toHaveAccessibleDescription(
        t('Choose a future date.', 'Выберите дату в будущем.'),
      );
      await expect(page.getByRole('alert')).toHaveCount(2);
      await price.fill('1000000000000.00');
      await expect(price).toHaveAccessibleDescription(/12/);
      await expect(price).toHaveValue('1000000000000.00');
      await expect(preview).not.toContainText('100,000');
      await price.fill('12.345');
      await expect(price).toHaveAttribute('aria-invalid', 'true');
      await price.fill('18.55');
      await expect(preview).toContainText(t('below $18.55', 'ниже 18,55'));
      await button(page, prepare).click();
      await expect(date).toBeFocused();
      await date.fill('2032-09-30');
      await expect(page.locator('.time-tools')).toContainText('03:31');
      await expect(preview).toContainText('22:31 UTC');
      await time.fill('');
      await expect(time).toHaveAttribute('aria-invalid', 'true');
      await expect(preview.locator('time')).toHaveCount(0);
      await time.fill('22:31');
      await price.fill(t('999999999999.99', '999999999999,99'));
      await expect(preview).toContainText(t('$999,999,999,999.99', '999 999 999 999,99 $'));
      await expect(page.getByRole('alert')).toHaveCount(0);
      await price.press('Enter');
      await expect(page.locator('.review h1')).toBeFocused();
      const recovery = await save(page, saveFile);
      expect(recovery.cents).toBe('99999999999999');
      expect(recovery.deadline).toBe('2032-09-30T22:31:00Z');
      expect(recovery.asset).toBe('ZEC');
      expect(recovery.comparison).toBe('lt');
      expect(posts).toEqual([]);
    });
  });
}

test('keyboard focus follows note and recovery actions, and a replacement revokes a match', async ({
  page,
  vault,
  browserName,
}) => {
  await page.goto(`${vault.url}/#seal`);
  await page.locator('.resume summary').click();
  const add = button(page, 'Add a private note');
  await add.press('Enter');
  const note = page.getByLabel('Private note', { exact: true });
  await expect(note).toBeFocused();
  await note.fill('Keep this draft local');
  await page.keyboard.press(tabKey(browserName));
  await expect(button(page, 'Remove note')).toBeFocused();
  await page.keyboard.press('Space');
  await expect(add).toBeFocused();
  await add.press('Enter');
  await note.fill('Keep this draft local');
  await note.press('Enter');
  const original = await save(page, 'Save recovery file');
  const reopen = button(page, 'Reopen saved file');
  const submit = button(page, 'Save forecast');
  const choice = page.waitForEvent('filechooser', { timeout: 10_000 });
  await expect(reopen).toBeFocused();
  await reopen.press('Enter');
  await (await choice).setFiles(asFile(original));
  await expect(submit).toBeEnabled();
  await expect(page.locator('.copy-status')).toContainText('Recovery matched');
  await expect(page.locator('.review .lead')).toContainText('public copy');
  await page.locator('.file-actions summary').click();
  await loadFile(page, 'Reopen saved file', { ...original, cents: '1' });
  await expect(submit).toHaveCount(0);
  await expect(page.locator('.copy-status')).not.toContainText('matched');
  await expect(page.getByRole('alert')).toContainText('does not match');
  await navigate(page, 'Ledger');
  await expect(page.locator('.review,.compose')).toHaveCount(0);
  await page.goBack();
  await expect(submit).toHaveCount(0);
  await button(page, 'Edit prediction').press('Enter');
  await expect(page.getByLabel('Price in USD')).toBeFocused();
  await expect(note).toHaveValue('Keep this draft local');
});

test('a cancelled reopen cannot enable sealing when a delayed read finishes', async ({
  page,
  vault,
}) => {
  await page.addInitScript(() => {
    const text = File.prototype.text;
    File.prototype.text = async function () {
      const value = await text.call(this);
      if (this.name === 'delayed.json') {
        document.documentElement.dataset.finished = 'no';
        await new Promise<void>((done) =>
          window.addEventListener('finish-read', () => done(), { once: true }),
        );
        document.documentElement.dataset.finished = 'yes';
      }
      return value;
    };
  });
  await page.goto(`${vault.url}/#seal`);
  await button(page, 'Continue').click();
  const file = await save(page, 'Save recovery file');
  const reopen = button(page, 'Reopen saved file');
  const choose = page.waitForEvent('filechooser');
  await reopen.click();
  await (await choose).setFiles({ ...asFile(file), name: 'delayed.json' });
  await expect(page.locator('html')).toHaveAttribute('data-finished', 'no');
  await button(page, 'Cancel reading').press('Enter');
  await expect(reopen).toBeFocused();
  await page.evaluate(() => window.dispatchEvent(new Event('finish-read')));
  await expect(page.locator('html')).toHaveAttribute('data-finished', 'yes');
  await expect(button(page, 'Save forecast')).toHaveCount(0);
  await loadFile(page, 'Reopen saved file', file);
  await expect(button(page, 'Save forecast')).toBeEnabled();
});

test('an unconfirmed submission offers a ledger check without a second write', async ({
  page,
  vault,
}) => {
  let attempts = 0;
  await page.route('**/api/seal', async (route) => {
    attempts++;
    await route.fulfill({ status: 502, contentType: 'text/html', body: '<html>Proxy error</html>' });
  });
  await page.goto(`${vault.url}/#seal`);
  await button(page, 'Continue').click();
  const file = await save(page, 'Save recovery file');
  await loadFile(page, 'Reopen saved file', file);
  await button(page, 'Save forecast').click();
  await expect(page.locator('.review')).toContainText('Submission unconfirmed');
  const checked = page.waitForResponse('**/api/state');
  await button(page, 'Recheck ledger').click();
  await checked;
  await expect(button(page, 'Recheck ledger')).toBeEnabled();
  await expect(page.locator('main .stamp')).toHaveCount(0);
  expect(attempts).toBe(1);
  expect((await vault.service.snapshot()).scan?.notes).toHaveLength(0);
});
