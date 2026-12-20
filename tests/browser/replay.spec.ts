import { expect, type Locator } from '@playwright/test';
import { button, example, fits, loadFile, save, test, viewports } from './setup.ts';

for (const [width, height] of viewports) {
  for (const lang of ['en', 'ru']) {
    test.describe(`${width}×${height} · ${lang}`, () => {
      const mobile = width < 840;
      test.use({
        viewport: { width, height },
        hasTouch: mobile,
        locale: lang === 'ru' ? 'ru-RU' : 'en-GB',
      });
      test('find an omitted record first, then change one cent. Edits and filters leave originals intact', async ({
        page,
        vault,
      }) => {
        const t = (en: string, ru: string) => (lang === 'ru' ? ru : en);
        const press = async (c: Locator) => (mobile ? c.tap() : c.click());
        const changed = t('Change copy by 1 cent', 'Изменить копию на 1 цент');
        const restore = t('Restore original', 'Вернуть оригинал');
        const counter = page.locator('.series .tally');
        const amount = page.locator('.original-value .value > span');
        const copy = page.locator('.local-value .value > span');
        const result = page.locator('.series-result');
        const omits = t('This copy omits № 0002', 'В этой копии нет № 0002');
        const list = t('Open a signed list', 'Открыть подписанный список');
        const original = t('100,000.00', '100\u202f000,00');
        let external = 0;
        page.on('request', (req) => {
          if (
            req.method() !== 'GET' ||
            (!req.url().startsWith(vault.url) && !req.url().startsWith('blob:'))
          )
            external++;
        });
        await page.goto(`${vault.url}/#receipt`);
        await expect(page.locator('.edition')).toHaveText(
          t('Zcash testnet snapshot', 'Снимок Zcash testnet'),
        );
        await expect(page.locator('html')).toHaveAttribute('lang', lang);
        await expect(page.locator('.author')).toContainText(t('Beacon', 'Маяк'));
        const first = button(page, t('Compare list', 'Сверить список'));
        const rows = page.locator('.sequence li');
        await expect(rows).toHaveCount(2);
        await expect(result).toBeEmpty();
        await expect(page.locator('.gap,.decision')).toHaveCount(0);
        await expect(rows.last().locator('.copy-slot')).toContainText('—');
        await expect(rows.last().locator('.row-status')).toContainText(
          t('No disclosure file received', 'Файл с прогнозом не получен'),
        );
        await fits(page);
        for (const visible of [
          page.locator('.reader h1'),
          page.locator('.edition'),
          page.locator('.author'),
          rows.first(),
          rows.last(),
          first,
        ]) {
          await expect(visible).toBeInViewport({ ratio: 1 });
        }
        const rect = await first.boundingBox();
        const rowRect = await rows.last().boundingBox();
        expect(rect?.height).toBeGreaterThanOrEqual(44);
        if (width === 390)
          expect((await page.locator('header').boundingBox())?.height).toBeLessThanOrEqual(64);
        await press(first);
        await expect(result).toContainText(omits);
        await expect(page.locator('.gap .seq-no')).toContainText('№ 0002');
        await expect(page.locator('.gap .copy-slot')).toContainText(t('Missing', 'Нет'));
        const fold = button(page, t('Check price in № 0001', 'Проверить цену в № 0001'));
        await expect(fold).toHaveAttribute('aria-expanded', 'false');
        await expect(fold).toBeInViewport({ ratio: 1 });
        await expect(button(page, changed)).toHaveCount(0);
        await press(fold);
        await expect(fold).toHaveAttribute('aria-expanded', 'true');
        await page.evaluate(() =>
          Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null))),
        );
        await expect(button(page, changed)).toBeVisible();
        expect(await rows.last().boundingBox()).toEqual(rowRect);
        const undo = button(page, t('Restore in copy', 'Восстановить в копии'));
        expect(Math.abs(((await undo.boundingBox())?.y ?? 0) - (rect?.y ?? 500))).toBeLessThanOrEqual(
          width === 320 ? 30 : 3,
        );
        if (width >= 390) await expect(button(page, changed)).toBeInViewport({ ratio: 1 });
        await expect(amount).toHaveText(original);
        for (const value of await page.locator('.values .value').all()) {
          const lines = await value.evaluate((el) => {
            const style = getComputedStyle(el);
            return el.getBoundingClientRect().height / Number.parseFloat(style.lineHeight);
          });
          expect(lines).toBeLessThan(1.1);
        }
        await expect(page.locator('.condition')).toContainText('BTC');
        await expect(page.locator('.condition')).toContainText('UTC');
        await expect(page.locator('.original-value .sign')).toHaveText('≥');
        await expect(page.locator('.fact.limited')).toHaveCount(3);
        await expect(page.locator('.scope-line')).toContainText(
          t('cannot prove timing', 'не доказывает время'),
        );
        await expect(copy).toHaveText(original);
        const before = await copy.boundingBox();
        const originalBox = await amount.boundingBox();
        expect(before?.y).toBeGreaterThan(originalBox?.y ?? 0);
        expect(before?.x).toBe(originalBox?.x);
        await press(button(page, changed));
        await expect(page.locator('.local-value .digit.changed')).toHaveText('1');
        await expect(amount).toHaveText(original);
        await expect(copy).toHaveText(`${original.slice(0, -1)}1`);
        await expect(page.locator('.decision')).toContainText(
          t(
            'Original signature valid. The amount in the copy differs.',
            'Подпись исходной записи верна. Сумма в копии не совпала.',
          ),
        );
        await expect(page.locator('.delta')).toContainText(t('+0.01 USD', '+0,01 USD'));
        await expect(page.locator('.fact.failed')).toContainText(t('Contents', 'Содержимое'));
        await expect(page.locator('.fact.limited')).toHaveCount(3);
        await expect(page.locator('.fact').first()).toContainText(t('Valid', 'Верна'));
        await expect(button(page, restore)).toBeInViewport({ ratio: 1 });
        const baseline = await amount.boundingBox();
        expect(baseline?.x).toEqual(originalBox?.x);
        if (width >= 390) expect(baseline).toEqual(originalBox);
        await fits(page);
        await press(undo);
        await expect(result).toContainText(t('present in order', 'идут по порядку'));
        await expect(page.locator('.gap')).toHaveCount(0);
        await expect(rows.last().locator('.row-status')).toHaveText(
          t('No disclosure file received', 'Файл с прогнозом не получен'),
        );
        await expect(page.locator('.reader h1')).toHaveText(t('Evidence', 'Доказательства'));
        await expect(rows.locator('.copy-slot')).toContainText(['№ 0001', '№ 0002']);
        await expect(rows.locator('.seq-no')).toContainText(['№ 0001', '№ 0002']);
        await press(button(page, t('Exclude № 0002 from copy', 'Исключить № 0002 из копии')));
        await expect(page.locator('.sequence > li')).toHaveCount(2);
        await expect(page.locator('.gap .seq-no')).toContainText('№ 0002');
        await expect(result).toContainText(omits);
        await expect(copy).toHaveText(`${original.slice(0, -1)}1`);
        await press(page.locator('.series-tools summary'));
        expect(await save(page, t('Save this list copy', 'Сохранить копию списка'))).toEqual(
          example('truncated'),
        );
        await press(undo);
        expect(await save(page, t('Save signed list', 'Сохранить список'))).toEqual(example('series'));
        await loadFile(page, list, example('series'));
        await expect(result).toContainText(t('present in order', 'идут по порядку'));
        await expect(page.locator('.gap')).toHaveCount(0);
        await loadFile(page, list, []);
        await expect(page.locator('.gap')).toHaveCount(2);
        await expect(result).toContainText('№ 0001, № 0002');
        await loadFile(page, list, example('truncated'));
        await expect(result).toContainText(
          t('Missing from the imported list № 0002', 'В загруженном списке нет № 0002'),
        );
        await loadFile(page, list, example('series').reverse());
        await expect(result).toContainText(t('Out of order', 'Нарушен порядок'));
        await press(button(page, t('Clear comparison', 'Убрать сравнение')));
        await press(button(page, t('Past due without a file', 'Просроченные без файла')));
        await expect(counter).toHaveText(t('Rows shown · 1', 'Показано строк · 1'));
        await expect(rows.first()).toHaveAttribute('data-state', 'Overdue');
        await expect(rows.first().locator('.row-status')).toHaveAttribute('data-state', 'Overdue');
        await expect(page.locator('.row-status[data-state=Revealed]')).toHaveCount(0);
        await press(page.locator('.seq-row'));
        await expect(page.locator('.seq-detail')).toContainText(t('Past due.', 'Срок прошёл.'));
        await expect(page.locator('.seq-detail')).toContainText(
          t('published elsewhere', 'другом месте'),
        );
        const input = page.locator('.jump input');
        await input.fill('999');
        await input.press('Enter');
        await expect(page.locator('.series-tools [role="alert"]')).toBeVisible();
        await input.fill('№ 0001');
        await input.press('Enter');
        await expect(counter).toHaveText(t('Rows shown · 2', 'Показано строк · 2'));
        await expect(page.locator('.seq-row').first()).toHaveAttribute('aria-expanded', 'true');
        await expect(page.locator('.seq-row').first()).toBeFocused();
        await press(page.locator('.technical summary'));
        expect(await save(page, t('Edited copy', 'Изменённая копия'))).toEqual(example('changed'));
        expect(await save(page, t('Original disclosure', 'Исходное раскрытие'))).toEqual(
          example('reveal'),
        );
        await fits(page);
        await press(button(page, restore));
        for (let i = 0; i < 4; i++) {
          await press(button(page, changed));
          await expect(page.locator('.digit.changed')).toHaveText('1');
          await press(button(page, restore));
          await expect(copy).toHaveText(original);
          await expect(page.locator('.fact.failed')).toHaveCount(0);
        }
        expect(await save(page, t('Original disclosure', 'Исходное раскрытие'))).toEqual(
          example('reveal'),
        );
        expect(await save(page, t('Save public receipt', 'Скачать открытую квитанцию'))).toEqual(
          example('receipt'),
        );
        expect(external).toBe(0);
        expect((await vault.service.snapshot()).scan?.notes).toHaveLength(0);
      });
    });
  }
}
test('importing real files makes a limited replay, including an incorrect disclosure', async ({
  page,
  vault,
}) => {
  await page.goto(`${vault.url}/#verify`);
  await loadFile(page, 'Open author profile', example('manifest'));
  await loadFile(page, 'Open forecast file', example('changed'));
  await expect(button(page, 'Check saved files')).toHaveCount(0);
  await loadFile(page, 'Import snapshot', example('reveal'));
  await expect(page.getByRole('alert')).toContainText('scan snapshot');
  const scan = example('receipt');
  await loadFile(page, 'Import snapshot', { ...scan, receiver: { ...scan.receiver, address: 'wrong' } });
  await expect(page.getByRole('alert')).toContainText('Wrong incoming key or receiver');
  await loadFile(page, 'Import snapshot', scan);
  await button(page, 'Check saved files').click();
  await expect(page.locator('.proof')).toContainText('Commitment mismatch');
  await expect(page.locator('.proof')).toContainText('Zcash testnet snapshot');
  await expect(page.locator('.personal-result > p')).toContainText('Commitment mismatch');
  await page.locator('.personal-result > details > summary').click();
  await expect(button(page, 'Change copy by 1 cent')).toBeDisabled();
  await expect(page.locator('.gap')).toHaveCount(0);
  await expect(page.locator('.row-status').first()).toHaveText('Disclosure does not match');
  await button(page, 'Check another record').click();
  await expect(button(page, 'Check saved files')).toHaveCount(0);
  await expect(button(page, 'Snapshot loaded')).toBeVisible();
  await loadFile(page, 'Open forecast file', example('reveal'));
  await button(page, 'Check saved files').click();
  await expect(page.locator('.proof')).toContainText('Content matches.');
  await expect(page.locator('.proof')).not.toContainText('Record verified.');
});

// A fixed transport double exercises the UI's watch-only state machine. It never
// reaches a wallet or a live source. Real watch evidence is recorded separately.
test('read-only tab remembers passed disclosures only and forgets them on reload', async ({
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
  const posts: string[] = [];
  await page.route('**/api/*', (route) => {
    const request = route.request();
    if (request.method() === 'POST')
      posts.push(`${request.url().slice(vault.url.length)} ${request.postData()}`);
    return route.fulfill({ json: state, headers: { 'X-PV-Session': 'fixture-test' } });
  });
  await page.goto(vault.url);
  await expect(page.locator('.ledger')).toContainText('0 of 2 checked in this tab');
  await expect(button(page, 'Create')).toHaveCount(0);
  await button(page, /Open record 1,/).click();
  await expect(button(page, 'Import recovery file')).toHaveCount(0);
  await button(page, 'Verify a disclosure').click();
  await loadFile(page, 'Open forecast file', example('reveal'));
  await button(page, 'Run independent scan').click();
  await expect(page.locator('.proof')).toContainText('Record verified.');
  await button(page, /Ledger/).click();
  await expect(page.locator('.ledger')).toContainText('1 of 2 checked in this tab');
  await expect(page.locator('.item').first()).toContainText('Checked here');
  await page.reload();
  await expect(page.locator('.ledger')).toContainText('0 of 2 checked in this tab');
  await button(page, 'Verify').click();
  await loadFile(page, 'Open forecast file', example('changed'));
  await button(page, 'Run independent scan').click();
  await expect(page.locator('.proof')).toContainText('Record mismatch');
  await button(page, /Ledger/).click();
  await expect(page.locator('.ledger')).toContainText('0 of 2 checked in this tab');
  expect(posts).toEqual(['/api/scan null', '/api/scan null']);
});
