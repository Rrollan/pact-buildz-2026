import { expect, type Page } from '@playwright/test';
import { asFile, button, example, fits, loadFile, save, test } from './setup.ts';

const [a, b] = example('series');
const short = example('truncated');

for (const lang of ['en', 'ru']) {
  const t = (en: string, ru: string) => (lang === 'ru' ? ru : en);
  const open = t('Open a signed list', 'Открыть подписанный список');
  const retry = t('Try another file', 'Выбрать другой файл');
  const previous = t('Previous list', 'Предыдущий список');
  const refused = t('New file rejected', 'Новый файл не принят');
  const success = t('present in order', 'идут по порядку');
  const exportCopy = t('Save this list copy', 'Сохранить копию списка');
  const original = t('Save signed list', 'Сохранить список');
  const repeated = t('№ 0002 appears twice.', '№ 0002 встречается дважды.');
  const compare = t('Compare list', 'Сверить список');

  test.describe(`list imports · ${lang}`, () => {
    test.use({ locale: lang === 'ru' ? 'ru-RU' : 'en-GB' });

    for (const [width, height] of [
      [390, 844],
      [1280, 720],
    ]) {
      test(`${width} · rejected replacement keeps the previous copy and can be retried with tools closed`, async ({
        page,
        vault,
      }) => {
        await page.setViewportSize({ width, height });
        await page.goto(`${vault.url}/#receipt`);
        const tools = page.locator('.series-tools summary');
        const result = page.locator('.series-result');
        const alert = page.getByRole('alert');
        await expect(page.locator('.edition')).toHaveText(
          t('Zcash testnet snapshot', 'Снимок Zcash testnet'),
        );
        await expect(page.locator('.row-block')).toHaveText([
          t('Block 4762768', 'Блок 4762768'),
          t('Block 4762832', 'Блок 4762832'),
        ]);
        for (const control of [
          page.locator('.seq-row').first(),
          page.locator('.seq-row').last(),
          button(page, compare),
        ]) {
          await expect(control).toBeInViewport({ ratio: 1 });
        }
        await tools.click();
        await loadFile(page, open, short);
        await expect(result).toContainText('№ 0002');
        await loadFile(page, open, { list: [] });
        await expect(alert).toContainText(refused);
        await tools.click();
        await expect(alert).toBeVisible();
        await expect(page.locator('.series-tools [role=alert]')).toHaveCount(0);
        await expect(page.locator('.series-head')).toContainText(previous);
        await expect(page.locator('.gap .seq-no')).toContainText('№ 0002');
        await expect(result).toBeEmpty();
        await expect(button(page, retry)).toBeVisible();
        await fits(page);
        await tools.click();
        expect(await save(page, exportCopy)).toEqual(short);
        expect(await save(page, original)).toEqual([a, b]);
        await tools.click();
        await loadFile(page, retry, [a, b]);
        await expect(alert).toHaveCount(0);
        await expect(result).toContainText(success);
        await expect(page.locator('.gap')).toHaveCount(0);
        await expect(page.locator('.series-head')).not.toContainText(previous);
        await tools.click();
        await loadFile(page, open, [a, 2]);
        await expect(alert).toContainText(refused);
        await tools.click();
        await expect(result).toBeEmpty();
        await expect(page.locator('.series')).not.toContainText(success);
        await expect(page.locator('.series-head')).toContainText(previous);
        await loadFile(page, retry, short);
        await expect(result).toContainText('№ 0002');
        await expect(page.locator('.gap')).toHaveCount(1);
        await expect(alert).toHaveCount(0);
        await fits(page);
      });
    }

    test('an invalid first import leaves Compare available, even after a second rejection', async ({
      page,
      vault,
    }) => {
      await page.goto(`${vault.url}/#receipt`);
      const tools = page.locator('.series-tools summary');
      await tools.click();
      const choice = page.waitForEvent('filechooser');
      await button(page, open).click();
      await (await choice).setFiles({ ...asFile([]), buffer: Buffer.from('["bad"') });
      await expect(page.getByRole('alert')).toContainText(refused);
      await tools.click();
      await loadFile(page, retry, { list: [] });
      await expect(page.getByRole('alert')).toContainText(refused);
      await expect(page.locator('.series-result')).toBeEmpty();
      await expect(page.locator('.copy-slot').last()).toContainText('—');
      await button(page, compare).click();
      await expect(page.locator('.gap .seq-no')).toContainText('№ 0002');
      await expect(page.getByRole('alert')).toHaveCount(0);
      await expect(page.locator('.series-result')).toContainText('№ 0002');
    });

    test('keyboard retry restores focus after failure and success and reload clears the import', async ({
      page,
      vault,
    }) => {
      await page.goto(`${vault.url}/#receipt`);
      const tools = page.locator('.series-tools summary');
      const retryButton = button(page, retry);
      const result = page.locator('.series-result');
      const alert = page.getByRole('alert');
      let picks = 0;
      page.on('filechooser', () => picks++);
      const pick = async (data: Buffer) => {
        const choice = page.waitForEvent('filechooser');
        await retryButton.press('Enter');
        await (await choice).setFiles({ ...asFile([]), buffer: data });
      };
      await tools.press('Enter');
      await loadFile(page, open, short);
      await expect(result).toContainText('№ 0002');
      await loadFile(page, open, { list: [] });
      await expect(alert).toContainText(refused);
      await tools.press('Enter');
      await pick(Buffer.from('['));
      await expect(alert).toContainText('JSON');
      await expect(retryButton).toBeFocused();
      await expect(page.locator('.gap .seq-no')).toContainText('№ 0002');
      await pick(Buffer.from(JSON.stringify([b, b])));
      await expect(result).toContainText(repeated);
      await expect(result).toBeFocused();
      await expect(alert).toHaveCount(0);
      expect(picks).toBe(4);
      await page.reload();
      await expect(result).toBeEmpty();
      await expect(page.locator('.copy-slot').last()).toContainText('—');
      await expect(button(page, compare)).toBeVisible();
    });

    // Keep every export assertion, with six downloads per fresh context.
    // A single burst of twelve can leave Chromium waiting for download eleven.
    async function prepareImports(page: Page, url: string) {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`${url}/#receipt`);
      const tools = page.locator('.series-tools summary');
      const result = page.locator('.series-result');
      const extra = page.locator('.extra-positions');
      const load = async (list: unknown[]) => {
        await tools.click();
        await loadFile(page, open, list);
        await expect(result).not.toBeEmpty();
        expect(await save(page, exportCopy)).toEqual(list);
        expect(await save(page, original)).toEqual([a, b]);
        await tools.click();
        await expect(page.locator('.sequence > li')).toHaveCount(2);
        await expect(page.locator('.row-block')).toHaveCount(2);
        await expect(page.locator('.scope-line')).toContainText(t('freshness', 'актуальность'));
        await fits(page);
      };
      return { load, result, extra };
    }

    test('repeated and reversed entries keep their positions without creating signed history', async ({
      page,
      vault,
    }) => {
      const { load, result, extra } = await prepareImports(page, vault.url);
      await load([b, b]);
      await expect(result).toContainText(t('Missing № 0001. ', 'Нет № 0001. ') + repeated);
      await expect(page.locator('.gap .seq-no')).toContainText('№ 0001');
      await expect(extra).toContainText(t('Position 2', 'Позиция 2'));
      await load([a, b, b]);
      await expect(result).toContainText(repeated);
      await expect(extra).toContainText(t('Position 3', 'Позиция 3'));
      await expect(extra).toContainText(t('Repeat of № 0002', 'Повтор № 0002'));
      await expect(page.locator('.gap')).toHaveCount(0);
      await load([b, a]);
      await expect(result).toContainText(t('№ 0002 precedes № 0001', '№ 0002 идёт перед № 0001'));
      await expect(page.locator('.moved .copy-slot').first()).toContainText('№ 0002');
      await expect(page.locator('.moved .copy-slot').last()).toContainText('№ 0001');
      await expect(extra).toHaveCount(0);
    });

    test('empty and mixed lists round-trip without creating signed history or leaking unknown text', async ({
      page,
      vault,
    }) => {
      const { load, result, extra } = await prepareImports(page, vault.url);
      await load([]);
      await expect(result).toContainText('№ 0001, № 0002');
      await expect(page.locator('.gap')).toHaveCount(2);
      await load([b, 'other-memo', a, b]);
      await expect(result).toContainText(t('№ 0002 precedes № 0001', '№ 0002 идёт перед № 0001'));
      await expect(result).toContainText(repeated);
      await expect(extra).toContainText(t('Position 2', 'Позиция 2'));
      await expect(extra).toContainText(t('Position 4', 'Позиция 4'));
      await expect(page.locator('.series')).not.toContainText('other-memo');
      await load([a, b]);
      await expect(result).toContainText(success);
      await expect(page.locator('.moved,.gap,.extra-positions')).toHaveCount(0);
    });
  });
}
