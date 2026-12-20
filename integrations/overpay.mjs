import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Optional owner check. No order client, checkout, wallet, model or user-supplied URL.
const account = 'https://overpay.com/api/v1/account';

export async function checkOverpay({ provider, token }, transport = fetch) {
  if (provider !== 'overpay.com') return 'disabled';
  // Reject credentials from other providers and malformed secrets before any network call.
  // The Marketplace OpenAPI bearerAuth scheme specifies 64 hexadecimal characters.
  if (typeof token !== 'string' || !/^[0-9a-f]{64}$/i.test(token)) return 'not-configured';
  try {
    const res = await transport(account, {
      method: 'GET',
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
    });
    // The body contains account details. Do not collect them, even for diagnostics.
    await res.body?.cancel();
    if (res.status === 401 || res.status === 403) return 'unauthorized';
    if (res.status !== 200 || !/^application\/json(?:;|$)/i.test(res.headers.get('content-type') ?? ''))
      return 'unavailable';
    return 'authenticated';
  } catch {
    // A transport exception may include header values.
    return 'unavailable';
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const result = await checkOverpay({
    provider: process.env.OVERPAY_PROVIDER,
    token: process.env.OVERPAY_API_KEY,
  });
  console.log(`Overpay account check · ${result} · orders disabled`);
  if (!['disabled', 'authenticated'].includes(result)) process.exitCode = 2;
}
