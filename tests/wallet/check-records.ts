// Re-encode the two recorded signed headers in memory. Never send a payment.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import QRCode from 'qrcode';
import type { Scan } from '../../src/core/archive.ts';
import { authenticate, manifest, TAZ } from '../../src/core/format.ts';
import { zip321 } from '../../src/core/session.ts';

const profile = await manifest(JSON.parse(readFileSync('examples/manifest.json', 'utf8')));
const scan: Scan = JSON.parse(readFileSync('examples/receipt.json', 'utf8'));
assert.equal(scan.notes.length, 2);
for (const note of scan.notes) {
  const header = await authenticate(profile, note.memo);
  const uri = zip321(profile, note.memo);
  const png = PNG.sync.read(
    await QRCode.toBuffer(uri, { errorCorrectionLevel: 'M', margin: 4, width: 660 }),
  );
  const read = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
  assert.ok(read && read.data === uri, 'The QR must preserve the entire request.');
  function check(request: string) {
    const result = spawnSync('tests/wallet/target/debug/pv-wallet-check', [], {
      encoding: 'utf8',
      input: [request, profile.address, note.memo].join('\n'),
      timeout: 5000,
    });
    assert.equal(result.error, undefined);
    return result.status;
  }
  assert.equal(check(read.data), 0);
  assert.equal(check(read.data.replace(`amount=${TAZ}`, 'amount=0.00010001')), 1);
  assert.equal(check(read.data.split('&memo=')[0]), 1);
  console.log(`Nº ${header.number} · exact memo accepted, changed amount and absent memo rejected`);
}
