import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const profile = JSON.parse(readFileSync('examples/manifest.json', 'utf8')).profile;

function run(opening: string, ...args: string[]) {
  const result = spawnSync(
    process.execPath,
    [
      'cli/verify.ts',
      '--network',
      'testnet',
      '--manifest',
      'examples/manifest.json',
      '--reveal',
      `examples/${opening}.json`,
      '--offline',
      'examples/receipt.json',
      '--json',
      ...args,
    ],
    { encoding: 'utf8', timeout: 10000 },
  );
  assert.equal(result.error, undefined);
  return result;
}

test('a signed historical file can never exit as a fresh successful check', () => {
  const output = run('reveal', '--pin', profile, '--ledger', 'examples/series.json');
  assert.equal(output.status, 2);
  const r = JSON.parse(output.stdout);
  assert.ok(r.content && r.author && r.listConsistent && r.pinned && r.comparison.matches);
  assert.ok(!r.verified && !r.complete);
  assert.equal(r.mode, 'replay');
  assert.equal(r.onTime, null);
  assert.equal(r.series, null);
  assert.equal(r.records[1].disclosure, 'not provided');
  assert.equal(r.inclusion.height, 4762768);
  assert.equal(r.records[0].height, r.inclusion.height);
  assert.equal(r.records[0].blockHash, r.inclusion.hash);
  assert.equal(r.records[1].height, 4762832);
  assert.match(r.records[1].blockHash, /^[a-f0-9]{64}$/);
  assert.equal(r.records[1].blockTime, '2026-12-19T15:31:08Z');
  assert.equal(r.expected, r.computed);
});
test('one cent fails while the author signature and signed list are unchanged', () => {
  const output = run('changed', '--pin', profile);
  assert.equal(output.status, 1);
  const r = JSON.parse(output.stdout);
  assert.ok(r.author && !r.content && r.listConsistent);
  assert.equal(r.records[0].disclosure, 'invalid disclosure');
  assert.notEqual(r.computed, r.expected);
  assert.match(r.reason, /Commitment mismatch/);
});
test('a missing final number is named, even when the first disclosure matches', () => {
  const output = run('reveal', '--ledger', 'examples/truncated.json');
  assert.equal(output.status, 1);
  const r = JSON.parse(output.stdout);
  assert.ok(r.content && r.author && !r.verified);
  assert.deepEqual(r.comparison, { matches: false, missing: ['2'] });
  assert.match(r.reason, /Published list differs/);
});
test('reader rejects a changed pin or mixed offline and network settings', () => {
  const changed = run('reveal', '--pin', 'e'.repeat(64));
  assert.equal(changed.status, 2);
  assert.match(changed.stderr, /Profile changed/);
  const mixed = run('reveal', '--view-key-file', 'unused');
  assert.equal(mixed.status, 2);
  assert.match(mixed.stderr, /INCONCLUSIVE/);
  const mistaken = run('reveal', '--source', 'rocks');
  assert.equal(mistaken.status, 2);
  assert.match(mistaken.stderr, /offline mode/);
});
