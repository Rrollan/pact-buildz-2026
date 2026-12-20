import { existsSync, readFileSync } from 'node:fs';
import { type Archive, audit, nextRecord, type Scan } from '../core/archive.ts';
import {
  AMOUNT,
  commitment,
  decodeJson,
  demand,
  epoch,
  hash,
  header,
  MARGIN_SECONDS,
  type Manifest,
  manifest,
  nowSeconds,
  type Reveal,
  reveal,
  same,
} from '../core/format.ts';
import type { Payment, Pending, Runtime, Snapshot } from '../core/session.ts';
import { Database, type Stored } from './database.ts';
import { author, initialise, profilePath, viewFile } from './identity.ts';
import { outside } from './paths.ts';
import { pay, ready } from './payer.ts';
import { scanner } from './scanner.ts';

export type Reader = (txid?: string) => Promise<Scan>;
export type Settings = {
  dir: string;
  mode: Runtime;
  payment: Payment;
  watchManifest?: string;
  watchKey?: string;
  source?: string;
};

// Practice uses wall time and local signatures. It is never a network attestation.
async function practice(m: Manifest, all: Stored[]): Promise<Scan> {
  const notes = await Promise.all(
    all.map(async (row) => ({
      txid: await hash(`fixture-tx/${row.memo}`),
      output: 0,
      pool: m.pool,
      zatoshi: AMOUNT,
      height: Number(row.header.number),
      hash: await hash(`fixture-block/${row.memo}`),
      time: row.created,
      memo: row.memo,
    })),
  );
  const last = notes.at(-1);
  return {
    receiver: { address: m.address, viewKeyFingerprint: m.viewKeyFingerprint },
    from: 1,
    blocks: notes.length,
    actions: notes.length,
    notes,
    tip: {
      network: 'fixture',
      height: notes.length,
      version: 'local',
      branch: 'fixture',
      protocol: 'fixture',
      source: 'Local practice',
      hash: last?.hash ?? '',
      time: last?.time ?? nowSeconds(),
    },
  };
}

export async function openService(config: Settings) {
  const { mode, payment, dir } = config;
  demand(
    (mode === 'fixture' && payment === 'fixture') ||
      (mode === 'watch' && payment === 'none') ||
      (mode === 'live' && (payment === 'zecd' || payment === 'zip321')),
    'Invalid payment mode.',
  );
  demand(
    !config.source || ['rocks', 'fastz'].includes(config.source),
    'PV_SOURCE must be rocks or fastz.',
  );
  const fixture = mode === 'fixture';
  const watch = mode === 'watch';
  if (watch)
    demand(
      config.watchManifest && config.watchKey,
      'Set PV_MANIFEST and PV_VIEW_KEY_FILE to the two local reader files.',
    );
  if (watch && config.watchKey) outside(config.watchKey);
  const path = watch ? String(config.watchManifest) : profilePath(dir);
  if (fixture && !existsSync(path)) await initialise(dir, 'fixture');
  demand(existsSync(path), 'No profile. Follow testnet setup in docs/LIVE.md.');
  const m = await manifest(decodeJson(readFileSync(path, 'utf8')));
  demand(m.network === (fixture ? 'fixture' : 'testnet'), 'Configuration and manifest networks differ.');
  const db = watch ? null : new Database(dir, m.profile);
  const sign = watch ? null : author(dir, m);
  const read: Reader = fixture
    ? () => practice(m, db?.all() ?? [])
    : (txid) =>
        scanner<Scan>(
          config.source === 'fastz' ? 'scan-alt' : 'scan',
          watch ? String(config.watchKey) : viewFile(dir),
          String(m.startHeight),
          ...(txid ? [txid] : []),
        );
  return makeService(config, m, db, sign, read);
}

export function makeService(
  config: Settings,
  m: Manifest,
  db: Database | null,
  sign: ReturnType<typeof author> | null,
  read: Reader,
) {
  const { dir, mode, payment } = config;
  let active: Promise<{ scan: Scan; archive: Archive }> | undefined;
  let lastRead = 0;
  let cached = db?.previous() ?? null;
  function refresh() {
    if (active) return active;
    active = (async () => {
      const hint = db?.all().find((r) => !r.blockHash && r.txid)?.txid ?? undefined;
      const result = await read(hint);
      const archive = await audit(m, result, mode === 'fixture' ? 'fixture' : 'live', nowSeconds());
      demand(mode === 'fixture' || archive.complete, 'Incomplete testnet scan.');
      // Persist and serve only authenticated headers, never unrelated memos.
      const keep = new Set(
        archive.entries.flatMap((e) => [e.note.memo, ...e.conflicts.map((n) => n.memo)]),
      );
      const scan = { ...result, notes: result.notes.filter((n) => keep.has(n.memo)) };
      if (db && mode === 'live') {
        for (const e of archive.entries) {
          const { note, header: h } = e;
          if (note.height && note.hash) {
            db.reserve(h, note.memo, 'broadcast');
            db.mined(note.memo, note.txid, note.hash);
          }
        }
      }
      if (mode === 'live') db?.remember(scan);
      cached = scan;
      lastRead = nowSeconds();
      return { scan, archive };
    })().finally(() => {
      active = undefined;
    });
    return active;
  }
  async function snapshot(force = false): Promise<Snapshot> {
    let warning: string | null = null;
    if (force || !cached || mode === 'fixture' || nowSeconds() - lastRead > 8) {
      try {
        await refresh();
      } catch {
        warning =
          'Unable to confirm a fresh scan. Cached records may be out of date. Check your connection and the viewing file.';
      }
    }
    const scan = cached;
    const pending: Pending[] = [];
    const disclosures: Record<string, Reveal> = {};
    for (const row of db?.all() ?? []) {
      const found = scan?.notes.find((n) => n.memo === row.memo && n.height > 0);
      if (!found) {
        const { header: h, created, txid, memo } = row;
        pending.push({ header: h, created, memo, txid, phase: row.blockHash ? 'detached' : row.phase });
      }
      if (row.disclosure && found) disclosures[row.header.number] = row.disclosure;
    }
    return { mode, payment, manifest: m, scan, pending, disclosures, warning };
  }
  async function seal(input: unknown) {
    demand(db && sign && mode !== 'watch', 'Read-only profile.');
    const h = header(input);
    demand(h.network === m.network && h.profile === m.profile, 'Wrong network or profile.');
    const existing = db.all().find((r) => r.header.number === h.number);
    if (existing) {
      demand(same(existing.header, h), 'Number already reserved. Refresh the ledger.');
      return;
    }
    const { archive, scan } = await refresh();
    const next = nextRecord(archive);
    demand(
      next.number === h.number && next.previous === h.previous,
      'Ledger changed. Prepare a fresh recovery file.',
    );
    demand(
      db.all().every((r) => archive.entries.some((e) => e.note.memo === r.memo && e.note.height)),
      'An earlier submission needs attention. Check your ledger.',
    );
    if (payment === 'zecd') await ready(dir, scan.tip.height);
    demand(
      epoch(h.deadline) >
        Math.max(nowSeconds(), mode === 'live' ? scan.tip.time : 0) +
          (mode === 'live' ? MARGIN_SECONDS : 0),
      'Choose a later observation time. Live transfers need time to confirm.',
    );
    const memo = sign(h);
    const phase = payment === 'zip321' ? 'request' : payment === 'fixture' ? 'broadcast' : 'sending';
    demand(db.reserve(h, memo, phase), 'Number already reserved. Check your ledger.');
    lastRead = 0;
    if (payment === 'zecd') {
      try {
        const txid = await pay(dir, m, memo, scan.tip.height);
        db.submitted(memo, 'broadcast', txid);
      } catch {
        // Never resubmit after a lost RPC response. A later scan reconciles this row.
        db.submitted(memo, 'failed');
        throw new Error('Transfer state unknown. Check the ledger and payer. Do not pay again.');
      } finally {
        lastRead = 0;
      }
    }
  }
  async function publish(input: unknown) {
    demand(db && mode !== 'watch', 'Read-only profile.');
    const r = reveal(input);
    demand(r.network === m.network && r.profile === m.profile, 'Wrong profile.');
    demand(epoch(r.deadline) <= nowSeconds(), 'The observation time has not arrived.');
    const { archive } = await refresh();
    const e = archive.entries.find((e) => e.header.number === r.number);
    demand(
      e?.note.height && !e.conflicts.length && same(e.header, await commitment(r)),
      'Recovery does not match one confirmed record.',
    );
    demand(epoch(e.header.deadline) <= nowSeconds(), 'Publication is locked.');
    db.disclose(e.note.memo, r);
  }
  return { snapshot, seal, publish, close: () => db?.close() };
}

export type Service = ReturnType<typeof makeService>;
