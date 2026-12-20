import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { nodeCommitment } from '../cli/digest.ts';
import {
  audit,
  beforeDeadline,
  compareLedger,
  type Note,
  nextRecord,
  type Scan,
  status,
  verifyRecord,
} from '../src/core/archive.ts';
import {
  AMOUNT,
  authenticate,
  canonical,
  commitment,
  decodeJson,
  epoch,
  GENESIS,
  type Header,
  hash,
  type Manifest,
  manifest,
  NET_START,
  nonce,
  PURPOSE,
  pack,
  parsePrice,
  price,
  profileBytes,
  reveal,
  SOURCE,
  signedBytes,
  utc,
} from '../src/core/format.ts';
import { checkChain } from '../src/server/payer.ts';

const vector = JSON.parse(readFileSync('examples/vector.json', 'utf8'));
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const pub: Omit<Manifest, 'profile'> = {
  format: 'PV1',
  network: 'testnet',
  pool: 'ironwood',
  purpose: PURPOSE,
  address: `utest1${'b'.repeat(100)}`,
  startHeight: NET_START,
  authorKey: publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('hex'),
  viewKeyFingerprint: 'd'.repeat(64),
};
const m = await manifest({ ...pub, profile: await hash(profileBytes(pub)) });
const r = reveal({ ...vector.input, profile: m.profile });
const first = await commitment(r);
const now = epoch(r.deadline) + 100;
const seal = (h: Header) => pack(h, sign(null, signedBytes(h), privateKey).toString('hex'));
function note(h: Header, delta = 0): Note {
  return {
    memo: seal(h),
    txid: nonce(),
    output: 0,
    pool: 'ironwood',
    zatoshi: AMOUNT,
    height: NET_START + delta,
    time: now - 800 + delta,
    hash: nonce(),
  };
}
const scan = (notes: Note[]): Scan => ({
  receiver: { address: m.address, viewKeyFingerprint: m.viewKeyFingerprint },
  tip: {
    network: m.network,
    source: SOURCE,
    branch: '42e13092',
    height: NET_START + 9,
    hash: nonce(),
    time: now,
    protocol: 'v0.7.0',
    version: 'v0.7.0',
  },
  from: NET_START,
  blocks: 10,
  notes,
  actions: notes.length,
});
const check = (notes: Note[]) => audit(m, scan(notes), 'live', now);
const lead = note(first);
const second = await commitment({ ...r, number: '2', salt: nonce(), previous: first.digest });
const third = await commitment({ ...r, number: '3', salt: nonce(), previous: second.digest });

test('synthetic bytes and fixed SHA-256 agree between Web Crypto and Node', async () => {
  assert.equal(canonical(vector.input), vector.canonical);
  assert.equal((await commitment(vector.input)).digest, vector.digest);
  assert.equal((await nodeCommitment(vector.input)).digest, vector.digest);
  assert.equal(JSON.stringify(vector.input).includes('Café'), true);
  assert.equal(nonce().length, 64);
  assert.notEqual(nonce(), nonce());
});
test('strict cents, date round trip and offsets', () => {
  for (const p of [
    '',
    '-1',
    '1e5',
    '1E-2',
    '0',
    '01',
    '12.',
    '2.500',
    '+3',
    '1,000',
    '5\n',
    ' 5',
    '12 00',
    '1.٢',
    '1000000000000',
  ])
    assert.throws(() => parsePrice(p));
  assert.equal(parsePrice('100000.0'), '10000000');
  assert.equal(price(parsePrice('0.01')), '0.01');
  assert.equal(price(parsePrice('1234567.89')), '1,234,567.89');
  for (const s of [
    '2026-02-29T12:30:00Z',
    '2026-12-19T12:00:00+03:00',
    '2026-12-19T12:00:00.999Z',
    '2028-01-02T24:00:00Z',
  ])
    assert.throws(() => epoch(s));
  assert.equal(utc(epoch('2028-02-29T12:30:00Z')), '2028-02-29T12:30:00Z');
});
test('exact-schema limits and canonical Unicode', () => {
  for (const patch of [
    { asset: '' },
    { asset: 'btc' },
    { salt: 'short' },
    { comparison: 'LT' },
    { currency: 'EUR' },
    { cents: 1 },
    { number: '01' },
    { network: 'mainnet' },
    { extra: 'ignored?' },
    { comment: 'x'.repeat(121) },
    { comment: '\u202e' },
    { comment: 'Cafe\u0301' },
  ])
    assert.throws(() => reveal({ ...r, ...patch }));
  assert.throws(() => decodeJson('x'.repeat(16_385)));
});
test('signed public memo is compact, private opening absent, Ed25519 round trips', async () => {
  const memo = lead.memo;
  assert.ok(Buffer.byteLength(memo) < 512);
  for (const x of [r.salt, r.comment, r.asset, r.cents]) assert.ok(!memo.includes(x));
  assert.deepEqual(await authenticate(m, memo), first);
  await assert.rejects(authenticate(m, `${memo} `));
  await assert.rejects(authenticate(m, 'a'.repeat(513)));
  for (let i = 0; i < 8; i++) {
    const fields = JSON.parse(memo);
    fields[i] = (fields[i][0] === 'a' ? 'b' : 'a') + fields[i].slice(1);
    await assert.rejects(authenticate(m, JSON.stringify(fields)));
  }
});
test('one cent, salt, date, network, number, previous digest, profile, asset and direction are bound', async () => {
  const a = await check([lead]);
  assert.ok((await verifyRecord(a, r)).verified);
  for (const change of [
    { cents: '10000001' },
    { salt: nonce() },
    { deadline: utc(epoch(r.deadline) + 1) },
    { network: 'fixture' },
    { number: '2' },
    { previous: nonce() },
    { profile: nonce() },
    { asset: 'ETH' },
    { comparison: 'lt' },
    { comment: 'Café' },
  ]) {
    const altered = reveal({ ...r, ...change });
    const verdict = await verifyRecord(a, altered, nodeCommitment);
    assert.equal(verdict.verified, false);
    assert.equal(verdict.content, false);
    assert.notEqual(verdict.header.digest, first.digest);
  }
});
test('profile pin detects a changed key, receiver and later start even with recomputed ID', async () => {
  for (const patch of [
    { authorKey: nonce() },
    { startHeight: m.startHeight + 1 },
    { address: `utest1${'a'.repeat(100)}` },
  ]) {
    const newer = { ...m, ...patch };
    await assert.rejects(manifest(newer));
    await assert.rejects(manifest({ ...newer, profile: await hash(profileBytes(newer)) }, m.profile));
  }
  await assert.rejects(
    audit(
      m,
      { ...scan([lead]), receiver: { address: m.address, viewKeyFingerprint: nonce() } },
      'live',
      now,
    ),
  );
});
test('spurious payments, foreign signatures and duplicates cannot pad the count', async () => {
  const other = generateKeyPairSync('ed25519');
  const spam = pack(first, sign(null, signedBytes(first), other.privateKey).toString('hex'));
  const archive = await check([
    { ...lead, memo: spam },
    { ...lead, memo: 'spam' },
    lead,
    note(first, 1),
    { ...lead, zatoshi: AMOUNT + 1 },
    { ...lead, pool: 'fixture' },
    note(second, 2),
  ]);
  assert.equal(archive.ignored, 4);
  assert.equal(archive.entries.length, 2);
  assert.equal(archive.entries[0].duplicates, 1);
  assert.equal(nextRecord(archive).number, '3');
  assert.ok((await verifyRecord(archive, r)).verified);
});
test('same-number equivocation and missing middle remain failures, including after the requested number', async () => {
  const conflict = await check([lead, note(second, 1), note({ ...second, digest: nonce() }, 2)]);
  assert.equal(status(conflict.entries[1], false, now), 'Conflict');
  assert.equal((await verifyRecord(conflict, r)).verified, false);
  assert.throws(() => nextRecord(conflict));
  for (const notes of [
    [lead, note(third, 2)],
    [lead, note({ ...second, previous: GENESIS }, 1)],
    [note(first, 3), note(second, 1)],
  ]) {
    assert.equal((await verifyRecord(await check(notes), r)).series, false);
  }
});
test('suppressed tail and reordered site list detected even when the target is present', async () => {
  const other = note(second, 2);
  const archive = await check([lead, other]);
  assert.deepEqual(compareLedger(archive, [lead.memo]), { matches: false, missing: ['2'] });
  assert.ok(!compareLedger(archive, [other.memo, lead.memo]).matches);
  assert.ok(compareLedger(archive, [lead.memo, other.memo]).matches);
});
test('late and uncertain blocks fail. An identical replay cannot move the first block time.', async () => {
  const end = epoch(r.deadline);
  for (const [delta, expected] of [
    [-91, 'early'],
    [-90, 'uncertain'],
    [-1, 'uncertain'],
    [0, 'late'],
    [5, 'late'],
  ] as const) {
    const earlier = { ...lead, time: end + delta };
    const view = await check([note(first, 3), earlier]);
    assert.equal(beforeDeadline(first, earlier.time), expected);
    assert.equal((await verifyRecord(view, r)).verified, expected === 'early');
  }
});
test('mempool, removal and reorg recalculate from canonical data', async () => {
  const pending = { ...lead, hash: null, time: null, height: 0 };
  const unmined = await check([pending]);
  assert.equal(status(unmined.entries[0], false, now), 'Pending');
  assert.equal((await verifyRecord(unmined, r)).verified, false);
  assert.equal((await verifyRecord(await check([lead]), r)).verified, true);
  assert.equal((await verifyRecord(await check([]), r)).verified, false);
  const replacement = { ...lead, hash: nonce(), time: now };
  assert.equal((await verifyRecord(await check([replacement]), r)).verified, false);
});
test('unknown source, incomplete scan, stale tip and offline imports do not yield live verdicts', async () => {
  const s = scan([lead]);
  for (const changed of [
    { ...s, from: s.from + 1 },
    { ...s, blocks: s.blocks - 1 },
    { ...s, tip: { ...s.tip, time: now - 2000 } },
    { ...s, tip: { ...s.tip, source: 'https://example.invalid' } },
  ]) {
    const a = await audit(m, changed, 'live', now);
    assert.equal(a.complete, false);
    assert.equal((await verifyRecord(a, r)).verified, false);
  }
  const offline = await audit(m, s, 'replay', now);
  const verdict = await verifyRecord(offline, r);
  assert.ok(verdict.content && !verdict.verified);
  assert.throws(() => nextRecord(offline));
});
test('no cross-network or stale payer can spend', () => {
  const good = {
    chain: 'test',
    blocks: NET_START,
    headers: NET_START,
    initialblockdownload: false,
    consensus: { chaintip: '42e13092', nextblock: '42e13092' },
  };
  checkChain(good, NET_START);
  for (const patch of [
    { chain: 'main' },
    { chain: 'regtest' },
    { initialblockdownload: true },
    { blocks: 1 },
    { consensus: { ...good.consensus, nextblock: 'unknown' } },
  ])
    assert.throws(() => checkChain({ ...good, ...patch }, NET_START));
});
test('ledger disclosure states depend on time, not publication success', async () => {
  const e = (await check([lead])).entries[0];
  assert.equal(status(e, false, epoch(r.deadline) - 1), 'Sealed');
  assert.equal(status(e, false, epoch(r.deadline)), 'Due');
  assert.equal(status(e, false, epoch(r.deadline) + 900), 'Overdue');
  assert.equal(status(e, true, now), 'Revealed');
});

test('inconsistent timestamps, output reuse and unsafe receipt metadata cannot establish a series', async () => {
  const a = note(first);
  const b = note(second);
  const faults = await check([a, b]);
  assert.ok(faults.faults.some((x) => x.includes('block details')));
  const sameBlock = { ...b, hash: a.hash, time: a.time };
  assert.ok((await verifyRecord(await check([a, sameBlock]), r)).verified);
  const reused = await check([a, { ...sameBlock, txid: a.txid, output: a.output }]);
  assert.ok(reused.faults.some((x) => x.includes('Conflicting output')));
  const s = scan([a]);
  for (const patch of [{ source: '\x1b[2J' }, { time: 8e12 }, { height: '123' }]) {
    await assert.rejects(
      audit(m, { ...s, tip: { ...s.tip, ...patch } } as Scan, 'replay', now),
      /metadata/,
    );
  }
});
