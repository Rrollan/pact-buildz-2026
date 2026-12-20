import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { checkOverpay } from './overpay.mjs';

const canary = '0A'.repeat(32);
const credentials = { provider: 'overpay.com', token: canary };
test('disabled without provider confirmation or token, even with arbitrary order flags', async () => {
  let calls = 0;
  const unavailable = async () => {
    calls++;
    throw Error();
  };
  for (const provider of ['off', 'https://example.org', 'overpay.com.evil', undefined]) {
    assert.equal(await checkOverpay({ provider, token: canary, orders: true }, unavailable), 'disabled');
  }
  for (const token of [
    undefined,
    '',
    'abc\n123',
    'foo bar',
    'x'.repeat(64),
    canary.slice(1),
    `${canary}0`,
    `${canary}\n`,
  ]) {
    assert.equal(await checkOverpay({ ...credentials, token }, unavailable), 'not-configured');
  }
  assert.equal(calls, 0);
  const result = spawnSync(process.execPath, ['integrations/overpay.mjs'], {
    encoding: 'utf8',
    env: { OVERPAY_PROVIDER: 'overpay.com' },
  });
  assert.equal(result.status, 2);
  assert.match(result.stdout, /not-configured.*orders disabled/);
  const off = spawnSync(process.execPath, ['integrations/overpay.mjs'], {
    encoding: 'utf8',
    env: { OVERPAY_API_KEY: canary },
  });
  assert.equal(off.status, 0);
  assert.match(off.stdout, /disabled.*orders disabled/);
  assert.ok(!off.stdout.includes(canary) && !off.stderr.includes(canary));
});
test('the only request is a bounded GET to the published account API, the response body is discarded', async () => {
  const calls = [];
  const value = await checkOverpay({ ...credentials, orders: true }, async (url, opts) => {
    calls.push({ url, opts });
    return Response.json({ data: { username: 'must-never-log' } });
  });
  assert.equal(value, 'authenticated');
  assert.equal(calls.length, 1);
  const [{ url, opts }] = calls;
  assert.equal(url, 'https://overpay.com/api/v1/account');
  assert.equal(opts.method, 'GET');
  assert.equal(opts.headers.Authorization, `Bearer ${canary}`);
  assert.equal(opts.redirect, 'error');
  assert.equal(opts.credentials, 'omit');
  assert.equal(opts.body, undefined);
  assert.ok(opts.signal instanceof AbortSignal);
});
test('reject redirects, HTML, denied access and transport errors without leaking details', async () => {
  for (const [code, expected] of [
    [302, 'unavailable'],
    [401, 'unauthorized'],
    [403, 'unauthorized'],
    [429, 'unavailable'],
    [500, 'unavailable'],
    [200, 'unavailable'],
  ]) {
    assert.equal(
      await checkOverpay(credentials, async () => new Response(canary, { status: code })),
      expected,
    );
  }
  assert.equal(
    await checkOverpay(credentials, async () => {
      throw Error(canary);
    }),
    'unavailable',
  );
});
test('manual trusted branch only with read-only permissions and no order endpoint', () => {
  const workflow = readFileSync('.github/workflows/overpay.yml', 'utf8');
  assert.match(workflow, /workflow_dispatch:/);
  assert.ok(workflow.includes("github.repository == 'Rrollan/pact-buildz-2026'"));
  assert.match(workflow, /contents: read/);
  assert.match(workflow, /refs\/heads\/submission/);
  assert.match(workflow, /secrets\.OVERPAY_API_KEY/);
  assert.doesNotMatch(workflow, /pull_request|push:|write-all/);
  assert.doesNotMatch(readFileSync('integrations/overpay.mjs', 'utf8'), /\/orders|POST|PATCH|DELETE/);
});
