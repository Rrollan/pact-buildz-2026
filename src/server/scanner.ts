import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { root } from './paths.ts';

const run = promisify(execFile);

export async function scanner<T>(...args: string[]): Promise<T> {
  const binary = join(
    root,
    'scanner',
    'target',
    'release',
    process.platform === 'win32' ? 'pv-scan.exe' : 'pv-scan',
  );
  try {
    const { stdout } = await run(binary, args, { maxBuffer: 8 * 1024 * 1024, timeout: 245_000 });
    return JSON.parse(stdout);
  } catch (err) {
    const e = err as NodeJS.ErrnoException & { stderr?: string };
    if (e.code === 'ENOENT') throw new Error('Build the reader with npm run scanner first.');
    const reason = e.stderr?.split('\n')[0]?.replace(/^Error: /, '');
    throw new Error(
      'Zcash scan failed. ' +
        (reason?.match(/^[a-zA-Z0-9 .,:-]{1,128}$/)
          ? reason
          : 'Check the network and dedicated testnet viewing file.'),
    );
  }
}
