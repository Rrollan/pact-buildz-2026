import { readFileSync, statSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { audit, compareLedger, type Scan, verifyRecord } from '../src/core/archive.ts';
import {
  decodeJson,
  demand,
  info,
  MAX_FILE,
  manifest,
  nowSeconds,
  price,
  reveal,
  utc,
} from '../src/core/format.ts';
import { outside } from '../src/server/paths.ts';
import { scanner } from '../src/server/scanner.ts';
import { nodeCommitment } from './digest.ts';

const usage = [
  'verify --network testnet --manifest FILE --reveal FILE --view-key-file FILE [--pin SHA256]',
  '       [--ledger FILE] [--source rocks|fastz] [--json]',
  'verify --network testnet --manifest FILE --reveal FILE --offline RECEIPT.json',
  'Only a fresh complete scan can exit 0. Never provide a spending key.',
].join('\n');
function file(name: string | undefined, limit = MAX_FILE) {
  demand(
    name && statSync(name).isFile() && statSync(name).size <= limit,
    'Missing or oversized input file.',
  );
  return readFileSync(name, 'utf8');
}

async function run() {
  const { values: v } = parseArgs({
    options: {
      network: { type: 'string' },
      source: { type: 'string' },
      manifest: { type: 'string' },
      reveal: { type: 'string' },
      'view-key-file': { type: 'string' },
      pin: { type: 'string' },
      offline: { type: 'string' },
      ledger: { type: 'string' },
      json: { type: 'boolean' },
      help: { type: 'boolean' },
    },
  });
  if (v.help) {
    console.log(usage);
    return;
  }
  demand(v.network === 'testnet' && !!v.offline !== !!v['view-key-file'], usage);
  demand(
    !v.source || (!v.offline && ['rocks', 'fastz'].includes(v.source)),
    'Unknown testnet source or offline mode selected.',
  );
  const m = await manifest(decodeJson(file(v.manifest)), v.pin);
  const r = reveal(decodeJson(file(v.reveal)));
  demand(
    m.network === 'testnet' && r.network === m.network && r.profile === m.profile,
    'Profile or network mismatch.',
  );
  const mode = v.offline ? 'replay' : 'live';
  const scan: Scan = v.offline
    ? JSON.parse(file(v.offline, 8 * 1024 * 1024))
    : await scanner<Scan>(
        v.source === 'fastz' ? 'scan-alt' : 'scan',
        outside(String(v['view-key-file'])),
        String(m.startHeight),
      );
  const archive = await audit(m, scan, mode, nowSeconds());
  const result = await verifyRecord(archive, r, nodeCommitment);
  const { entry } = result;
  const shown: unknown = v.ledger ? JSON.parse(file(v.ledger, 8 * 1024 * 1024)) : undefined;
  demand(
    shown === undefined || (Array.isArray(shown) && shown.every((x) => typeof x === 'string')),
    'Ledger must contain an array of signed memos.',
  );
  const comparison = shown ? compareLedger(archive, shown) : undefined;
  const verified = result.verified && comparison?.matches !== false;
  const reason =
    comparison?.matches === false ? 'Published list differs from the signed series.' : result.reason;
  const records = archive.entries.map((e) => ({
    number: e.header.number,
    deadline: e.header.deadline,
    digest: e.header.digest,
    // Identify the containing block even when the reader has no disclosure.
    // Replay metadata still comes from the file. It does not set onTime or complete.
    height: e.note.height || null,
    blockHash: e.note.hash,
    blockTime: e.note.time ? utc(e.note.time) : null,
    timing: e.timing,
    duplicates: e.duplicates,
    conflicts: e.conflicts.length,
    disclosure:
      e.header.number !== r.number ? 'not provided' : result.content ? 'provided' : 'invalid disclosure',
  }));
  const chain = {
    from: scan.from,
    to: scan.tip.height,
    blocks: scan.blocks,
    hash: scan.tip.hash,
    source: scan.tip.source,
    tipTime: utc(scan.tip.time),
  };
  const note = entry?.note;
  if (v.json) {
    console.log(
      JSON.stringify(
        {
          mode,
          profile: m.profile,
          pinned: !!v.pin,
          verified,
          chain,
          author: result.author,
          content: result.content,
          onTime: mode === 'live' ? result.onTime : null,
          complete: result.complete,
          series: mode === 'live' ? result.series && result.complete : null,
          listConsistent: result.series,
          expected: entry?.header.digest,
          computed: result.header.digest,
          reason,
          notesIgnored: archive.ignored,
          records,
          comparison,
          errors: archive.faults,
          inclusion: note && {
            txid: note.txid,
            output: note.output,
            height: note.height,
            hash: note.hash,
            time: note.time,
          },
        },
        null,
        2,
      ),
    );
  } else {
    const check = (ok: boolean) => (ok ? 'PASS' : 'FAIL');
    console.log(v.offline ? 'REPLAY   · Offline files only' : `LIVE TESTNET   · ${scan.tip.source}`);
    console.log(
      `Profile    ${m.profile}${v.pin ? '  PINNED' : '  Compare this fingerprint independently'}`,
    );
    console.log(
      `Record     #${r.number}   ${r.asset} ${r.comparison === 'gte' ? '≥' : '<'} ${price(r.cents)} USD   ·   ${r.deadline}`,
    );
    console.log(`Author     ${check(result.author)}   Ed25519 signature`);
    console.log(`Content    ${check(result.content)}   SHA-256`);
    console.log(`Committed  ${entry?.header.digest ?? 'No signed record'}`);
    console.log(`Computed   ${result.header.digest}`);
    console.log(
      `Timing     ${v.offline ? 'UNCHECKED' : check(result.onTime)}   ${entry?.timing ?? 'no inclusion'}   ${note?.time ? utc(note.time) : ''}`,
    );
    console.log(
      `Scan       ${v.offline ? 'UNCHECKED' : check(result.complete)}   ${chain.from}–${chain.to} inclusive   ·   ${chain.blocks} blocks`,
    );
    console.log(
      `Series     ${v.offline ? 'FILE ONLY' : check(result.series && result.complete)}   ${records.length} signed numbers   ·   ${archive.ignored} ignored`,
    );
    for (const e of records)
      console.log(
        `  #${e.number}   ${e.height ? `block ${e.height}` : 'unconfirmed'}   ·   ${e.disclosure}   ·   ${e.deadline}   ·   ${e.timing}${e.duplicates ? `   ·   duplicates ${e.duplicates}` : ''}${e.conflicts ? '   ·   CONFLICT' : ''}`,
      );
    if (note)
      console.log(
        `Inclusion  ${note.height}   ${note.hash}\nTransfer   ${note.txid}   ironwood:${note.output}`,
      );
    if (comparison)
      console.log(
        `Site list  ${check(comparison.matches)}   Missing numbers ${comparison.missing.join(', ') || 'none'}`,
      );
    for (const error of archive.faults) console.log(`Issue      ${error}`);
    console.log(
      verified
        ? 'VERIFIED   · Signed, unchanged and included before the deadline.'
        : (v.offline && result.content && result.series && comparison?.matches !== false
            ? 'LIMITED    · '
            : 'REJECTED   · ') + reason,
    );
  }
  if (!verified)
    process.exitCode =
      v.offline && result.content && result.series && comparison?.matches !== false ? 2 : 1;
}
run().catch((error) => {
  console.error(`INCONCLUSIVE   · ${info(error)}`);
  process.exitCode = 2;
});
