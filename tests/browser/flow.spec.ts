import { readFileSync } from 'node:fs';
import { expect } from '@playwright/test';
import ts from 'typescript';
import { nodeCommitment } from '../../cli/digest.ts';
import { type Header, type Reveal, reveal } from '../../src/core/format.ts';
import { button, fits, loadFile, save, test } from './setup.ts';

test('a real browser and independent CLI match the published NFC test vector', async ({
  page,
  vault,
}) => {
  const vector = JSON.parse(readFileSync('examples/vector.json', 'utf8'));
  const module = ts.transpileModule(readFileSync('src/core/format.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023 },
  }).outputText;
  await page.addInitScript({
    content: `(()=>{const exports={};${module};window.testCommit=exports.commitment;})();`,
  });
  await page.goto(vault.url);
  const result = await page.evaluate(
    (input: Reveal) =>
      (window as Window & { testCommit?: (r: Reveal) => Promise<Header> }).testCommit?.(input),
    vector.input,
  );
  expect(result?.digest).toBe(vector.digest);
  expect(result).toEqual(await nodeCommitment(vector.input));
});

test('a private draft survives a reload via file, is revealed only after real time, and rejects a cent', async ({
  page,
  vault,
}) => {
  const sent: { path: string; body: string }[] = [];
  page.on('request', (req) => sent.push({ path: req.url(), body: req.postData() ?? '' }));
  await page.goto(`${vault.url}/#seal`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Create a forecast');
  await button(page, 'Profile and network').click();
  const profile = await save(page, 'Download profile');
  await loadFile(page, 'Check saved profile', { ...profile, startHeight: 2 });
  await expect(page.getByRole('alert')).toContainText('fingerprint mismatch');
  await loadFile(page, 'Check saved profile', profile);
  await expect(button(page, 'Profile matches')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByLabel('Asset', { exact: true }).selectOption('ETH');
  await page.getByLabel('Direction').selectOption('lt');
  await page.getByLabel('Price in USD').fill('3429.57');
  await page.locator('.resume summary').click();
  await button(page, 'Add a private note').click();
  const privateNote = 'The rehearsal stays local.';
  await page.getByLabel('Private note', { exact: true }).fill(privateNote);
  // Pick the first whole minute at least twelve seconds away. No clock override.
  const deadline = new Date(Math.ceil((Date.now() + 12000) / 60000) * 60000).toISOString();
  await page.locator('.deadline-edit summary').click();
  await page.getByLabel('Observation date in UTC').fill(deadline.slice(0, 10));
  await page.getByLabel('Observation time in UTC').fill(deadline.slice(11, 16));
  await button(page, 'Continue').click();
  const seal = button(page, 'Save forecast');
  await expect(seal).toHaveCount(0);
  await expect(button(page, 'Reopen saved file')).toHaveCount(0);
  const original = reveal(await save(page, 'Save recovery file'));
  expect(original.cents).toBe('342957');
  expect(original.comment).toBe(privateNote);
  expect(original.asset).toBe('ETH');
  expect(original.comparison).toBe('lt');
  expect(original.deadline).toBe(deadline.replace('.000Z', 'Z'));
  const changed = { ...original, cents: '342958' };
  await loadFile(page, 'Reopen saved file', changed);
  await expect(page.getByRole('alert')).toContainText('does not match');
  await expect(seal).toHaveCount(0);
  await loadFile(page, 'Reopen saved file', original);
  await expect(seal).toBeEnabled();
  await seal.evaluate((el) => {
    (el as HTMLButtonElement).click();
    (el as HTMLButtonElement).click();
  });
  const modal = page.getByRole('dialog');
  await expect(modal).toContainText('Prediction hidden');
  await expect(button(page, 'Import recovery file')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('.item')).toHaveCount(1);
  await page.reload();
  await button(page, /Open record 1,/).click();
  await expect(button(page, 'Import recovery file')).toBeVisible({ timeout: 82000 });
  await loadFile(page, 'Import recovery file', changed);
  await expect(page.getByRole('alert')).toContainText('Recovery mismatch');
  await expect(button(page, 'Reveal prediction')).toHaveCount(0);
  await loadFile(page, 'Import recovery file', original);
  await expect(modal).toContainText('private preview');
  await expect(modal).toContainText(privateNote);
  await button(page, 'Cancel').click();
  await expect(modal).not.toContainText(privateNote);
  await loadFile(page, 'Import recovery file', original);
  await expect(button(page, 'Reveal prediction')).toBeEnabled();
  const seals = sent.filter((x) => x.path.endsWith('/api/seal'));
  expect(seals).toHaveLength(1);
  expect(JSON.parse(seals[0].body)).toEqual(await nodeCommitment(original));
  for (const req of sent) {
    expect(
      req.path.startsWith(`${vault.url}/`) || req.path.startsWith(`blob:${vault.url}/`),
    ).toBeTruthy();
    expect(req.path.endsWith('/api/reveal')).toBeFalsy();
    for (const field of [
      original.cents,
      '3429.57',
      original.salt,
      privateNote,
      encodeURIComponent(privateNote),
      'ETH',
    ]) {
      expect((req.path + req.body).includes(field)).toBeFalsy();
    }
  }
  expect(await page.evaluate(() => !!(localStorage.length || sessionStorage.length))).toBeFalsy();
  await button(page, 'Reveal prediction').evaluate((el) => {
    (el as HTMLButtonElement).click();
    (el as HTMLButtonElement).click();
  });
  await expect(modal).toContainText('Revealed in this ledger');
  expect(sent.filter((x) => x.path.endsWith('/api/reveal'))).toHaveLength(1);
  const disclosed = reveal(await save(page, 'Save disclosure'));
  expect(disclosed).toEqual(original);
  await button(page, 'Verify this record').click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Content matches.');
  await button(page, 'Change copy by 1 cent').waitFor({ state: 'hidden' });
  await page.locator('.personal-result > details > summary').click();
  await expect(page.locator('.edition')).toHaveText('Saved on this device');
  await expect(page.locator('.row-block')).toHaveCount(0);
  await page.locator('.seq-row').click();
  await expect(page.locator('.seq-detail')).toBeVisible();
  await expect(page.locator('.seq-detail')).not.toContainText('Reported block');
  await expect(page.locator('.seq-detail')).not.toContainText('transaction ID');
  await page.locator('.seq-row').click();
  await button(page, 'Change copy by 1 cent').click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Record mismatch.');
  await expect(page.locator('.local-value .value')).toContainText('3,429.58');
  await expect(page.locator('.decision')).toContainText(
    'Original signature valid. The amount in the copy differs.',
  );
  await expect(page.locator('.facts .failed')).toContainText('Contents');
  await page.locator('.technical summary').click();
  expect(await save(page, 'Original disclosure')).toEqual(disclosed);
  await button(page, 'Restore original').click();
  await expect(page.locator('.local-value .value')).toContainText('3,429.57');
  await button(page, 'Check another record').click();
  await loadFile(page, 'Open author profile', profile);
  await loadFile(page, 'Open forecast file', disclosed);
  await button(page, 'Check forecast').click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Content matches.');
  await button(page, /Ledger/).click();
  await expect(page.locator('.ledger')).toContainText('1 of 1 revealed');
  await fits(page);
});
