import { readFileSync } from 'node:fs';
import { demand, info, manifest } from '../src/core/format.ts';
import { initialise, profilePath, type Receiver, viewFile } from '../src/server/identity.ts';
import { dataDir, newFile } from '../src/server/paths.ts';
import { scanner } from '../src/server/scanner.ts';

try {
  process.umask(0o077);
  const dir = dataDir('testnet');
  const [action, dest, agree, ...other] = process.argv.slice(2);
  if (action === 'init' && !dest) {
    const m = await initialise(dir, 'testnet');
    console.log(
      'Created one testnet inbox. Spending authority discarded. Pin this public profile before sending any records.',
    );
    console.log(
      'Manifest',
      profilePath(dir),
      '\nFingerprint',
      m.profile,
      '\nStart height',
      m.startHeight,
    );
  } else if (action === 'export-view' && dest && agree === '--share-all-incoming' && !other.length) {
    const m = await manifest(JSON.parse(readFileSync(profilePath(dir), 'utf8')));
    const check = await scanner<Receiver>('identity', viewFile(dir));
    demand(
      m.network === 'testnet' &&
        check.address === m.address &&
        check.viewKeyFingerprint === m.viewKeyFingerprint,
      'Dedicated testnet key does not match manifest.',
    );
    newFile(dest, readFileSync(viewFile(dir)));
    console.log(
      'Exported the dedicated incoming key. Anyone with this file can read all incoming amounts and memos for this account. Share separately.',
    );
  } else {
    throw new Error(
      'Usage: npm run profile -- init | export-view OUTSIDE_PATH --share-all-incoming\nExport allows reading all incoming payments and memos for this dedicated account, forever.',
    );
  }
} catch (e) {
  console.error(info(e));
  process.exitCode = 1;
}
