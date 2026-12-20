'use strict';

// This module runs in the Electron main process and the local review CLI.
// No wallet object, arbitrary URL, sign IPC, transaction, or spend capability.
const { createHash, createPublicKey, verify } = require('node:crypto');
const ENDPOINT = 'https://light.zcash.me/zns-testnet';
// SHA-256 of UTF-8 ZNS_NETWORKS.testnet.viewingKey, zcashname-sdk 0.19.0.
const REGISTRY = '79323669051f8b56a8ad4825d91b4aa55fc7a362ee089d3db74361a069094136';
const DOMAIN = 'PredictionVault/author-recipient';
const PREFIX = 'pv-zns:1:';
const AGE_MS = 60_000;
const HASH = /^[0-9a-f]{64}$/;
const digest = (value) => createHash('sha256').update(value).digest('hex');
const validHeight = (h) => Number.isSafeInteger(h) && h > 0 && h <= 0xffffffff;
const isTestUA = (s) =>
  typeof s === 'string' && /^utest1[023456789acdefghjklmnpqrstuvwxyz]{80,500}$/.test(s);

class Problem extends Error {}
function check(condition, code) {
  if (!condition) throw new Problem(code);
}
function fields(value, keys, code) {
  check(
    value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      Object.keys(value).sort().join(' ') === keys.split(' ').sort().join(' '),
    code,
  );
}
function normalize(input) {
  check(typeof input === 'string' && /^[A-Za-z0-9]{1,62}(?:\.(?:zec|zcash))?$/i.test(input), 'name');
  return `${input.toLowerCase().split('.')[0]}.zcash`;
}
function encode(binding) {
  return Buffer.from(
    JSON.stringify([
      binding.domain,
      binding.version,
      binding.network,
      binding.profile,
      binding.authorKey,
      binding.name,
      binding.address,
      binding.issuedAt,
      binding.purpose,
    ]),
    'utf8',
  );
}

function validateProfile(m, pin) {
  check(typeof pin === 'string' && HASH.test(pin), 'pin');
  fields(
    m,
    'format network purpose pool address authorKey viewKeyFingerprint startHeight profile',
    'profile',
  );
  check(m.network === 'testnet' && m.pool === 'ironwood' && isTestUA(m.address), 'network');
  check(
    m.format === 'PV1' &&
      m.purpose === 'PredictionVault public commitments only' &&
      typeof m.authorKey === 'string' &&
      HASH.test(m.authorKey) &&
      typeof m.viewKeyFingerprint === 'string' &&
      HASH.test(m.viewKeyFingerprint) &&
      validHeight(m.startHeight) &&
      m.startHeight >= 4726000,
    'profile',
  );
  const bytes = JSON.stringify([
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
  check(m.profile === pin && digest(bytes) === pin, 'pin');
}

// Accept only an entire export, or one canonical, non-navigable data link.
// Re-encoding rejects duplicate keys, ambiguous escaping and query overrides.
function unpack(text) {
  check(typeof text === 'string' && text.length <= 16384, 'format');
  const value = text.trim();
  const link = value.startsWith(PREFIX);
  const raw = link ? Buffer.from(value.slice(PREFIX.length), 'base64url').toString('utf8') : value;
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Problem('format');
  }
  const compact = JSON.stringify(data);
  if (link) check(PREFIX + Buffer.from(compact).toString('base64url') === value, 'format');
  else check(value === compact || value === JSON.stringify(data, null, 2), 'format');
  check(data?.binding, 'missing');
  fields(data, 'manifest binding signature', 'format');
  return data;
}

function inspect(text, pin, now = Date.now()) {
  const { manifest: m, binding: b, signature } = unpack(text);
  validateProfile(m, pin);
  fields(b, 'domain version network profile authorKey name address issuedAt purpose', 'binding');
  check(b.domain === DOMAIN && b.version === 1 && ['demo', 'support'].includes(b.purpose), 'binding');
  check(b.network === 'testnet' && isTestUA(b.address), 'network');
  check(b.profile === pin && b.authorKey === m.authorKey, 'profile');
  check(normalize(b.name) === b.name, 'name');
  check(Number.isSafeInteger(b.issuedAt) && b.issuedAt >= 1 && b.issuedAt * 1000 <= now, 'time');
  check(typeof signature === 'string' && /^[0-9a-f]{128}$/.test(signature), 'signature');
  const key = createPublicKey({
    format: 'der',
    type: 'spki',
    key: Buffer.from(`302a300506032b6570032100${m.authorKey}`, 'hex'),
  });
  check(verify(null, encode(b), key, Buffer.from(signature, 'hex')), 'signature');
  return b;
}

async function rpc(method, params, transport, signal) {
  signal.throwIfAborted();
  const response = await transport(ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    credentials: 'omit',
    redirect: 'error',
    cache: 'no-store',
    signal,
  });
  check(response.ok && response.body && Number(response.headers.get('age') || 0) === 0, 'offline');
  let size = 0;
  const chunks = [];
  for await (const chunk of response.body) {
    size += chunk.length;
    check(size <= 768 * 1024, 'unavailable');
    chunks.push(chunk);
  }
  const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  check(data.jsonrpc === '2.0' && data.id === 1 && !data.error && data.result, 'unavailable');
  return data.result;
}

async function status(transport, signal) {
  const result = await rpc('status', {}, transport, signal);
  check(typeof result.viewing_key === 'string' && digest(result.viewing_key) === REGISTRY, 'registry');
  check(result.synced === true && validHeight(result.synced_height), 'stale');
  return result.synced_height;
}

// A bounded, on-demand implementation of the SDK's private lookup.
// All names are downloaded regardless of a match. No persistent refresh timer.
async function resolve(name, transport = fetch, clock = Date.now, cancellation) {
  const canonical = normalize(name);
  const timeout = AbortSignal.timeout(15_000);
  const signal = cancellation ? AbortSignal.any([timeout, cancellation]) : timeout;
  const start = clock();
  const tip = await status(transport, signal);
  const all = [];
  let total;
  do {
    const page = await rpc('list_names', { limit: 250, offset: all.length }, transport, signal);
    check(
      Number.isSafeInteger(page.total) &&
        page.total >= 0 &&
        page.total <= 2000 &&
        page.offset === all.length &&
        Array.isArray(page.items) &&
        page.items.length <= 250 &&
        (total === undefined || page.total === total),
      'unavailable',
    );
    total = page.total;
    check(page.items.length || !total, 'unavailable');
    all.push(...page.items);
  } while (all.length < total);
  check(
    all.length === total &&
      all.every((r) => typeof r?.name === 'string' && /^[a-z0-9]{1,62}$/.test(r.name)) &&
      new Set(all.map((r) => r.name)).size === total,
    'unavailable',
  );
  const end = await status(transport, signal);
  const checkedAt = clock();
  check(end === tip && checkedAt >= start && checkedAt - start <= 15_000, 'stale');
  const r = all.find((row) => row.name === canonical.split('.')[0]);
  check(r, 'not-found');
  check(isTestUA(r.address), 'network');
  check(
    validHeight(r.height) &&
      r.height <= tip &&
      typeof r.txid === 'string' &&
      HASH.test(r.txid) &&
      ['claim', 'update', 'sale', 'list', 'auction', 'delist'].includes(r.last_action),
    'unavailable',
  );
  check(
    r.expires_at === 'none' ||
      (typeof r.expires_at === 'string' &&
        /^[1-9]\d{0,11}$/.test(r.expires_at) &&
        Number(r.expires_at) * 1000 > checkedAt),
    'expired',
  );
  return {
    address: r.address,
    name: canonical,
    tip,
    height: r.height,
    confirmations: tip - r.height + 1,
    action: r.last_action,
    txid: r.txid,
    expires: r.expires_at,
    checkedAt,
  };
}

function usable(parsed) {
  return (
    parsed?.status === 'success' &&
    parsed.chain_name === 'test' &&
    parsed.address_kind === 'unified' &&
    parsed.can_receive_memo === true &&
    parsed.expiry_time === null &&
    parsed.expiry_height === null
  );
}

// A separate instance per wallet window. The second request consumes the first
// decision even if the network is down. No reusable approval token is exported.
function createReview({ parse, transport = fetch, clock = Date.now }) {
  let previous;
  let generation = 0;
  let pending;
  return async function review(input) {
    const id = ++generation;
    pending?.abort();
    pending = undefined;
    const prior = previous;
    previous = undefined;
    try {
      fields(input, 'action text pin chain consent', 'format');
      const { action, text, pin, chain, consent } = input;
      check(chain === 'test', 'network');
      if (action === 'cancel') {
        check(text === '' && pin === '' && consent === false, 'format');
        return { ok: false, reason: 'cancelled' };
      }
      check(['inspect', 'lookup', 'repeat'].includes(action), 'format');
      const binding = inspect(text, pin, clock());
      check(usable(await parse(binding.address)), 'address');
      check(id === generation, 'changed');
      if (action === 'inspect') return { ok: true, binding };
      check(consent === true, 'consent');
      const fingerprint = digest(text);
      if (action === 'repeat') {
        check(
          prior &&
            prior.fingerprint === fingerprint &&
            clock() >= prior.current.checkedAt &&
            clock() - prior.current.checkedAt < AGE_MS,
          'stale',
        );
      }
      pending = new AbortController();
      const current = await resolve(binding.name, transport, clock, pending.signal);
      check(id === generation && usable(await parse(current.address)), 'address');
      check(id === generation, 'changed');
      if (
        action === 'repeat' &&
        (clock() - prior.current.checkedAt >= AGE_MS ||
          clock() < prior.current.checkedAt ||
          current.tip < prior.current.tip)
      )
        throw new Problem('stale');
      if (
        current.address !== binding.address ||
        current.name !== binding.name ||
        (action === 'repeat' &&
          (prior.current.txid !== current.txid || prior.current.height !== current.height))
      ) {
        return { ok: false, reason: 'changed', binding, current };
      }
      if (action === 'lookup') previous = { fingerprint, current };
      return { ok: true, binding, current, repeated: action === 'repeat' };
    } catch (e) {
      if (id !== generation) return { ok: false, reason: 'cancelled' };
      return { ok: false, reason: e instanceof Problem ? e.message : 'offline' };
    } finally {
      if (id === generation) pending = undefined;
    }
  };
}

module.exports = {
  createReview,
  inspect,
  normalize,
  validateProfile,
  encode,
  resolve,
  ENDPOINT,
  DOMAIN,
  REGISTRY,
  PREFIX,
  AGE_MS,
};
