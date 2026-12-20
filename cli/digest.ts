import { createHash } from 'node:crypto';
import { type Header, type Reveal, reveal } from '../src/core/format.ts';

// Intentionally separate encoder and hash backend for CLI/browser interoperability tests.
export async function nodeCommitment(input: Reveal): Promise<Header> {
  const r = reveal(input);
  const { format, network, profile, number, previous, deadline } = r;
  const ordered = [
    'PredictionVault/commit',
    format,
    network,
    profile,
    number,
    previous,
    deadline,
    r.asset,
    r.comparison,
    r.currency,
    r.cents,
    r.comment,
    r.salt,
  ];
  const bytes = `[${ordered.map((x) => JSON.stringify(x)).join(',')}]`;
  return {
    format,
    network,
    profile,
    number,
    previous,
    deadline,
    digest: createHash('sha256').update(bytes, 'utf8').digest('hex'),
  };
}
