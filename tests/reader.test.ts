import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { audit, type Scan } from '../src/core/archive.ts';
import { canonical, manifest, reveal } from '../src/core/format.ts';
import { recordNumber } from '../src/ui/client.ts';
import { amount, localCents, translate } from '../src/ui/language.ts';
import { listIssues } from '../src/ui/listIssues.ts';
import { flipCent, inspect, publicReceipt, sameEvidence } from '../src/ui/receipt.ts';

const example = (key: string) => JSON.parse(readFileSync(`examples/${key}.json`, 'utf8'));
const m = await manifest(example('manifest'));
const original = reveal(example('reveal'));
const scan: Scan = example('receipt');
const archive = await audit(m, scan, 'replay', scan.tip.time);
const proof = await inspect({ m, scan, archive }, Object.freeze(original));

test('list diagnostics use one-based positions, keep order and repeats distinct, and hide unmatched data', () => {
  const [a, b] = example('series');
  const map = new Map(archive.entries.map((e) => [e.note.memo, e.header.number]));
  const supplied = Object.freeze([b, b, 'untrusted-content', a, b]);
  const result = listIssues(map, supplied);
  assert.deepEqual(result.repeats, [['2', 3]]);
  assert.deepEqual(result.reversal, ['2', '1']);
  assert.equal(result.unknown, 1);
  assert.deepEqual(result.extras, [
    { position: 2, number: '2' },
    { position: 3, number: undefined },
    { position: 5, number: '2' },
  ]);
  assert.equal(JSON.stringify(result).includes('untrusted-content'), false);
  assert.equal(listIssues(map, [a, b, a]).reversal, undefined);
  assert.deepEqual(listIssues(map, [a, b]).extras, []);
  assert.deepEqual(listIssues(map, []).repeats, []);
  assert.equal(archive.entries.length, 2);
});

test('a long repeated import counts every occurrence but bounds the visible issue list', () => {
  const map = new Map(Array.from({ length: 20 }, (_, i) => [`m${i}`, String(i + 1)] as const));
  const repeated = listIssues(map, [...map.keys(), ...map.keys(), ...Array(10000).fill('m0')]);
  assert.equal(repeated.extraCount, 10020);
  assert.equal(repeated.extras.length, 8);
  assert.equal(repeated.moreRepeats, 12);
  assert.deepEqual(repeated.repeats[0], ['1', 10002]);
});

test('locales are presentation only. Reject grouping, mixed separators and lookalike currency', () => {
  for (const [ru, en, cents] of [
    ['0,01', '0.01', '1'],
    ['123,4', '123.4', '12340'],
    ['999999999999,99', '999999999999.99', '99999999999999'],
  ]) {
    assert.equal(localCents(ru, 'ru'), cents);
    assert.equal(localCents(en, 'en'), cents);
    assert.equal(localCents(en, 'ru'), cents);
    assert.throws(() => localCents(ru, 'en'));
  }
  for (const input of [
    '1,234',
    '12,3.5',
    '0,0',
    '1 000',
    '1.000,23',
    '1\u202f200,50',
    '1.2e0',
    '01,09',
  ]) {
    assert.throws(() => localCents(input, 'ru'));
    assert.throws(() => localCents(input, 'en'));
  }
  assert.equal(amount(original.cents, 'ru'), '100\u202f000,00');
  assert.equal(amount(original.cents, 'en'), '100,000.00');
  for (const currency of ['USDT', 'EUR', 'UЅD'])
    assert.throws(() => reveal({ ...original, currency }), /currency/);
  assert.throws(() => reveal({ ...original, deadline: '2026-12-19T20:18:00+05:00' }), /UTC/);
  assert.throws(() => reveal({ ...original, comment: 'я'.repeat(121) }), /120/);
});

test('100 cent toggle cycles recheck the signature without changing the canonical opening or series', async () => {
  const baseline = canonical(original);
  let tested = proof;
  for (let i = 0; i < 100; i++) {
    tested = await flipCent(tested);
    assert.equal(tested.result.author, true);
    assert.equal(tested.result.content, false);
    assert.deepEqual(tested.r, example('changed'));
    tested = await flipCent(tested);
    assert.equal(tested.result.content, true);
    assert.equal(tested.result.verified, false);
    assert.equal(canonical(tested.r), baseline);
    assert.equal(tested.r, original);
  }
  assert.deepEqual(publicReceipt(tested), example('receipt'));
});

test('one cent carries across grouping and the decimal point, and respects the PV1 limit', async () => {
  for (const [cents, expected] of [
    ['1', '2'],
    ['9', '10'],
    ['99', '100'],
    ['199', '200'],
    ['9999', '10000'],
    ['99999', '100000'],
    ['99999999999999', '99999999999998'],
  ]) {
    const local = await inspect({ m, scan, archive }, reveal({ ...original, cents }));
    const edited = await flipCent(local);
    assert.equal(edited.r.cents, expected);
    assert.equal(Math.abs(Number(edited.r.cents) - Number(cents)), 1);
    assert.deepEqual((await flipCent(edited)).r, local.original);
  }
});

test('a pasted record number stays a positive PV1 serial, with optional numero sign', () => {
  for (const input of ['1', '0001', '  № 0001  ', '№\u00a00001', '№\u202f0001', '№0001']) {
    assert.equal(recordNumber(input), '1');
  }
  assert.equal(recordNumber('№ 999999999'), '999999999');
  for (const input of [
    '',
    ' ',
    '№',
    '0000',
    '1.0',
    '№0',
    '№-1',
    '1e1',
    '1.2',
    'O001',
    '1000000000',
    '№ 1 2',
  ]) {
    assert.equal(recordNumber(input), undefined);
  }
});

test('reader, author and transport errors have a Russian equivalent, including simultaneous faults', () => {
  const texts = [
    'src/core/format.ts',
    'src/core/archive.ts',
    'src/ui/client.ts',
    'src/ui/Verify.tsx',
    'src/ui/Seal.tsx',
    'src/server/http.ts',
    'src/server/service.ts',
    'src/server/payer.ts',
  ];
  const cases = texts.flatMap((path) =>
    Array.from(
      readFileSync(path, 'utf8')
        .replace(/\bt\(\s*'[^'\n]*',\s*'[^'\n]*[а-яё][^'\n]*'/gi, '')
        .matchAll(/'([A-Z][^'\n]{4,180}\.)'/g),
      (m) => m[1],
    ),
  );
  for (const phrase of [
    ...cases,
    'Gap before #2. Expected #1. Broken previous commitment at #2.',
    'Conflicting output for #5.',
    'Inconsistent block details at height 77.',
    'Testnet wallet RPC declined the request (-8).',
    'Zcash scan failed. Reader timeout.',
  ]) {
    assert.equal(translate(phrase, 'en'), phrase);
    assert.match(translate(phrase, 'ru'), /[а-яё]/i, phrase);
  }
});

test('receipt export cannot carry extra inbox fields, unrelated payments, openings or foreign memos', async () => {
  const extra = 'unrelated confidential data';
  const untrusted = {
    ...scan,
    other: extra,
    opening: original,
    notes: [
      { ...scan.notes[0], memo: extra },
      { ...scan.notes[0], wallet: extra },
      { ...scan.notes[1], zatoshi: 1, memo: extra },
      scan.notes[1],
    ],
    tip: { ...scan.tip, extra },
    receiver: { ...scan.receiver, extra },
  };
  const checked = await audit(m, untrusted, 'replay', scan.tip.time);
  assert.equal(checked.ignored, 2);
  const sanitized = publicReceipt({ m, scan: untrusted, archive: checked });
  assert.deepEqual(sanitized, scan);
  assert.ok(!JSON.stringify(sanitized).includes(original.salt));
});

test('a regressed scan or changed last record invalidates the whole displayed live receipt', async () => {
  // Synthetic live transport at the historical clock for state comparisons only.
  const live = await audit(m, scan, 'live', scan.tip.time);
  const prior = await inspect({ m, scan, archive: live }, original);
  assert.ok(sameEvidence(prior, m, live));
  for (const current of [
    { ...scan, notes: scan.notes.slice(0, 1) },
    { ...scan, notes: scan.notes.slice(1), blocks: 1 },
    { ...scan, notes: [scan.notes[0], { ...scan.notes[1], hash: 'e'.repeat(64) }] },
    { ...scan, notes: [...scan.notes, scan.notes[1]] },
  ]) {
    assert.equal(sameEvidence(prior, m, await audit(m, current, 'live', scan.tip.time)), false);
  }
  assert.equal(sameEvidence(prior, m, archive), false);
  assert.equal(sameEvidence(prior, { ...m, profile: 'e'.repeat(64) }, live), false);
});

function preflight(...args: string[]) {
  return spawnSync(process.execPath, ['cli/preflight.ts', ...args], {
    encoding: 'utf8',
    timeout: 15000,
  });
}

test('preflight makes no implicit network check and requires a separately supplied live pin and external file', () => {
  const result = preflight('--pin', m.profile);
  assert.equal(result.status, 2);
  assert.match(result.stdout, /REPLAY ONLY/);
  assert.match(result.stdout, /missing #2/);
  const opaque = 'do-not-print-this-path';
  for (const args of [
    ['--pin', 'f'.repeat(64)],
    ['--live', '--view-key-file', opaque],
    ['--view-key-file', opaque],
    ['--live', '--pin', m.profile, '--view-key-file', opaque],
    ['--live', '--pin', m.profile, '--view-key-file', 'examples/manifest.json'],
    ['--live', '--pin', m.profile, '--view-key-file', opaque, '--manifest', 'examples/reveal.json'],
    ['--unknown', opaque],
  ]) {
    const failed = preflight(...args);
    assert.equal(failed.status, 1);
    assert.match(failed.stderr, /PREFLIGHT STOPPED/);
    assert.ok(!(failed.stdout + failed.stderr).includes(opaque));
    assert.ok(!failed.stdout.includes('READY'));
  }
});
