import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test as base, expect, type Page } from '@playwright/test';
import { application } from '../../src/server/http.ts';
import { openService, type Service } from '../../src/server/service.ts';

// Each test owns its server and database. No inherited network/payment configuration.
export const test = base.extend<{ vault: { url: string; service: Service } }>({
  vault: async ({ page }, use) => {
    const dir = mkdtempSync(join(tmpdir(), 'pv-browser-'));
    const service = await openService({ dir, mode: 'fixture', payment: 'fixture' });
    const server = application(service, 'fixture');
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(error.message));
    page.on('console', (e) => {
      if (
        e.type() === 'error' &&
        !/Failed to load resource|NetworkError|ERR_INTERNET_DISCONNECTED/.test(e.text())
      )
        problems.push(e.text().slice(0, 120));
    });
    try {
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw new Error('Could not open fixture.');
      const url = `http://127.0.0.1:${addr.port}`;
      await use({ url, service });
      expect(problems).toEqual([]);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      service.close();
      rmSync(dir, { recursive: true, force: true });
    }
  },
});

export const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' });
export const asFile = (data: unknown) => ({
  name: 'record.json',
  mimeType: 'application/json',
  buffer: Buffer.from(JSON.stringify(data)),
});
export async function save(page: Page, name: string | RegExp) {
  const ready = page.waitForEvent('download');
  await button(page, name).click();
  const download = await ready;
  const json = JSON.parse(readFileSync(await download.path(), 'utf8'));
  await download.delete();
  return json;
}
export async function loadFile(page: Page, name: string | RegExp, value: unknown) {
  const selected = page.waitForEvent('filechooser');
  await button(page, name).click();
  await (await selected).setFiles(asFile(value));
}
export async function fits(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  const overflow = await page.evaluate(() =>
    [
      document.documentElement,
      ...document.querySelectorAll(
        'dialog[open],.page-grid,.reader,.folio,.values,.series,.paper,.proof-paper,.proof-grid,.ledger,.detail-body,.top-inner',
      ),
    ]
      .filter((el) => el.scrollWidth > el.clientWidth + 2)
      .map((el) => el.className || el.tagName),
  );
  expect(overflow).toEqual([]);
}

export const viewports = [
  [320, 700],
  [360, 800],
  [390, 844],
  [768, 1024],
  [1280, 720],
  [1440, 900],
] as const;
// On macOS WebKit, Option-Tab includes buttons with the default keyboard settings.
export const tabKey = (browser: string) =>
  browser === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab';
export async function navigate(page: Page, name: string | RegExp) {
  if (await button(page, /^(Menu|Меню)$/).isVisible()) await button(page, /^(Menu|Меню)$/).click();
  await button(page, name).click();
}
export const example = (key: string) => JSON.parse(readFileSync(`examples/${key}.json`, 'utf8'));
