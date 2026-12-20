import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { demand } from '../core/format.ts';

export const root = fileURLToPath(new URL('../../', import.meta.url));
export function outside(path: string) {
  const absolute = resolve(path);
  let current = absolute;
  while (!existsSync(current)) current = dirname(current);
  const actual = realpathSync(current);
  const repo = realpathSync(root);
  demand(
    actual !== repo && !actual.startsWith(repo + sep),
    'Choose a private directory outside the checkout.',
  );
  return absolute;
}
export function dataDir(network: 'testnet' | 'fixture') {
  const base = outside(process.env.PV_HOME || join(homedir(), '.prediction-vault'));
  const dir = outside(join(base, network));
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}
export function newFile(path: string, data: string | Buffer) {
  writeFileSync(outside(path), data, { mode: 0o600, flag: 'wx' });
}
