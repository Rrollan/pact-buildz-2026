import {
  ALT_SOURCE,
  AMOUNT,
  authenticate,
  commitment,
  DUE_WINDOW,
  demand,
  epoch,
  FRESH_SECONDS,
  GENESIS,
  type Header,
  IS_HASH,
  MARGIN_SECONDS,
  type Manifest,
  type Reveal,
  SOURCE,
  same,
} from './format.ts';

export type Tip = {
  network: Manifest['network'];
  source: string;
  time: number;
  height: number;
  hash: string;
  branch: string;
  version: string;
  protocol: string;
};
export type Note = {
  txid: string;
  output: number;
  pool: Manifest['pool'];
  height: number;
  time: number | null;
  hash: string | null;
  zatoshi: number;
  memo: string;
};
export type Scan = {
  receiver: Pick<Manifest, 'address' | 'viewKeyFingerprint'>;
  tip: Tip;
  from: number;
  blocks: number;
  actions: number;
  notes: Note[];
};
export type Mode = 'live' | 'fixture' | 'replay';
export type Entry = {
  header: Header;
  note: Note;
  duplicates: number;
  conflicts: Note[];
  timing: 'early' | 'uncertain' | 'late' | 'unconfirmed';
};
export type Archive = {
  entries: Entry[];
  ignored: number;
  faults: string[];
  complete: boolean;
  mode: Mode;
};

export function beforeDeadline(header: Header, time: number | null): Entry['timing'] {
  if (time === null) return 'unconfirmed';
  const gap = epoch(header.deadline) - time;
  if (gap <= 0) return 'late';
  return header.network === 'testnet' && gap <= MARGIN_SECONDS ? 'uncertain' : 'early';
}

// Only a locally run, successful scanner is passed as live. File imports always
// use replay, even if the JSON describes a contiguous historical scan.
export async function audit(m: Manifest, scan: Scan, mode: Mode, now: number): Promise<Archive> {
  const { tip, receiver, from, blocks, notes } = scan;
  demand(
    !!tip &&
      !!receiver &&
      Array.isArray(notes) &&
      notes.every((n) => n && typeof n === 'object' && typeof n.memo === 'string') &&
      Number.isSafeInteger(from) &&
      from > 0 &&
      Number.isSafeInteger(blocks) &&
      blocks >= 0 &&
      Number.isSafeInteger(scan.actions) &&
      scan.actions >= 0 &&
      Number.isSafeInteger(tip.height) &&
      tip.height >= 0 &&
      Number.isSafeInteger(tip.time) &&
      tip.time > 0 &&
      tip.time <= 0xffffffff &&
      typeof tip.source === 'string' &&
      /^[ -~]{1,128}$/.test(tip.source),
    'Invalid scan metadata.',
  );
  demand(
    m.address === receiver.address && m.viewKeyFingerprint === receiver.viewKeyFingerprint,
    'Wrong incoming key or receiver.',
  );
  demand(
    m.network === tip.network && (m.network === 'fixture') === (mode === 'fixture'),
    'Network mismatch.',
  );
  const complete =
    mode === 'live' &&
    (tip.source === SOURCE || tip.source === ALT_SOURCE) &&
    tip.branch === '42e13092' &&
    from === m.startHeight &&
    blocks === tip.height - from + 1 &&
    blocks > 0 &&
    typeof tip.hash === 'string' &&
    IS_HASH.test(tip.hash) &&
    Math.abs(now - tip.time) <= FRESH_SECONDS;
  const faults: string[] = [];
  if (mode === 'live' && !complete) faults.push('Incomplete scan, stale tip or wrong source.');
  const byNumber = new Map<string, Entry>();
  const minedBlocks = new Map<number, { hash: string; time: number }>();
  const outputs = new Map<string, string>();
  let ignored = 0;
  // Earliest canonical inclusion is decisive, even if a later copy has a better timestamp.
  const ordered = [...notes].sort((a, b) => (a.height || Infinity) - (b.height || Infinity));
  for (const note of ordered) {
    if (note.zatoshi !== AMOUNT || note.pool !== m.pool) {
      ignored++;
      continue;
    }
    let h: Header;
    try {
      h = await authenticate(m, note.memo);
    } catch {
      ignored++;
      continue;
    }
    const mined =
      note.height > 0 &&
      Number.isSafeInteger(note.height) &&
      note.height >= from &&
      note.height <= tip.height &&
      note.time !== null &&
      Number.isSafeInteger(note.time) &&
      note.time > 0 &&
      note.time <= 0xffffffff &&
      typeof note.hash === 'string' &&
      IS_HASH.test(note.hash) &&
      (note.height !== tip.height || (note.hash === tip.hash && note.time === tip.time));
    const pending = note.height === 0 && note.hash === null && note.time === null;
    if (
      (!mined && !pending) ||
      typeof note.txid !== 'string' ||
      !IS_HASH.test(note.txid) ||
      !Number.isSafeInteger(note.output) ||
      note.output < 0
    ) {
      faults.push(`Invalid inclusion data for #${h.number}.`);
      continue;
    }
    if (mined && note.hash && note.time) {
      const block = minedBlocks.get(note.height);
      if (block && (block.hash !== note.hash || block.time !== note.time)) {
        faults.push(`Inconsistent block details at height ${note.height}.`);
      }
      minedBlocks.set(note.height, { hash: note.hash, time: note.time });
    }
    const id = `${note.txid}:${note.output}`;
    const seen = outputs.get(id);
    if (seen !== undefined && seen !== note.memo) faults.push(`Conflicting output for #${h.number}.`);
    outputs.set(id, note.memo);
    const prior = byNumber.get(h.number);
    if (prior) {
      if (same(prior.header, h)) prior.duplicates++;
      else {
        prior.conflicts.push(note);
        faults.push(`Conflicting signed headers at #${h.number}.`);
      }
      continue;
    }
    byNumber.set(h.number, {
      header: h,
      note,
      duplicates: 0,
      conflicts: [],
      timing: beforeDeadline(h, note.time),
    });
  }
  const entries = [...byNumber.values()].sort(
    (a, b) => Number(a.header.number) - Number(b.header.number),
  );
  let previous = GENESIS;
  let expected = 1;
  let height = 0;
  for (const entry of entries) {
    const { header: h, note } = entry;
    if (Number(h.number) !== expected) faults.push(`Gap before #${h.number}. Expected #${expected}.`);
    if (h.previous !== previous) faults.push(`Broken previous commitment at #${h.number}.`);
    if (!note.height) faults.push(`Unconfirmed #${h.number}.`);
    else if (note.height < height) faults.push(`Reversed block order at #${h.number}.`);
    height = note.height;
    expected = Number(h.number) + 1;
    previous = h.digest;
  }
  return { entries, ignored, faults, complete, mode };
}
export function compareLedger(actual: Archive, shown: string[]) {
  const expected = actual.entries.map((e) => e.note.memo);
  const supplied = new Set(shown);
  const missing = actual.entries.filter((e) => !supplied.has(e.note.memo)).map((e) => e.header.number);
  return {
    matches: expected.length === shown.length && expected.every((v, i) => v === shown[i]),
    missing,
  };
}
export function nextRecord(archive: Archive) {
  demand(
    archive.faults.length === 0 && (archive.complete || archive.mode === 'fixture'),
    'A fresh, continuous series is required before sealing.',
  );
  return {
    number: String(archive.entries.length + 1),
    previous: archive.entries.at(-1)?.header.digest ?? GENESIS,
  };
}
export function status(entry: Entry, disclosed: boolean, now: number) {
  if (entry.conflicts.length) return 'Conflict';
  if (!entry.note.height) return 'Pending';
  if (disclosed) return 'Revealed';
  const since = now - epoch(entry.header.deadline);
  return since < 0 ? 'Sealed' : since < DUE_WINDOW ? 'Due' : 'Overdue';
}
export type Verdict = Awaited<ReturnType<typeof verifyRecord>>;
export async function verifyRecord(archive: Archive, r: Reveal, calculate = commitment) {
  const header = await calculate(r);
  const entry = archive.entries.find((e) => e.header.number === r.number);
  const author = !!entry;
  const content = !!entry && same(entry.header, header);
  const onTime = entry?.timing === 'early';
  const series = !!entry && !archive.faults.length;
  const complete = archive.complete;
  const verified = author && content && onTime && complete && series;
  const reason = !entry
    ? 'No authenticated memo for this number.'
    : !content
      ? 'Commitment mismatch. The disclosed fields do not match the signed digest.'
      : !series
        ? archive.faults.join(' ')
        : !onTime
          ? entry.timing === 'uncertain'
            ? 'Too close to the deadline to establish timing.'
            : 'No block before the deadline.'
          : !complete
            ? 'Signed content matches. Chain inclusion and completeness require a live scan.'
            : 'The signed prediction matches the record mined before its deadline.';
  return { entry, header, author, content, onTime, series, complete, verified, reason };
}
