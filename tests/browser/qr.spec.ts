import { spawnSync } from 'node:child_process';
import { generateKeyPairSync, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect } from '@playwright/test';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import {
  GENESIS,
  hash,
  manifest,
  nonce,
  nowSeconds,
  pack,
  profileBytes,
  SOURCE,
  signedBytes,
  TAZ,
  utc,
} from '../../src/core/format.ts';
import type { Snapshot } from '../../src/core/session.ts';
import { button, fits, test } from './setup.ts';

test('rendered ZIP 321 QR round-trips the testnet address, amount and exact memo without a payment', async ({
  page,
  vault,
  browserName,
}) => {
  const pair = generateKeyPairSync('ed25519');
  const pub = {
    ...JSON.parse(readFileSync('examples/manifest.json', 'utf8')),
    authorKey: pair.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('hex'),
  };
  const m = await manifest({ ...pub, profile: await hash(profileBytes(pub)) });
  const h = {
    format: m.format,
    network: m.network,
    number: '1',
    profile: m.profile,
    previous: GENESIS,
    deadline: utc(nowSeconds() + 7200),
    digest: nonce(),
  };
  const memo = pack(h, sign(null, signedBytes(h), pair.privateKey).toString('hex'));
  const state: Snapshot = {
    mode: 'live',
    payment: 'zip321',
    manifest: m,
    scan: {
      from: m.startHeight,
      blocks: 1,
      actions: 0,
      notes: [],
      receiver: { address: m.address, viewKeyFingerprint: m.viewKeyFingerprint },
      tip: {
        network: 'testnet',
        version: 'mock',
        source: SOURCE,
        protocol: 'mock',
        branch: '42e13092',
        height: m.startHeight,
        time: nowSeconds(),
        hash: nonce(),
      },
    },
    pending: [{ header: h, created: nowSeconds(), phase: 'request', memo, txid: null }],
    disclosures: {},
    warning: null,
  };
  let posts = 0;
  page.on('request', (req) => {
    if (req.method() === 'POST') posts++;
  });
  await page.route('**/api/state', (route) => route.fulfill({ json: state }));
  await page.goto(`${vault.url}/#ledger`);
  await button(page, /Open record 1, .*Pending/).click();
  await expect(page.locator('dialog .paper[data-stage="waiting"]')).toBeVisible();
  await expect(page.locator('dialog [data-testid="wax"]')).toHaveCount(0);
  const image = page.getByAltText('ZIP 321 payment request');
  await expect(image).toBeVisible();
  const png = PNG.sync.read(
    Buffer.from((await image.getAttribute('src'))?.split(',')[1] ?? '', 'base64'),
  );
  const qr = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
  expect(qr).not.toBeNull();
  const decoded = new URL(qr?.data ?? '');
  expect(decoded.protocol).toBe('zcash:');
  expect(decoded.pathname).toBe(m.address);
  expect(decoded.searchParams.get('amount')).toBe(TAZ);
  expect([...decoded.searchParams.keys()]).toEqual(['amount', 'memo']);
  expect(Buffer.from(decoded.searchParams.get('memo') ?? '', 'base64url').toString('utf8')).toBe(memo);
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    );
  });
  // Read displayed pixels as well as the original image. Resampling a dense QR
  // on a small screen can make a correct data URL impossible to scan.
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
    [360, 800],
    [320, 700],
  ]) {
    await page.setViewportSize({ width, height });
    // Playwright injects inline CSS for every WebKit screenshot, violating our
    // CSP. In that engine use its canvas renderer at the measured CSS size.
    const pngPixels =
      browserName === 'webkit'
        ? Buffer.from(
            await image.evaluate(async (node) => {
              const img = node as HTMLImageElement;
              await img.decode();
              const canvas = document.createElement('canvas');
              canvas.width = img.clientWidth;
              canvas.height = img.clientHeight;
              const context = canvas.getContext('2d');
              if (!context) throw new Error('Canvas unavailable');
              context.drawImage(img, 0, 0, canvas.width, canvas.height);
              return canvas.toDataURL('image/png').split(',')[1];
            }),
            'base64',
          )
        : await image.screenshot({ caret: 'initial' });
    const pixels = PNG.sync.read(pngPixels);
    const read = jsQR(new Uint8ClampedArray(pixels.data), pixels.width, pixels.height);
    expect(read?.data === qr?.data, `QR lost at ${width} px (${pixels.width} px image)`).toBe(true);
    if (process.env.PV_WALLET_QA === '1') {
      const result = spawnSync('tests/wallet/target/debug/pv-wallet-check', [], {
        encoding: 'utf8',
        timeout: 5000,
        input: [read?.data, m.address, memo].join('\n'),
      });
      expect(result.status, 'The zecd ZIP 321 parser must recover exactly one matching payment').toBe(0);
    }
  }
  await page.getByTitle('Show full payment request').click();
  await fits(page);
  state.warning = 'Stale scan';
  await page.reload();
  await button(page, /Open record 1, .*Pending/).click();
  await expect(page.getByRole('dialog')).toContainText('payment request is unavailable');
  await expect(image).toHaveCount(0);
  expect(posts).toBe(0);
});
