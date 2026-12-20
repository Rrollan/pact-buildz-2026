import { type Archive, audit, type Scan } from '../core/archive.ts';
import {
  authenticate,
  commitment,
  decodeJson,
  demand,
  type Header,
  MAX_FILE,
  type Manifest,
  manifest,
  nowSeconds,
  type Reveal,
  reveal,
  same,
} from '../core/format.ts';
import type { Session, Snapshot } from '../core/session.ts';
import { isExampleError } from './language.ts';

let token = '';
async function request(url: string, body?: unknown) {
  const options: RequestInit =
    body === undefined
      ? {}
      : {
          method: 'POST',
          headers: { 'X-PV-Session': token, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        };
  const response = await fetch(url, {
    ...options,
    cache: 'no-store',
    signal: AbortSignal.timeout(260000),
  }).catch(() => {
    throw new Error(
      'Cannot reach the local vault. Check the service, then refresh the ledger before trying again.',
    );
  });
  // Empty replies and proxy HTML are not diagnostics. JSON parse errors may
  // contain fragments of the response and differ between browser engines.
  const sample = url.startsWith('/examples/');
  const data = await response.json().catch(() => null);
  if (!response.ok || (sample && data?.error !== undefined)) {
    const reason = data?.error;
    if (sample)
      throw new Error(isExampleError(reason) ? reason : 'The example is temporarily unavailable.');
    throw new Error(typeof reason === 'string' && reason.trim() ? reason : 'Vault unavailable.');
  }
  demand(
    data && typeof data === 'object' && !Array.isArray(data),
    sample ? 'Could not read the example data.' : 'Vault unavailable.',
  );
  token = response.headers.get('X-PV-Session') ?? token;
  return data;
}

export async function load(force = false): Promise<Session> {
  const state: Snapshot =
    force && token ? await request('/api/scan', null) : await request('/api/state');
  const m = await manifest(state.manifest);
  const mode = state.mode === 'fixture' ? 'fixture' : 'live';
  const archive: Archive = state.scan
    ? await audit(m, state.scan, mode, nowSeconds())
    : { mode, entries: [], complete: false, ignored: 0, faults: ['No scan available yet.'] };
  if (state.warning) archive.complete = false;
  for (const pending of state.pending) {
    demand(
      same(await authenticate(m, pending.memo), pending.header),
      'Pending record signature mismatch.',
    );
  }
  for (const [number, published] of Object.entries(state.disclosures)) {
    const entry = archive.entries.find((e) => e.header.number === number);
    if (!entry || !same(await commitment(reveal(published)), entry.header)) {
      delete state.disclosures[number];
      archive.faults.push('Published content differs from the signed record.');
    }
  }
  return { ...state, archive };
}
export const sendHeader = (h: Header) => request('/api/seal', h);
export const publish = (r: Reveal) => request('/api/reveal', r);
export async function replay(): Promise<{ profile: Manifest; opening: Reveal; scan: Scan }> {
  const [profile, opening, scan] = await Promise.all(
    ['manifest', 'reveal', 'receipt'].map((name) => request(`/examples/${name}.json`)),
  );
  return { profile: await manifest(profile), opening: reveal(opening), scan };
}
export function download(name: string, data: unknown) {
  const url = URL.createObjectURL(
    new Blob([`${JSON.stringify(data, null, 2)}\n`], { type: 'application/json' }),
  );
  const a = document.createElement('a');
  a.download = name;
  a.href = url;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export async function readFile(file: File): Promise<unknown> {
  demand(file.size <= MAX_FILE, 'File is too large. Select a single record or profile.');
  return decodeJson(await file.text());
}
// A pasted serial can include the numero sign and typographic spacing.
export const recordNumber = (value: string) =>
  /^(?:№[ \u00a0\u202f]*)?0*([1-9]\d{0,8})$/.exec(value.trim())?.[1];
export const serial = (n: string | number) => String(n).padStart(4, '0');
export const short = (x: string, lim = 9) => `${x.slice(0, lim)}…${x.slice(-lim)}`;
export function when(s: string, lang = 'en') {
  const instant = new Date(s);
  const day = new Intl.DateTimeFormat(lang === 'ru' ? 'ru-RU' : 'en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(instant);
  // The PV1 instant is UTC. Use its actual time, including nonzero seconds,
  // with one consistent separator irrespective of the platform's ICU edition.
  return `${day}, ${instant.toISOString().slice(11, instant.getUTCSeconds() ? 19 : 16)} UTC`;
}
export const localTime = (s: string, lang = 'en') =>
  new Intl.DateTimeFormat(lang === 'ru' ? 'ru-RU' : 'en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    ...(s.endsWith(':00Z') ? {} : { second: '2-digit' }),
    timeZoneName: 'short',
  }).format(new Date(s));
export function upcoming(seconds: number) {
  return new Date(Math.ceil((Date.now() + seconds * 1000) / 60000) * 60000).toISOString().slice(0, 16);
}
export async function readSnapshot(file: File): Promise<unknown> {
  demand(file.size <= 8 * 1024 * 1024, 'Select a scan or signed list smaller than 8 MiB.');
  try {
    return JSON.parse(await file.text());
  } catch {
    throw new Error('Invalid JSON. Select a saved scan or a signed list.');
  }
}
export const checkBlocks = (): Promise<import('../core/public-check.ts').BlockCheck> =>
  request('/api/example-blocks', null);
