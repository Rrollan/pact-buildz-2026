import { type Archive, type Scan, type Verdict, verifyRecord } from '../core/archive.ts';
import { ALT_SOURCE, IS_HASH, type Manifest, type Reveal, reveal, SOURCE } from '../core/format.ts';

export type Collection = { m: Manifest; scan: Scan; archive: Archive };
export type Proof = Collection & {
  original: Reveal;
  r: Reveal;
  result: Verdict;
  originalMatches: boolean;
  altered: boolean;
};

export async function inspect(collection: Collection, original: Reveal): Promise<Proof> {
  const result = await verifyRecord(collection.archive, original);
  return {
    ...collection,
    original,
    r: original,
    result,
    originalMatches: result.content,
    altered: false,
  };
}

export async function flipCent(proof: Proof): Promise<Proof> {
  const { original, archive, altered } = proof;
  // Carry through every nine. Only the largest representable PV1 price must move down.
  const delta = original.cents === '99999999999999' ? -1n : 1n;
  const r = altered ? original : reveal({ ...original, cents: String(BigInt(original.cents) + delta) });
  const result = await verifyRecord(archive, r);
  return { ...proof, r, result, altered: !altered };
}

// Never echo an imported object or a raw inbox scan. Exclude unrelated payments,
// unknown properties, private openings and even unauthenticated memo strings.
export function publicReceipt({ m, scan, archive }: Collection): Scan {
  const { tip, from, blocks, actions } = scan;
  const safeId = (s: unknown) =>
    typeof s === 'string' && /^[a-zA-Z0-9.+_-]{1,32}$/.test(s) ? s : 'unknown';
  return {
    receiver: { address: m.address, viewKeyFingerprint: m.viewKeyFingerprint },
    tip: {
      network: m.network,
      time: tip.time,
      height: tip.height,
      source: [SOURCE, ALT_SOURCE].includes(tip.source) ? tip.source : 'saved',
      hash: typeof tip.hash === 'string' && IS_HASH.test(tip.hash) ? tip.hash : '',
      version: safeId(tip.version),
      protocol: safeId(tip.protocol),
      branch: safeId(tip.branch),
    },
    from,
    blocks,
    actions,
    notes: archive.entries
      .flatMap((entry) => [entry.note, ...entry.conflicts])
      .map(({ txid, output, pool, height, time, hash, zatoshi, memo }) => ({
        txid,
        output,
        pool,
        height,
        time,
        hash,
        zatoshi,
        memo,
      })),
  };
}

// A newer tip alone does not invalidate a receipt for an earlier scanned range.
// Re-evaluate when any record in the series changes, even one the reader hasn't opened.
export function sameEvidence(proof: Proof, m: Manifest, current: Archive) {
  const records = proof.archive.entries;
  return (
    m.profile === proof.m.profile &&
    current.complete &&
    !current.faults.length &&
    records.length === current.entries.length &&
    records.every((record, index) => {
      const next = current.entries[index];
      return (
        next &&
        record.note.memo === next.note.memo &&
        record.note.hash === next.note.hash &&
        record.note.height === next.note.height &&
        record.note.time === next.note.time &&
        record.note.txid === next.note.txid &&
        record.note.output === next.note.output &&
        record.duplicates === next.duplicates
      );
    })
  );
}
