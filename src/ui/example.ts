import expected from '../../examples/manifest.json';
import { audit, compareLedger } from '../core/archive.ts';
import { demand, nowSeconds } from '../core/format.ts';
import { replay } from './client.ts';
import { flipCent, inspect, type Proof } from './receipt.ts';

// Isolated teaching material. Never select a lesson by matching an imported
// author's name or fingerprint. Someone else's files are always checked as-is.
export async function readExample(cent: boolean) {
  const { profile, opening, scan } = await replay();
  demand(
    profile.profile === expected.profile,
    'Profile changed. Check the pinned fingerprint and signing key.',
  );
  const archive = await audit(profile, scan, 'replay', nowSeconds());
  demand(
    archive.entries.length === 2 &&
      !archive.faults.length &&
      opening.number === '1' &&
      archive.entries.every(
        (entry) => entry.note.height && !entry.conflicts.length && entry.timing === 'early',
      ),
    'Example history unavailable. Check the two signed records.',
  );
  const original = await inspect({ m: profile, archive, scan }, opening);
  demand(
    original.originalMatches,
    'Commitment mismatch. The disclosed fields do not match the signed digest.',
  );
  return cent ? flipCent(original) : original;
}

export function compareExample({ archive }: Proof, full: boolean) {
  const [first, last] = archive.entries;
  const copy = full ? [first.note.memo, last.note.memo] : [first.note.memo];
  return { first: first.header, last: last.header, result: compareLedger(archive, copy) };
}
