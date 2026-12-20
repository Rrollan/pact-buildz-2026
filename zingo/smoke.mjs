// Explicit live test. No seed, personal Electron profile, account or transaction.
import { strict as assert } from 'node:assert';
import { mkdtempSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron, expect } from '@playwright/test';
import { monitor, negativePaths } from './directory-smoke.mjs';

const source = fileURLToPath(new URL('../examples/support.json', import.meta.url));
const raw = JSON.parse(readFileSync(source, 'utf8'));
const out = mkdtempSync(join(tmpdir(), 'pv-zingo-images-'));
const simulated = process.argv[2] === '--simulate';
if ((!simulated && process.argv[2] !== '--lookup') || !process.argv[3])
  throw Error('Choose --simulate or explicitly enable --lookup. See docs/ZINGO.md');
const dir = resolve(process.argv[3]);
const executablePath = createRequire(join(dir, 'package.json'))('electron');
const env = { HOME: out, CFFIXED_USER_HOME: out, LANG: 'en_US.UTF-8' };
for (const k of ['PATH', 'SHELL', 'TMPDIR', 'SystemRoot', 'TEMP', 'DISPLAY', 'XAUTHORITY'])
  if (process.env[k]) env[k] = process.env[k];
const app = await _electron.launch({
  executablePath,
  cwd: dir,
  args: [
    '.',
    '--pv-testnet-review',
    '--use-mock-keychain',
    '--disable-background-networking',
    '--no-first-run',
    '--lang=en-GB',
  ],
  env,
});
try {
  const page = await app.firstWindow({ timeout: 20000 });
  const isolated = await app.evaluate(({ app: client, BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].setContentSize(1280, 720);
    return client.getPath('userData').includes('zingo-pv-');
  });
  assert.ok(isolated);
  const probe = await monitor(app, simulated, raw);
  const egress = [];
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) egress.push(r.method());
  });
  page.setDefaultTimeout(22_000);
  const shot = (name) => page.screenshot({ path: join(out, `${name}.png`), scale: 'css' });
  const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' });
  const control = button(/Review PredictionVault|Проверить получателя/);
  await control.waitFor();
  await shot('entry');
  await control.click();
  if (await button('EN').count()) await button('EN').click();
  const file = page.locator('dialog input[type=file]');
  await file.setInputFiles(source);
  await page.getByText(/Profile pinned/).waitFor();
  await expect(page.getByRole('dialog')).toContainText('status, list_names');
  await shot('consent');
  assert.deepEqual((await probe.read()).calls, []);
  console.log('No directory request before consent.');
  const box = page.getByRole('checkbox');
  await expect(button('Look up now')).toBeDisabled();
  if (simulated) await negativePaths({ page, button, shot, control, box, source, file, probe });
  else {
    await box.check();
    await button('Look up now').click();
    await page.getByRole('heading', { name: 'Current address matches' }).waitFor();
    await expect(page.getByText(raw.binding.address, { exact: true })).toHaveCount(2);
    await shot('matched');
    await expect(button('Recheck & review')).toBeDisabled();
    await box.check();
    await button('Recheck & review').click();
    await page.getByText('Review complete · no transaction').waitFor();
    await shot('reviewed');
    console.log(
      'Zingo · live testnet · signed recipient matched twice ·',
      await page.locator('time').last().innerText(),
    );
    if (process.argv.includes('--expiry')) {
      // Exercise the live renderer's real clock without advancing it or contacting a wallet.
      await button('RU').click();
      await expect(page.getByText('Проверка завершена · транзакций нет')).toBeVisible();
      const dialog = page.getByRole('dialog');
      assert.ok(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth));
      await expect(page.getByText(raw.binding.address, { exact: true })).toHaveCount(2);
      await shot('reviewed-ru');
      await page.getByRole('alert').filter({ hasText: 'Срок истёк' }).waitFor({ timeout: 70_000 });
      await expect(page.getByText('Проверка завершена · транзакций нет')).toHaveCount(0);
      await expect(box).toHaveCount(0);
      await expect(button('Сверить повторно')).toHaveCount(0);
      await shot('expired-ru');
      await button('Другой запрос').click();
      const pin = page.getByLabel('Доверенный отпечаток профиля');
      await pin.fill('0'.repeat(64));
      await file.setInputFiles(source);
      await expect(page.getByRole('alert')).toContainText('Профиль не совпал');
      await expect(box).toHaveCount(0);
      await button('Другой запрос').click();
      await pin.fill(raw.manifest.profile);
      const link = `pv-zns:1:${Buffer.from(JSON.stringify(raw)).toString('base64url')}`;
      await dialog.locator('textarea').fill(link);
      await button('Проверить подпись').click();
      await expect(dialog).toContainText('подпись автора верна');
      await expect(button('Проверить сейчас')).toBeDisabled();
      await expect(box).not.toBeChecked();
      await button('EN').click();
      console.log('RU review expired. Wrong pin blocked. Pasted link needs new consent.');
    }
    const { calls } = await probe.read();
    assert.equal(calls.filter((x) => x === 'status').length, 4);
    assert.ok(calls.filter((x) => x === 'list_names').length >= 2);
    console.log('Live directory methods', calls.join(', '));
  }
  await button('Another request').click();
  const prior = await probe.read();
  await file.setInputFiles({
    name: 'changed.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        ...raw,
        binding: { ...raw.binding, address: raw.manifest.address },
      }),
    ),
  });
  await page.getByText(/Invalid author signature/).waitFor();
  await expect(box).toHaveCount(0);
  await shot('blocked');
  assert.deepEqual((await probe.read()).calls, prior.calls);
  assert.equal((await probe.read()).blocked, 0);
  assert.deepEqual(egress, []);
  console.log('Address substitution blocked. Captures saved in', out);
} finally {
  await app.evaluate(({ app: client }) => client.exit(0)).catch(() => undefined);
}
