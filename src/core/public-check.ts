import type { Note, Tip } from './archive.ts';
import { ALT_SOURCE, FRESH_SECONDS, IS_HASH, SOURCE } from './format.ts';

export type BlockCheck = {
  tip: Tip;
  records: Pick<Note, 'height' | 'hash' | 'txid' | 'time' | 'output'>[];
};
export function matchesPublicRecords(check: BlockCheck, notes: Note[], now: number) {
  const tip = check?.tip;
  return !!(
    tip &&
    tip.network === 'testnet' &&
    [SOURCE, ALT_SOURCE].includes(tip.source) &&
    tip.branch === '42e13092' &&
    Number.isSafeInteger(tip.height) &&
    Number.isSafeInteger(tip.time) &&
    Math.abs(tip.time - now) <= FRESH_SECONDS &&
    IS_HASH.test(tip.hash) &&
    Array.isArray(check.records) &&
    check.records.length === 2 &&
    notes.length === 2 &&
    notes.every((n, i) => {
      const a = check.records[i];
      return (
        !!a &&
        n.height <= tip.height &&
        a.height === n.height &&
        a.hash === n.hash &&
        a.txid === n.txid &&
        a.time === n.time &&
        a.output === n.output
      );
    })
  );
}
