// PV1 uses JSON arrays of strings. Object field order in exchange files is irrelevant.
export const GENESIS = '0'.repeat(64);
export const PURPOSE = 'PredictionVault public commitments only';
export const ASSETS = ['BTC', 'ZEC', 'ETH', 'SOL'] as const;
export const AMOUNT = 10_000;
export const TAZ = '0.00010000';
export const FRESH_SECONDS = 900;
export const MARGIN_SECONDS = 90;
export const DUE_WINDOW = 900;
export const MAX_FILE = 16_384;
export const ALT_SOURCE = 'https://testnet.fastz.cash:443';
export const SOURCE = 'https://testnet.zec.rocks:443';
export const IS_HASH = /^[a-f0-9]{64}$/;
export const NET_START = 4_726_000;
export type Network = 'testnet' | 'fixture';
export type Asset = (typeof ASSETS)[number];
export type Manifest = {
  format: 'PV1';
  network: Network;
  purpose: typeof PURPOSE;
  pool: 'ironwood' | 'fixture';
  address: string;
  authorKey: string;
  viewKeyFingerprint: string;
  startHeight: number;
  profile: string;
};
export type Header = Pick<Manifest, 'format' | 'network' | 'profile'> & {
  number: string;
  previous: string;
  deadline: string;
  digest: string;
};
export type Reveal = Omit<Header, 'digest'> & {
  asset: Asset;
  currency: 'USD';
  comparison: 'gte' | 'lt';
  cents: string;
  comment: string;
  salt: string;
};

export function demand(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

export function exact(value: unknown, names: string): asserts value is Record<string, unknown> {
  demand(
    value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      Object.keys(value).sort().join(' ') === names.split(' ').sort().join(' '),
    'Unexpected file format or extra fields.',
  );
}

export function decodeJson(text: string): unknown {
  demand(utf8(text).length <= MAX_FILE, 'File too large. Select a single JSON record.');
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('Invalid JSON. Select a PredictionVault file.');
  }
}
export const nowSeconds = () => Math.floor(Date.now() / 1000);
export function utc(seconds: number) {
  return new Date(seconds * 1000).toISOString().replace('.000Z', 'Z');
}
export function epoch(iso: string) {
  demand(
    typeof iso === 'string' && /^20\d\d-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(iso),
    'Use whole seconds in UTC, ending in Z.',
  );
  const seconds = Date.parse(iso) / 1000;
  demand(Number.isSafeInteger(seconds) && utc(seconds) === iso, 'Choose a real UTC date and time.');
  return seconds;
}
export function parsePrice(input: string) {
  demand(
    /^(0|[1-9]\d{0,11})(\.\d{1,2})?$/.test(input),
    'Enter a positive USD price with at most two decimals.',
  );
  const [whole, fraction = ''] = input.split('.');
  const n = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  demand(n > 0, 'Price must be above zero.');
  return String(n);
}
export function price(cents: string) {
  const n = cents.padStart(3, '0');
  return `${n.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${n.slice(-2)}`;
}
export const utf8 = (s: string) => new TextEncoder().encode(s);
export const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
export function unhex(s: string) {
  demand(/^(?:[0-9a-f]{2})+$/.test(s), 'Invalid hexadecimal field.');
  return Uint8Array.from(s.match(/../g) ?? [], (x) => Number.parseInt(x, 16));
}
export function nonce() {
  return hex(crypto.getRandomValues(new Uint8Array(32)));
}
export async function hash(text: string) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', utf8(text))));
}

export function profileBytes(m: Omit<Manifest, 'profile'>) {
  return JSON.stringify([
    'PredictionVault/profile',
    m.format,
    m.network,
    m.purpose,
    m.pool,
    m.address,
    m.authorKey,
    m.viewKeyFingerprint,
    String(m.startHeight),
  ]);
}
export async function manifest(input: unknown, pin?: string): Promise<Manifest> {
  exact(input, 'format network purpose pool address authorKey viewKeyFingerprint startHeight profile');
  const m = input as Manifest;
  demand(
    Object.entries(m).every(([k, v]) => k === 'startHeight' || typeof v === 'string') &&
      m.format === 'PV1' &&
      m.purpose === PURPOSE &&
      IS_HASH.test(m.authorKey) &&
      IS_HASH.test(m.viewKeyFingerprint) &&
      Number.isSafeInteger(m.startHeight) &&
      m.startHeight > 0,
    'Invalid profile format.',
  );
  demand(
    (m.network === 'testnet' &&
      m.pool === 'ironwood' &&
      /^utest1[a-z0-9]{80,160}$/.test(m.address) &&
      m.startHeight >= NET_START) ||
      (m.network === 'fixture' && m.pool === 'fixture' && m.address === 'fixture'),
    'Unexpected network or receiver.',
  );
  demand(
    m.profile === (await hash(profileBytes(m))),
    'Profile fingerprint mismatch. Check the key and scan start.',
  );
  demand(
    pin === undefined || m.profile === pin,
    'Profile changed. Check the pinned fingerprint and signing key.',
  );
  return m;
}

function base(r: Omit<Header, 'digest'>) {
  demand(
    r.format === 'PV1' && (r.network === 'testnet' || r.network === 'fixture'),
    'Wrong network or format.',
  );
  demand(IS_HASH.test(r.profile) && IS_HASH.test(r.previous), 'Invalid profile or previous digest.');
  demand(/^[1-9]\d{0,8}$/.test(r.number), 'Invalid record number.');
  epoch(r.deadline);
}
export function header(input: unknown): Header {
  exact(input, 'format network profile number previous deadline digest');
  demand(
    Object.values(input).every((v) => typeof v === 'string'),
    'Invalid public fields.',
  );
  const h = input as Header;
  base(h);
  demand(IS_HASH.test(h.digest), 'Invalid commitment.');
  return h;
}
export function reveal(input: unknown): Reveal {
  exact(
    input,
    'format network profile number previous deadline asset currency comparison cents comment salt',
  );
  demand(
    Object.values(input).every((v) => typeof v === 'string'),
    'Use the original file. All values must be strings.',
  );
  const r = input as Reveal;
  base(r);
  demand(ASSETS.includes(r.asset), 'Unknown asset. Use its uppercase symbol.');
  demand(r.currency === 'USD' && ['gte', 'lt'].includes(r.comparison), 'Unknown currency or direction.');
  demand(/^[1-9]\d{0,13}$/.test(r.cents), 'Use positive, whole USD cents.');
  demand(IS_HASH.test(r.salt), 'Invalid recovery salt.');
  demand(
    r.comment === r.comment.normalize('NFC') &&
      [...r.comment].length <= 120 &&
      !/[\p{Cc}\p{Cs}\p{Bidi_Control}]/u.test(r.comment),
    'Use at most 120 characters on one line.',
  );
  return r;
}
export function canonical(r: Reveal) {
  reveal(r);
  return JSON.stringify([
    'PredictionVault/commit',
    r.format,
    r.network,
    r.profile,
    r.number,
    r.previous,
    r.deadline,
    r.asset,
    r.comparison,
    r.currency,
    r.cents,
    r.comment,
    r.salt,
  ]);
}
export async function commitment(r: Reveal): Promise<Header> {
  return {
    format: r.format,
    network: r.network,
    profile: r.profile,
    number: r.number,
    previous: r.previous,
    deadline: r.deadline,
    digest: await hash(canonical(r)),
  };
}
export function fields(h: Header) {
  return [h.format, h.network, h.profile, h.number, h.previous, h.deadline, h.digest];
}
export function signedBytes(h: Header) {
  return utf8(JSON.stringify(['PredictionVault/memo', ...fields(h)]));
}
export function pack(h: Header, signature: string) {
  header(h);
  demand(/^[a-f0-9]{128}$/.test(signature), 'Invalid Ed25519 signature encoding.');
  const memo = JSON.stringify([...fields(h), signature]);
  demand(utf8(memo).length <= 512, 'Memo exceeds 512 bytes.');
  return memo;
}
export async function authenticate(m: Manifest, memo: string): Promise<Header> {
  demand(typeof memo === 'string' && utf8(memo).length <= 512, 'Bad memo length.');
  const input = decodeJson(memo);
  demand(
    Array.isArray(input) && input.length === 8 && input.every((i) => typeof i === 'string'),
    'Not a PV1 memo.',
  );
  const [format, network, profile, number, previous, deadline, digest, signature] = input;
  const h = header({ format, network, profile, number, previous, deadline, digest });
  demand(h.network === m.network && h.profile === m.profile, 'Foreign profile or network.');
  demand(pack(h, signature) === memo, 'Noncanonical memo.');
  const key = await crypto.subtle.importKey('raw', unhex(m.authorKey), 'Ed25519', false, ['verify']);
  demand(
    await crypto.subtle.verify('Ed25519', key, unhex(signature), signedBytes(h)),
    'Invalid author signature.',
  );
  return h;
}
export function same(a: Header, b: Header) {
  return fields(a).every((x, i) => x === fields(b)[i]);
}
export function info(error: unknown) {
  return error instanceof Error ? error.message : 'Unexpected error.';
}
