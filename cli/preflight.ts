// Checks prerequisites only. Never open the author's database, scan or send a payment.
import { spawnSync } from 'node:child_process';
import { accessSync, constants, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { audit, compareLedger, type Scan, type Tip, verifyRecord } from '../src/core/archive.ts';
import {
  decodeJson,
  demand,
  FRESH_SECONDS,
  IS_HASH,
  MAX_FILE,
  manifest,
  nowSeconds,
  reveal,
  SOURCE,
} from '../src/core/format.ts';
import { outside, root } from '../src/server/paths.ts';
import { scanner } from '../src/server/scanner.ts';
import { nodeCommitment } from './digest.ts';

const usage = 'node cli/preflight.ts [--pin HEX] [--live --view-key-file FILE [--manifest FILE]]';
const examples = (name: string) => join(root, 'examples', `${name}.json`);
function read(path: string) {
  const stat = statSync(path);
  demand(stat.isFile() && stat.size <= MAX_FILE, 'Invalid file');
  return decodeJson(readFileSync(path, 'utf8'));
}
function available() {
  try {
    const bin = join(
      root,
      'scanner',
      'target',
      'release',
      process.platform === 'win32' ? 'pv-scan.exe' : 'pv-scan',
    );
    accessSync(bin, constants.X_OK);
    return statSync(bin).isFile();
  } catch {
    return false;
  }
}

let stage = usage;
async function check() {
  const { values: v } = parseArgs({
    options: {
      live: { type: 'boolean' },
      pin: { type: 'string' },
      'view-key-file': { type: 'string' },
      manifest: { type: 'string' },
      help: { type: 'boolean' },
    },
  });
  if (v.help) {
    console.log(usage);
    return;
  }
  const key = v['view-key-file'];
  demand(v.live ? key && v.pin : key === undefined && v.manifest === undefined, usage);
  stage = 'Use Node 22.22 or later with native TypeScript support.';
  const [major, minor] = process.versions.node.split('.').map(Number);
  demand(major > 22 || (major === 22 && minor >= 22), stage);
  const rust = spawnSync('rustc', ['--version'], { encoding: 'utf8', timeout: 4000 }).stdout?.match(
    /^rustc (\d+\.\d+\.\d+)/,
  )?.[1];
  const binary = available();
  console.log(
    `Node ${process.versions.node} · rustc ${rust ?? 'unavailable'} (1.91+ to build) · pv-scan ${binary ? 'executable found' : 'missing, run npm run scanner for live mode'}`,
  );
  stage = 'Check the testnet manifest and independently pinned fingerprint.';
  if (v.pin !== undefined) demand(IS_HASH.test(v.pin), stage);
  const m = await manifest(read(v.manifest ?? examples('manifest')), v.pin);
  demand(m.network === 'testnet' && m.pool === 'ironwood', stage);
  console.log(
    `PV1 · testnet · Ironwood · ${v.pin ? 'profile pin matches' : 'self-consistent profile only, get a trusted pin separately'}`,
  );
  if (!v.manifest) {
    stage =
      'Check the bundled receipt, series and disclosures. Restore missing or changed public files.';
    const example = (name: string) => read(examples(name));
    const archive = await audit(m, example('receipt') as Scan, 'replay', nowSeconds());
    const original = reveal(example('reveal'));
    const result = await verifyRecord(archive, original, nodeCommitment);
    const changed = reveal(example('changed'));
    const negative = await verifyRecord(archive, changed, nodeCommitment);
    const comparison = compareLedger(archive, example('truncated') as string[]);
    demand(
      result.content &&
        result.series &&
        archive.entries.length === 2 &&
        compareLedger(archive, example('series') as string[]).matches &&
        !comparison.matches &&
        comparison.missing.join(',') === '2' &&
        negative.author &&
        !negative.content &&
        BigInt(changed.cents) === BigInt(original.cents) + 1n,
      stage,
    );
    console.log(
      'Sample files · signature and disclosure match · changed cent rejected · missing #2 detected',
    );
  }
  if (!v.live || !key) {
    console.log('REPLAY ONLY · no network request. Inclusion, time and coverage remain unchecked.');
    process.exitCode = 2;
    return;
  }
  stage = 'Use a private, dedicated testnet incoming file outside this checkout.';
  const path = outside(key);
  const file = statSync(path);
  demand(
    file.isFile() &&
      file.size > 0 &&
      file.size < 512 &&
      (process.platform === 'win32' || !(file.mode & 0o077)),
    stage,
  );
  stage = 'Build the release scanner with npm run scanner.';
  demand(binary, stage);
  stage = 'The scanner could not match this incoming file to the pinned receiver.';
  const id = await scanner<Scan['receiver']>('identity', path);
  demand(id.address === m.address && id.viewKeyFingerprint === m.viewKeyFingerprint, stage);
  stage = 'No fresh NU8 testnet tip. Check connectivity and local time.';
  const tip = await scanner<Tip>('tip');
  demand(
    tip.source === SOURCE &&
      tip.network === 'testnet' &&
      tip.branch === '42e13092' &&
      Number.isSafeInteger(tip.height) &&
      tip.height >= m.startHeight &&
      IS_HASH.test(tip.hash) &&
      Number.isSafeInteger(tip.time) &&
      Math.abs(tip.time - nowSeconds()) <= FRESH_SECONDS,
    stage,
  );
  console.log(
    `READY · receiver matches · testnet.zec.rocks · NU8 tip ${tip.height} · run verify for an actual scan.`,
  );
}
check().catch(() => {
  // Avoid disclosing file paths, key contents or the text of invalid arguments.
  console.error(`PREFLIGHT STOPPED · ${stage}`);
  process.exitCode = 1;
});
