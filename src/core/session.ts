import type { Archive, Entry, Scan } from './archive.ts';
import { demand, type Header, type Manifest, type Reveal, TAZ, utf8 } from './format.ts';

export type Runtime = 'fixture' | 'live' | 'watch';
export type Payment = 'fixture' | 'zecd' | 'zip321' | 'none';
export type Pending = {
  header: Header;
  created: number;
  phase: 'sending' | 'broadcast' | 'failed' | 'detached' | 'request';
  txid: string | null;
  memo: string;
};
export type Snapshot = {
  mode: Runtime;
  payment: Payment;
  manifest: Manifest;
  scan: Scan | null;
  pending: Pending[];
  disclosures: Record<string, Reveal>;
  warning: string | null;
};
export type Session = Snapshot & { archive: Archive };
export type Row = { entry?: Entry; pending?: Pending; header: Header; reveal?: Reveal };

export function rows(session: Session): Row[] {
  const series = new Map<string, Row>();
  for (const e of session.archive.entries) {
    const h = e.header;
    series.set(h.number, { entry: e, header: h, reveal: session.disclosures[h.number] });
  }
  for (const p of session.pending) {
    const row = series.get(p.header.number);
    if (row) row.pending = p;
    else series.set(p.header.number, { header: p.header, pending: p });
  }
  return Array.from(series.values()).sort((a, b) => Number(a.header.number) - Number(b.header.number));
}

export function zip321(m: Manifest, memo: string) {
  demand(
    m.network === 'testnet' && m.pool === 'ironwood' && /^utest1[a-z0-9]{80,160}$/.test(m.address),
    'Use the dedicated shielded testnet receiver.',
  );
  demand(
    utf8(memo).length <= 512 && memo.startsWith(`["PV1","testnet","${m.profile}",`),
    'Invalid ZIP 321 record.',
  );
  const encoded = btoa(String.fromCharCode(...utf8(memo)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
  return `zcash:${m.address}?amount=${TAZ}&memo=${encoded}`;
}
