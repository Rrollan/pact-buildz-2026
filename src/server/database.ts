import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Scan } from '../core/archive.ts';
import { demand, type Header, nowSeconds, type Reveal } from '../core/format.ts';
import type { Pending } from '../core/session.ts';
import { outside } from './paths.ts';

export type Stored = Pending & { disclosure: Reveal | null; blockHash: string | null };
type DBRow = Omit<Stored, 'header' | 'disclosure'> & { header: string; disclosure: string | null };

export class Database {
  db: DatabaseSync;
  constructor(dir: string, profile: string) {
    this.db = new DatabaseSync(outside(join(dir, 'vault.sqlite')));
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = FULL;
      PRAGMA busy_timeout = 3000;
      CREATE TABLE IF NOT EXISTS profile (id INTEGER PRIMARY KEY CHECK (id=1), fingerprint TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS records (
        number INTEGER PRIMARY KEY, header TEXT NOT NULL, memo TEXT UNIQUE NOT NULL,
        created INTEGER NOT NULL, phase TEXT NOT NULL, txid TEXT, blockHash TEXT, disclosure TEXT
      ) STRICT;
      CREATE TABLE IF NOT EXISTS cache (id INTEGER PRIMARY KEY CHECK (id=1), snapshot TEXT NOT NULL);
    `);
    this.db.prepare('INSERT OR IGNORE INTO profile VALUES(1,?)').run(profile);
    demand(
      this.db.prepare('SELECT fingerprint FROM profile WHERE id=1').get()?.fingerprint === profile,
      'Storage belongs to another profile.',
    );
  }
  all() {
    return (
      this.db
        .prepare(
          'SELECT header,memo,created,phase,txid,blockHash,disclosure FROM records ORDER BY number',
        )
        .all() as DBRow[]
    ).map(
      (r): Stored => ({
        ...r,
        header: JSON.parse(r.header),
        disclosure: r.disclosure ? JSON.parse(r.disclosure) : null,
      }),
    );
  }
  reserve(h: Header, memo: string, phase: Pending['phase']) {
    // SQLite obtains the unique number before any interaction with the payer.
    return (
      this.db
        .prepare('INSERT OR IGNORE INTO records(number,header,memo,created,phase) VALUES(?,?,?,?,?)')
        .run(Number(h.number), JSON.stringify(h), memo, nowSeconds(), phase).changes === 1
    );
  }
  submitted(memo: string, phase: Pending['phase'], txid?: string) {
    this.db
      .prepare('UPDATE records SET phase=?,txid=COALESCE(?,txid) WHERE memo=? AND blockHash IS NULL')
      .run(phase, txid ?? null, memo);
  }
  mined(memo: string, txid: string, hash: string) {
    this.db
      .prepare("UPDATE records SET blockHash=?,txid=?,phase='broadcast' WHERE memo=?")
      .run(hash, txid, memo);
  }
  disclose(memo: string, r: Reveal) {
    this.db
      .prepare('UPDATE records SET disclosure=? WHERE memo=? AND disclosure IS NULL')
      .run(JSON.stringify(r), memo);
  }
  remember(scan: Scan) {
    this.db.prepare('INSERT OR REPLACE INTO cache VALUES (1,?)').run(JSON.stringify(scan));
  }
  previous(): Scan | null {
    const row = this.db.prepare('SELECT snapshot FROM cache WHERE id=1').get();
    return row ? JSON.parse(String(row.snapshot)) : null;
  }
  close() {
    this.db.close();
  }
}
