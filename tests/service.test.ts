import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type TestContext, test } from 'node:test';
import type { Scan } from '../src/core/archive.ts';
import {
  AMOUNT,
  commitment,
  GENESIS,
  type Header,
  hash,
  type Manifest,
  manifest,
  nonce,
  nowSeconds,
  PURPOSE,
  pack,
  profileBytes,
  reveal,
  SOURCE,
  signedBytes,
  utc,
} from '../src/core/format.ts';
import { zip321 } from '../src/core/session.ts';
import { Database } from '../src/server/database.ts';
import { application } from '../src/server/http.ts';
import { outside } from '../src/server/paths.ts';
import { makeService, openService } from '../src/server/service.ts';

function temporary(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'pv-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function draft(m: Manifest, deadline = utc(nowSeconds() + 120)) {
  return reveal({
    format: m.format,
    profile: m.profile,
    network: m.network,
    number: '1',
    previous: GENESIS,
    deadline,
    asset: 'ZEC',
    comparison: 'lt',
    currency: 'USD',
    cents: '67891234',
    comment: 'Private until this is opened',
    salt: nonce(),
  });
}

test('two writers, repeat action, restart, recovery, deadline and no early content on disk', async (t) => {
  const dir = temporary(t);
  const settings = { dir, mode: 'fixture', payment: 'fixture' } as const;
  const one = await openService(settings);
  const two = await openService(settings);
  const m = (await one.snapshot()).manifest;
  const r = draft(m);
  const a = await commitment(r);
  const b = await commitment({ ...r, salt: nonce() });
  const result = await Promise.allSettled([one.seal(a), two.seal(b)]);
  assert.equal(result.filter((x) => x.status === 'fulfilled').length, 1);
  const winner = result[0].status === 'fulfilled' ? a : b;
  await one.seal(winner);
  await assert.rejects(one.seal({ ...winner, salt: r.salt }));
  await assert.rejects(one.publish(r), /not arrived/);
  assert.equal((await one.snapshot()).scan?.notes.length, 1);
  two.close();
  one.close();
  for (const name of readdirSync(dir)) {
    const bytes = readFileSync(join(dir, name));
    for (const s of [r.salt, r.comment, r.cents]) assert.ok(!bytes.includes(s));
  }
  const restarted = await openService(settings);
  assert.equal((await restarted.snapshot()).scan?.notes.length, 1);
  await restarted.seal(winner);
  assert.equal((await restarted.snapshot()).scan?.notes.length, 1);
  restarted.close();
});

test('past dates fail and the original file can be published only after the wall-clock deadline', async (t) => {
  const settings = { dir: temporary(t), mode: 'fixture', payment: 'fixture' } as const;
  const app = await openService(settings);
  const m = (await app.snapshot()).manifest;
  await assert.rejects(app.seal(await commitment(draft(m, utc(nowSeconds() - 1)))));
  const r = draft(m, utc(nowSeconds() + 2));
  const stored = JSON.stringify(r);
  await app.seal(await commitment(r));
  await assert.rejects(app.publish(r));
  await new Promise((resolve) => setTimeout(resolve, 2100));
  await assert.rejects(app.publish({ ...r, cents: '12000' }));
  await app.publish(JSON.parse(stored));
  await app.publish(JSON.parse(stored));
  assert.deepEqual((await app.snapshot()).disclosures['1'], r);
  app.close();
  const restarted = await openService(settings);
  assert.deepEqual((await restarted.snapshot()).disclosures['1'], r);
  restarted.close();
});

test('fixture and live storage, roles and payment paths never mix', async (t) => {
  const dir = temporary(t);
  const a = await openService({ dir, mode: 'fixture', payment: 'fixture' });
  const m = (await a.snapshot()).manifest;
  assert.throws(() => zip321(m, 'no'));
  a.close();
  await assert.rejects(openService({ dir, mode: 'live', payment: 'zecd' }));
  await assert.rejects(openService({ dir, mode: 'fixture', payment: 'zecd' }));
  await assert.rejects(openService({ dir, mode: 'watch', payment: 'none' }));
  assert.throws(() => outside('examples'));
  assert.throws(() => outside('ignored/subdir/file.key'));
});

test('reconcile a watch scan, full database loss, reorg and disconnected stale state without RPC payments', async (t) => {
  const dir = temporary(t);
  const keys = generateKeyPairSync('ed25519');
  const pub: Omit<Manifest, 'profile'> = {
    format: 'PV1',
    network: 'testnet',
    startHeight: 4800000,
    address: `utest1${'a'.repeat(92)}`,
    authorKey: keys.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('hex'),
    pool: 'ironwood',
    viewKeyFingerprint: nonce(),
    purpose: PURPOSE,
  };
  const m = await manifest({ ...pub, profile: await hash(profileBytes(pub)) });
  const r = draft(m, utc(nowSeconds() - 100));
  const h = await commitment(r);
  const signLocal = (header: Header) =>
    pack(header, sign(null, signedBytes(header), keys.privateKey).toString('hex'));
  const memo = signLocal(h);
  const note = {
    memo,
    txid: nonce(),
    output: 2,
    height: m.startHeight,
    hash: nonce(),
    time: nowSeconds() - 400,
    zatoshi: AMOUNT,
    pool: m.pool,
  };
  const source: Scan = {
    receiver: { address: m.address, viewKeyFingerprint: m.viewKeyFingerprint },
    notes: [note, { ...note, memo: 'spam' }],
    actions: 2,
    from: m.startHeight,
    blocks: 2,
    tip: {
      network: 'testnet',
      source: SOURCE,
      hash: nonce(),
      height: m.startHeight + 1,
      time: nowSeconds(),
      branch: '42e13092',
      protocol: 'mock',
      version: 'mock',
    },
  };
  let offline = false;
  const fake = async () => {
    if (offline) throw Error('offline');
    return source;
  };
  const config = { dir, mode: 'live', payment: 'zip321' } as const;
  let service = makeService(config, m, new Database(dir, m.profile), signLocal, fake);
  const first = await service.snapshot();
  assert.equal(first.scan?.notes.length, 1);
  assert.deepEqual(first.disclosures, {});
  await service.publish(JSON.parse(JSON.stringify(r)));
  assert.deepEqual((await service.snapshot()).disclosures['1'], r);
  service.close();
  service = makeService(config, m, new Database(dir, m.profile), signLocal, fake);
  offline = true;
  const stale = await service.snapshot();
  assert.match(String(stale.warning), /Cached/);
  assert.equal(stale.scan?.notes[0].memo, memo);
  await assert.rejects(service.publish(r));
  offline = false;
  source.notes = [];
  const changed = await service.snapshot(true);
  assert.equal(changed.pending[0].phase, 'detached');
  assert.deepEqual(changed.disclosures, {});
  source.notes = [{ ...note, hash: nonce() }];
  assert.equal((await service.snapshot(true)).pending.length, 0);
  const next = await commitment({ ...draft(m), number: '2', previous: h.digest });
  await service.seal(next);
  await service.seal(next);
  const waiting = (await service.snapshot()).pending;
  assert.equal(waiting.length, 1);
  assert.equal(waiting[0].phase, 'request');
  assert.match(zip321(m, waiting[0].memo), /^zcash:utest1/);
  service.close();
  const readOnly = makeService({ ...config, mode: 'watch', payment: 'none' }, m, null, null, fake);
  await assert.rejects(readOnly.seal(next));
  await assert.rejects(readOnly.publish(r));
  assert.equal((await readOnly.snapshot()).scan?.notes.length, 1);
  readOnly.close();
});

test('loopback origin, methods, request limits, session protection and private-route isolation', async (t) => {
  const app = await openService({ dir: temporary(t), mode: 'fixture', payment: 'fixture' });
  const server = application(app, 'fixture');
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
    app.close();
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const url = `http://127.0.0.1:${address.port}`;
  const get = await fetch(`${url}/api/state`);
  assert.ok(get.headers.get('content-security-policy')?.includes("connect-src 'self'"));
  assert.equal(get.headers.get('cache-control'), 'no-store');
  const token = get.headers.get('x-pv-session');
  assert.ok(token);
  const { manifest: m } = await get.json();
  const h = await commitment(draft(m));
  const headers = { 'x-pv-session': token, 'content-type': 'application/json', origin: url };
  const post = { method: 'POST', headers, body: JSON.stringify(h) };
  const status = async (path: string, init?: RequestInit) => (await fetch(url + path, init)).status;
  assert.equal(
    await status('/api/seal', { ...post, headers: { ...headers, origin: 'https://other.example' } }),
    403,
  );
  assert.equal(
    await status('/api/seal', { ...post, headers: { ...headers, 'x-pv-session': 'wrong' } }),
    403,
  );
  assert.equal(
    await status('/api/seal', { ...post, headers: { ...headers, 'content-type': 'text/plain' } }),
    415,
  );
  assert.equal(await status('/api/seal', { ...post, body: 'x'.repeat(17000) }), 413);
  assert.equal(await status('/api/rpc', post), 404);
  assert.equal(await status('/api/scan', post), 400);
  assert.equal(await status('/api/state', { method: 'DELETE' }), 405);
  assert.equal(await status('/.env'), 404);
  assert.equal(await status('/art/%2e%2e%2fpackage.json'), 404);
  assert.equal(await status('/api/seal', post), 200);
  assert.equal(await status('/api/seal', post), 200);
  assert.equal((await app.snapshot()).scan?.notes.length, 1);
  const responses = await Promise.all(Array.from({ length: 12 }, () => status('/api/seal', post)));
  assert.ok(responses.includes(429));
});
