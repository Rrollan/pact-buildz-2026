// Run only against a new, clean, detached checkout of the pinned dependency.
import { execFileSync } from 'node:child_process';
import { constants, copyFileSync, existsSync, readdirSync, realpathSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const source = dirname(fileURLToPath(import.meta.url));
const base = 'c784cc43b8802e73ebe2c9649fcc1a2a379fc0f6';
const patch = join(source, 'zingo-pc.patch');
const overlay = join(source, 'overlay');

function apply() {
  const target = realpathSync(resolve(process.argv[2]));
  const git = (...args) =>
    execFileSync('git', args, {
      cwd: target,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  if (
    !relative(dirname(source), target).startsWith(`..${sep}`) ||
    realpathSync(git('rev-parse', '--show-toplevel')) !== target ||
    git('rev-parse', 'HEAD') !== base ||
    git('status', '--porcelain') !== ''
  )
    throw Error();
  git('apply', '--check', patch);
  const files = readdirSync(overlay, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
  const targets = files.map((path) => join(target, relative(overlay, path)));
  if (
    !files.length ||
    targets.some((path) => existsSync(path) || realpathSync(dirname(path)) !== dirname(path))
  )
    throw Error();
  git('apply', patch);
  for (const [i, path] of files.entries()) copyFileSync(path, targets[i], constants.COPYFILE_EXCL);
  console.log(`Zingo PC ${base} · applied locally. No fork, wallet or transaction created.`);
}
try {
  apply();
} catch {
  console.error(
    'Use a clean, separate, pinned Zingo PC checkout. Refusing to replace any existing work.',
  );
  process.exitCode = 1;
}
