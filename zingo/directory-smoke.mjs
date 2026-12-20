// Test instrumentation for a fresh, seedless Electron main process only.
// Simulations never call the host. The live mode forwards strictly bounded
// directory requests and counts method names, never bodies or response data.
import { strict as assert } from 'node:assert';
import { expect } from '@playwright/test';
import { ZNS_NETWORKS } from 'zcashname-sdk';

export async function monitor(app, simulated, request) {
  const spec = {
    simulated,
    endpoint: ZNS_NETWORKS.testnet.urls[0],
    registry: simulated ? ZNS_NETWORKS.testnet.viewingKey : '',
    good: request.binding.address,
    different: request.manifest.address,
    name: request.binding.name.split('.')[0],
  };
  await app.evaluate((_, spec) => {
    const raw = globalThis.fetch;
    const probe = { calls: [], mode: 'match', blocked: 0, aborts: 0 };
    globalThis.pvDirectoryProbe = probe;
    globalThis.fetch = async (url, init) => {
      const body = JSON.parse(init?.body || '{}');
      const { method, params } = body;
      if (
        String(url) !== spec.endpoint ||
        init?.method !== 'POST' ||
        init.credentials !== 'omit' ||
        init.redirect !== 'error' ||
        body.id !== 1 ||
        body.jsonrpc !== '2.0' ||
        Object.keys(body).length !== 4 ||
        !(
          (method === 'status' && Object.keys(params).length === 0) ||
          (method === 'list_names' &&
            Object.keys(params).length === 2 &&
            params.limit === 250 &&
            Number.isSafeInteger(params.offset) &&
            params.offset >= 0)
        )
      ) {
        probe.blocked++;
        throw new Error('Unexpected request');
      }
      probe.calls.push(method);
      if (!spec.simulated) return raw(url, init);
      if (probe.mode === 'offline') throw new Error('Test directory unavailable');
      if (probe.mode === 'pending') {
        return new Promise((_, reject) =>
          init.signal.addEventListener(
            'abort',
            () => {
              probe.aborts++;
              reject(new Error('Cancelled'));
            },
            { once: true },
          ),
        );
      }
      const result =
        method === 'status'
          ? {
              viewing_key: spec.registry,
              synced: true,
              synced_height: 4763000,
            }
          : {
              total: 1,
              offset: 0,
              limit: 250,
              items: [
                {
                  name: spec.name,
                  address: probe.mode === 'changed' ? spec.different : spec.good,
                  txid: '1'.repeat(64),
                  height: 4761543,
                  last_action: 'claim',
                  expires_at: 'none',
                },
              ],
            };
      return Response.json({ jsonrpc: '2.0', id: 1, result });
    };
  }, spec);
  return {
    set: (mode) =>
      app.evaluate((_, mode) => {
        globalThis.pvDirectoryProbe.mode = mode;
      }, mode),
    read: () => app.evaluate(() => globalThis.pvDirectoryProbe),
  };
}

export async function negativePaths({ page, button, shot, control, box, source, file, probe }) {
  const reset = async (mode, open = false) => {
    if (open) await control.click();
    else await button('Another request').click();
    await probe.set(mode);
    await file.setInputFiles(source);
    await page.getByText(/Profile pinned/).waitFor();
    await expect(box).not.toBeChecked();
    await expect(button('Look up now')).toBeDisabled();
  };
  const run = async (action = 'Look up now') => {
    await box.check();
    await button(action).click();
  };
  const blocked = async (text, name) => {
    await expect(page.getByRole('alert')).toContainText(text);
    await expect(box).toHaveCount(0);
    await expect(button('Recheck & review')).toHaveCount(0);
    await expect(page.getByText('Review complete · no transaction')).toHaveCount(0);
    await shot(name);
  };
  await box.check();
  await button('Cancel review').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  assert.deepEqual((await probe.read()).calls, []);
  await shot('cancelled');
  await reset('offline', true);
  await run();
  await blocked('Testnet ZNS unavailable', 'offline');
  await reset('changed');
  await run();
  await blocked('Recipient changed', 'mismatch');
  await reset('match');
  await run();
  await expect(button('Recheck & review')).toBeDisabled();
  await probe.set('changed');
  await run('Recheck & review');
  await blocked('Recipient changed', 'drift');
  await reset('pending');
  const before = (await probe.read()).calls.length;
  await run();
  await expect.poll(async () => (await probe.read()).calls.length).toBe(before + 1);
  await button('Cancel review').click();
  await expect.poll(async () => (await probe.read()).aborts).toBe(1);
  await reset('match', true);
  const counts = await probe.read();
  assert.deepEqual(counts.calls, [
    'status',
    ...Array.from({ length: 3 }, () => ['status', 'list_names', 'status']).flat(),
    'status',
  ]);
  assert.equal(counts.blocked, 0);
  console.log(
    'Simulated directory in Zingo PC · offline, initial mismatch, drift on repeat and two cancellations passed.',
  );
}
