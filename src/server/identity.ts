import { createPrivateKey, createPublicKey, generateKeyPairSync, sign } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  demand,
  type Header,
  hash,
  type Manifest,
  manifest,
  type Network,
  nonce,
  PURPOSE,
  pack,
  profileBytes,
  SOURCE,
  signedBytes,
} from '../core/format.ts';
import { newFile } from './paths.ts';
import { scanner } from './scanner.ts';

export type Receiver = Pick<Manifest, 'address' | 'viewKeyFingerprint'>;
export const profilePath = (dir: string) => join(dir, 'manifest.json');
export const viewFile = (dir: string) => join(dir, 'receiver.uivk');
const privatePath = (dir: string) => join(dir, 'author.key');

export async function initialise(dir: string, network: Network) {
  demand(
    ![profilePath(dir), privatePath(dir), viewFile(dir)].some(existsSync),
    'Profile or key already exists. Refusing to overwrite.',
  );
  let receiver: Receiver = { address: 'fixture', viewKeyFingerprint: nonce() };
  let startHeight = 1;
  if (network === 'testnet') {
    const tip = await scanner<{ network: string; height: number; source: string }>('tip');
    demand(tip.network === 'testnet' && tip.source === SOURCE, 'Unexpected network.');
    startHeight = tip.height;
    receiver = await scanner<Receiver>('create', viewFile(dir));
  }
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const authorKey = publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('hex');
  const pub: Omit<Manifest, 'profile'> = {
    format: 'PV1',
    network,
    purpose: PURPOSE,
    pool: network === 'testnet' ? 'ironwood' : 'fixture',
    address: receiver.address,
    authorKey,
    viewKeyFingerprint: receiver.viewKeyFingerprint,
    startHeight,
  };
  const m = await manifest({ ...pub, profile: await hash(profileBytes(pub)) });
  newFile(privatePath(dir), privateKey.export({ type: 'pkcs8', format: 'pem' }));
  newFile(profilePath(dir), `${JSON.stringify(m, null, 2)}\n`);
  return m;
}
export function author(dir: string, m: Manifest) {
  const key = createPrivateKey(readFileSync(privatePath(dir)));
  demand(
    createPublicKey(key).export({ type: 'spki', format: 'der' }).subarray(-32).toString('hex') ===
      m.authorKey,
    'Signing key changed.',
  );
  return (h: Header) => {
    demand(h.network === m.network && h.profile === m.profile, 'Cannot sign for another profile.');
    return pack(h, sign(null, signedBytes(h), key).toString('hex'));
  };
}
