// Standalone local utility. It is deliberately not an HTTP signing service.
import { createPrivateKey, sign } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { decodeJson, manifest, nowSeconds } from '../src/core/format.ts';
import { newFile, outside } from '../src/server/paths.ts';
import api from './overlay/public/pvReview.cjs';

function read(path) {
  const stat = statSync(path);
  if (!stat.isFile() || stat.size > 16384) throw Error();
  return readFileSync(path, 'utf8');
}
async function main() {
  const {
    values: v,
    positionals: [action],
  } = parseArgs({
    allowPositionals: true,
    options: {
      pin: { type: 'string' },
      name: { type: 'string' },
      address: { type: 'string' },
      zingo: { type: 'string' },
      file: { type: 'string' },
      output: { type: 'string' },
      demo: { type: 'boolean' },
      lookup: { type: 'boolean' },
    },
  });
  if (!v.pin) throw Error();
  if (action === 'inspect') {
    const b = api.inspect(read(v.file), v.pin);
    console.log('Valid profile statement ·', b.purpose, '· testnet ·', b.name);
    console.log('Ownership unproved. No network request.');
    return;
  }
  if (!v.zingo || !v.lookup) throw Error();
  const native = createRequire(import.meta.url)(join(resolve(v.zingo), 'src', 'native.node'));
  const parse = async (s) => JSON.parse(await native.parse_address(s));
  const review = api.createReview({ parse });
  if (action === 'issue') {
    const dir = outside(join(process.env.PV_HOME, 'testnet'));
    const m = await manifest(decodeJson(read(outside(join(dir, 'manifest.json')))), v.pin);
    api.validateProfile(m, v.pin);
    const name = api.normalize(v.name);
    const current = await api.resolve(name);
    // A demonstration can acknowledge a real public directory entry, never claim
    // its ownership. For a normal declaration require an independent expected UA.
    if (!v.demo && current.address !== v.address) throw Error();
    const binding = {
      domain: api.DOMAIN,
      version: 1,
      network: 'testnet',
      profile: m.profile,
      authorKey: m.authorKey,
      name,
      address: current.address,
      issuedAt: nowSeconds(),
      purpose: v.demo ? 'demo' : 'support',
    };
    const keyPath = outside(join(dir, 'author.key'));
    if ((statSync(keyPath).mode & 0o077) !== 0) throw Error();
    const signature = sign(null, api.encode(binding), createPrivateKey(read(keyPath))).toString('hex');
    const text = `${JSON.stringify({ manifest: m, binding, signature }, null, 2)}\n`;
    const checked = await review({ action: 'inspect', chain: 'test', text, pin: v.pin, consent: false });
    if (!checked.ok) throw Error();
    newFile(v.output, text);
    console.log('Saved signed testnet statement ·', binding.name, '·', binding.purpose);
    return;
  }
  if (action !== 'review') throw Error();
  const text = read(v.file);
  for (const step of ['lookup', 'repeat']) {
    const result = await review({ action: step, chain: 'test', text, pin: v.pin, consent: true });
    if (!result.ok) {
      console.error('Review blocked ·', result.reason);
      process.exitCode = 1;
      return;
    }
    console.log(
      step,
      '· testnet ·',
      result.current.name,
      '· address matches · height',
      result.current.tip,
      '· source confirmations',
      result.current.confirmations,
    );
  }
  console.log('Review only. No proof of ownership, no payment or market verdict.');
}
main().catch(() => {
  console.error(
    'No statement issued or accepted. Check the independent pin, input, testnet availability and local build. See docs/ZINGO.md.',
  );
  process.exitCode = 2;
});
