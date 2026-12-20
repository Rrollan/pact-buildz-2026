import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { authenticate, demand, IS_HASH, type Manifest, TAZ } from '../core/format.ts';
import { outside } from './paths.ts';

type Chain = {
  chain: string;
  consensus: { chaintip: string; nextblock: string };
  blocks: number;
  headers: number;
  initialblockdownload: boolean;
};

// Never accept a method, amount, destination or host from an HTTP request.
async function rpc<T>(
  dir: string,
  method: 'getblockchaininfo' | 'getwalletinfo' | 'sendtoaddress',
  params: unknown[] = [],
): Promise<T> {
  const cookie = readFileSync(outside(join(dir, '..', 'payer', '.cookie')), 'utf8').trim();
  demand(cookie.startsWith('__cookie__:'), 'Use the dedicated testnet payer with cookie auth.');
  const response = await fetch('http://127.0.0.1:19312/', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(method === 'sendtoaddress' ? 120_000 : 10_000),
    headers: {
      'content-type': 'application/json',
      authorization: `Basic ${Buffer.from(cookie).toString('base64')}`,
    },
    body: JSON.stringify({ jsonrpc: '1.0', id: 1, method, params }),
  });
  const data = (await response.json()) as { id: number; error?: { code: number }; result: T };
  demand(
    response.ok && data.id === 1 && !data.error,
    `Testnet wallet RPC declined the request (${String(data.error?.code ?? response.status)}).`,
  );
  return data.result;
}

export function checkChain(chain: Chain, height: number) {
  demand(
    chain.chain === 'test' &&
      chain.consensus.chaintip === '42e13092' &&
      chain.consensus.nextblock === '42e13092',
    'Unknown network or upgrade. Payment disabled.',
  );
  demand(
    chain.initialblockdownload === false &&
      Number.isSafeInteger(height) &&
      Number.isSafeInteger(chain.blocks) &&
      Number.isSafeInteger(chain.headers) &&
      Math.abs(chain.blocks - height) <= 3 &&
      Math.abs(chain.headers - chain.blocks) <= 3,
    'Testnet payer is catching up. Wait for it to sync.',
  );
}
export async function ready(dir: string, height: number) {
  checkChain(await rpc<Chain>(dir, 'getblockchaininfo'), height);
  const wallet = await rpc<{ walletname: string; private_keys_enabled: boolean; balance: number }>(
    dir,
    'getwalletinfo',
  );
  demand(
    wallet.walletname === 'default' && wallet.private_keys_enabled && wallet.balance > 0,
    'Fund the dedicated testnet payer and wait for confirmations.',
  );
}
export async function pay(dir: string, m: Manifest, memo: string, height: number) {
  demand(
    m.network === 'testnet' && m.pool === 'ironwood' && m.address.startsWith('utest1'),
    'Dedicated testnet receiver required.',
  );
  await authenticate(m, memo);
  await ready(dir, height);
  const txid = await rpc<string>(dir, 'sendtoaddress', [
    m.address,
    TAZ,
    '',
    '',
    false,
    false,
    null,
    '',
    false,
    null,
    false,
    Buffer.from(memo, 'utf8').toString('hex'),
  ]);
  demand(
    typeof txid === 'string' && IS_HASH.test(txid),
    'No broadcast receipt. Check the wallet before doing anything else.',
  );
  return txid;
}
