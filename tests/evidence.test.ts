import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { audit, compareLedger, type Note, type Scan, verifyRecord } from '../src/core/archive.ts';
import { AMOUNT, authenticate, epoch, MARGIN_SECONDS, manifest, reveal } from '../src/core/format.ts';

function read(name: string) {
  return JSON.parse(readFileSync(name, 'utf8'));
}

test('both pending observation files match the mined outputs byte for byte and fail as pending', async () => {
  const m = await manifest(read('examples/manifest.json'));
  const receipt: Scan = read('examples/receipt.json');
  const pending: (Note & { tip: number; tipHash: string; number: string })[] = read(
    'docs/evidence/pending.json',
  );
  assert.equal(pending.length, 2);
  assert.equal(receipt.notes.length, 2);
  for (const [index, p] of pending.entries()) {
    const n = receipt.notes[index];
    const header = await authenticate(m, p.memo);
    assert.equal(p.number, String(index + 1));
    assert.equal(header.number, p.number);
    assert.equal(p.height, 0);
    assert.equal(p.time, null);
    assert.equal(p.hash, null);
    assert.ok(n.height > p.tip && n.hash && n.time);
    assert.ok(epoch(header.deadline) - n.time > MARGIN_SECONDS);
    assert.equal(p.txid, n.txid);
    assert.equal(p.output, n.output);
    assert.equal(p.pool, 'ironwood');
    assert.equal(p.pool, n.pool);
    assert.equal(p.zatoshi, AMOUNT);
    assert.equal(p.zatoshi, n.zatoshi);
    assert.equal(Buffer.byteLength(p.memo), 376);
    assert.equal(p.memo, n.memo);
    const atBroadcast = await audit(
      m,
      { ...receipt, notes: [...receipt.notes.slice(0, index), p] },
      'replay',
      receipt.tip.time,
    );
    assert.equal(atBroadcast.entries.at(-1)?.timing, 'unconfirmed');
    assert.ok(atBroadcast.faults.includes(`Unconfirmed #${p.number}.`));
    assert.equal(atBroadcast.complete, false);
  }
});

test('SIMULATION ONLY · an incomplete provider cannot clear an edited report even when record 1 matches', async (t) => {
  // Exercise the production scanner boundary with an in-memory transport at
  // the saved clock. Nothing here runs or stands in for a fresh network scan.
  const m = await manifest(read('examples/manifest.json'));
  const opening = reveal(read('examples/reveal.json'));
  const source: Scan = read('examples/receipt.json');
  const shortReport = read('examples/truncated.json');
  const full = await audit(m, source, 'live', source.tip.time);
  assert.equal(full.complete, true);
  assert.deepEqual(compareLedger(full, shortReport).missing, ['2']);

  const scan = { ...source, blocks: source.blocks - 1, notes: source.notes.slice(0, 1) };
  const archive = await audit(m, scan, 'live', source.tip.time);
  const result = await verifyRecord(archive, opening);
  const list = compareLedger(archive, shortReport);
  assert.equal(list.matches, true);
  assert.equal(result.author, true);
  assert.equal(result.content, true);
  assert.equal(result.complete, false);
  assert.equal(result.series, false);
  assert.equal(result.verified, false);
  assert.ok(archive.faults.includes('Incomplete scan, stale tip or wrong source.'));
  t.diagnostic('Simulation · 1 block missing · report matches partial data · verification rejected.');
});
