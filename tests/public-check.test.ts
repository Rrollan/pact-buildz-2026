import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { Scan } from '../src/core/archive.ts';
import { matchesPublicRecords } from '../src/core/public-check.ts';

const { notes, tip }: Scan = JSON.parse(readFileSync('examples/receipt.json', 'utf8'));
const result = { tip, records: notes };
test('a public lookup requires two exact records and a current testnet tip', () => {
  const ok = (value: typeof result) => matchesPublicRecords(value, notes, tip.time);
  assert.equal(ok(result), true);
  assert.equal(ok({ ...result, records: notes.slice(0, 1) }), false);
  for (const key of ['txid', 'hash', 'height', 'output', 'time'] as const) {
    const edited = structuredClone(result);
    Object.assign(edited.records[0], { [key]: notes[1][key] });
    assert.equal(ok(edited), false, key);
  }
  for (const patch of [
    { time: tip.time - 901 },
    { time: tip.time + 901 },
    { source: 'untrusted' },
    { branch: 'invalid' },
    { height: notes[0].height },
    { hash: 'bad' },
  ]) {
    assert.equal(ok({ ...result, tip: { ...tip, ...patch } }), false);
  }
});
