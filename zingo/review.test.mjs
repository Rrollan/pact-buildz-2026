import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { ZNS_NETWORKS } from 'zcashname-sdk';

const local = createRequire(import.meta.url);
const { createReview, normalize, inspect, PREFIX, ENDPOINT, AGE_MS } = local(
  process.env.PV_ZINGO_COPY
    ? join(resolve(process.env.PV_ZINGO_COPY), 'public', 'pvReview.cjs')
    : './overlay/public/pvReview.cjs',
);
const file = readFileSync(new URL('../examples/support.json', import.meta.url), 'utf8');
const request = JSON.parse(file);
const { binding: b, manifest: m } = request;
const pin = JSON.parse(
  readFileSync(new URL('../examples/manifest.json', import.meta.url), 'utf8'),
).profile;
const link = PREFIX + Buffer.from(JSON.stringify(request)).toString('base64url');
const initial = b.issuedAt * 1000 + 1000;
const sample = () => ({
  name: b.name.split('.')[0],
  address: b.address,
  txid: '1'.repeat(64),
  height: 4761543,
  last_action: 'claim',
  expires_at: 'none',
});
const inspectInput = { text: file, pin, action: 'inspect', chain: 'test', consent: false };
const lookup = { ...inspectInput, action: 'lookup', consent: true };
const repeat = { ...lookup, action: 'repeat' };

function setup() {
  const state = {
    time: initial,
    row: sample(),
    calls: [],
    lost: false,
    stalled: false,
    wrongPin: false,
    tip: 4763000,
    cacheAge: 0,
    parseOK: true,
    broken: false,
  };
  const review = createReview({
    clock: () => state.time,
    parse: async (address) => ({
      status: 'success',
      address_kind: 'unified',
      chain_name: state.parseOK && [b.address, m.address].includes(address) ? 'test' : 'main',
      can_receive_memo: true,
      expiry_time: null,
      expiry_height: null,
    }),
    transport: async (url, init) => {
      if (state.lost) throw Error('offline');
      state.calls.push({ url, init });
      const { method } = JSON.parse(init.body);
      const result =
        method === 'status'
          ? {
              synced: !state.stalled,
              synced_height: state.tip,
              viewing_key: state.wrongPin ? 'other' : ZNS_NETWORKS.testnet.viewingKey,
            }
          : {
              items: state.row ? [state.row] : [],
              limit: 250,
              total: state.broken ? 2 : Number(!!state.row),
              offset: 0,
            };
      return Response.json(
        { jsonrpc: '2.0', id: 1, result },
        { headers: { age: String(state.cacheAge) } },
      );
    },
  });
  return { state, review };
}

test('testnet SDK source pin, same author, fresh consent twice, exact egress', async () => {
  assert.deepEqual(ZNS_NETWORKS.testnet.urls, [ENDPOINT]);
  assert.equal(inspect(link, pin, initial).profile, m.profile);
  assert.equal(normalize('ZingoKnowsNames.zec'), b.name);
  assert.equal(b.purpose, 'demo');
  const { state, review } = setup();
  assert.equal((await review(inspectInput)).binding.address, b.address);
  assert.equal((await review({ ...lookup, consent: false })).reason, 'consent');
  assert.equal(state.calls.length, 0);
  const result = await review(lookup);
  assert.equal(result.current.address, b.address);
  assert.equal(result.current.confirmations, state.tip - state.row.height + 1);
  assert.equal(result.repeated, false);
  state.tip++;
  const after = await review(repeat);
  assert.equal(after.repeated, true);
  assert.equal(after.current.tip, state.tip);
  assert.equal((await review(repeat)).reason, 'stale');
  assert.equal(state.calls.length, 6);
  for (const { url, init } of state.calls) {
    assert.equal(url, ENDPOINT);
    assert.equal(init.redirect, 'error');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.cache, 'no-store');
    assert.equal(init.method, 'POST');
    const rpc = JSON.parse(init.body);
    assert.ok(['status', 'list_names'].includes(rpc.method));
    assert.deepEqual(rpc, {
      jsonrpc: '2.0',
      id: 1,
      method: rpc.method,
      params: rpc.method === 'status' ? {} : { limit: 250, offset: 0 },
    });
    assert.doesNotMatch(
      JSON.stringify(init),
      /utest1|zingoknowsnames|profile|salt|history|disclosure|wallet/i,
    );
  }
});

const edit = (patch) => JSON.stringify({ ...request, binding: { ...b, ...patch } });
for (const [name, text, reason] of [
  ['unsigned address override', JSON.stringify({ ...request, address: m.address }), 'format'],
  ['query graft', `${link}?address=${m.address}`, 'format'],
  [
    'duplicate key',
    JSON.stringify(request).replace('{"manifest"', '{"address":"a","address":"b","manifest"'),
    'format',
  ],
  ['address substitution', edit({ address: m.address }), 'signature'],
  ['different network', edit({ network: 'mainnet' }), 'network'],
  ['Cyrillic confusable', edit({ name: 'zіngoknowsnames.zcash' }), 'name'],
  ['Unicode Kelvin folding', edit({ name: 'K.zcash' }), 'name'],
  ['trailing dot', edit({ name: `${b.name}.` }), 'name'],
  ['no binding', JSON.stringify({ manifest: m }), 'missing'],
  ['forged signature', JSON.stringify({ ...request, signature: '01'.repeat(64) }), 'signature'],
  [
    'profile substitution',
    JSON.stringify({ ...request, manifest: { ...m, startHeight: m.startHeight + 1 } }),
    'pin',
  ],
  ['wrong domain', edit({ domain: 'PredictionVault/profile' }), 'binding'],
  ['future statement', edit({ issuedAt: b.issuedAt + 2 }), 'time'],
  ['different signer', edit({ authorKey: '0'.repeat(64) }), 'profile'],
  ['unrecognized scheme', `zcash:${b.address}`, 'format'],
])
  test(`${name} fails locally before any egress`, async () => {
    const { state, review } = setup();
    assert.deepEqual(await review({ ...lookup, text }), { ok: false, reason });
    assert.equal(state.calls.length, 0);
  });

test('independent profile and native parser required on testnet', async () => {
  const { state, review } = setup();
  assert.equal((await review({ ...lookup, pin: '0'.repeat(64) })).reason, 'pin');
  assert.equal((await review({ ...lookup, chain: 'main' })).reason, 'network');
  state.parseOK = false;
  assert.equal((await review(lookup)).reason, 'address');
  assert.equal(state.calls.length, 0);
});

for (const [what, mutate, reason] of [
  [
    'address changed',
    (s) => {
      s.row.address = m.address;
    },
    'changed',
  ],
  [
    'registration replaced',
    (s) => {
      s.row.txid = '2'.repeat(64);
    },
    'changed',
  ],
  [
    'network lost',
    (s) => {
      s.lost = true;
    },
    'offline',
  ],
  [
    'old response',
    (s) => {
      s.cacheAge = 50;
    },
    'offline',
  ],
  [
    'expired decision',
    (s) => {
      s.time += AGE_MS;
    },
    'stale',
  ],
  [
    'clock went backwards',
    (s) => {
      s.time -= 1;
    },
    'stale',
  ],
  [
    'wrong registry',
    (s) => {
      s.wrongPin = true;
    },
    'registry',
  ],
  [
    'testnet unavailable',
    (s) => {
      s.broken = true;
    },
    'unavailable',
  ],
  [
    'unsynchronized source',
    (s) => {
      s.stalled = true;
    },
    'stale',
  ],
  [
    'height went backwards',
    (s) => {
      s.tip--;
    },
    'stale',
  ],
  [
    'registration expired',
    (s) => {
      s.row.expires_at = String(b.issuedAt);
    },
    'expired',
  ],
  [
    'not found',
    (s) => {
      s.row = null;
    },
    'not-found',
  ],
  [
    'another network in registry',
    (s) => {
      s.row.address = `u1${m.address.slice(6)}`;
    },
    'network',
  ],
])
  test(`repeat stops on ${what} and consumes the first result`, async () => {
    const { state, review } = setup();
    assert.equal((await review(lookup)).ok, true);
    mutate(state);
    const r = await review(repeat);
    assert.equal(r.ok, false);
    assert.equal(r.reason, reason);
    assert.equal((await review(repeat)).reason, 'stale');
  });
test('first response mismatches, changed link and concurrent checks cannot approve', async () => {
  const { state, review } = setup();
  state.row.address = m.address;
  const mismatch = await review(lookup);
  assert.equal(mismatch.reason, 'changed');
  assert.equal(mismatch.current.address, m.address);
  state.row = sample();
  await review(lookup);
  assert.equal((await review({ ...repeat, text: link })).reason, 'stale');
  const a = review(lookup);
  const b2 = review(inspectInput);
  assert.equal((await a).ok, false);
  assert.equal((await b2).ok, true);
  assert.equal((await review(repeat)).reason, 'stale');
});

test('cancel aborts active transport and consumes recheck permission with no extra lookup', async () => {
  const cancel = { action: 'cancel', text: '', pin: '', chain: 'test', consent: false };
  const { review: finished, state } = setup();
  assert.equal((await finished(lookup)).ok, true);
  const count = state.calls.length;
  assert.equal((await finished(cancel)).reason, 'cancelled');
  assert.equal((await finished(repeat)).reason, 'stale');
  assert.equal(state.calls.length, count);

  const entered = Promise.withResolvers();
  let calls = 0;
  const review = createReview({
    clock: () => initial,
    parse: async () => ({
      status: 'success',
      address_kind: 'unified',
      chain_name: 'test',
      can_receive_memo: true,
      expiry_time: null,
      expiry_height: null,
    }),
    transport: async (_url, { signal }) => {
      calls++;
      entered.resolve(signal);
      return new Promise((_, reject) =>
        signal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true }),
      );
    },
  });
  const running = review(lookup);
  const signal = await entered.promise;
  assert.equal(signal.aborted, false);
  assert.equal((await review(cancel)).reason, 'cancelled');
  assert.equal(signal.aborted, true);
  assert.equal((await running).ok, false);
  assert.equal((await review(repeat)).reason, 'stale');
  assert.equal(calls, 1);
});
