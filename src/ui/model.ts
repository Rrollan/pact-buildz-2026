import type { Reveal } from '../core/format.ts';
import type { Session } from '../core/session.ts';

export type Page = 'read' | 'seal' | 'ledger' | 'verify' | 'guide';
// Only the public lesson can be addressed by its edits. File imports, recovery
// material and inspection results are intentionally never written to history.
export type Lesson = {
  sheet: 'example' | 'receipt';
  // A manual check starts afresh. A file route remembers no imported data or result.
  list: 'ready' | 'gap' | 'full' | 'files';
  cent: boolean;
};
export type Destination = { page: Page; record?: string; opening?: Reveal; lesson?: Lesson };
export type Screen = {
  session: Session;
  now: number;
  go: (to: Destination, inPlace?: boolean) => void;
  destination: Destination;
  refresh: (force?: boolean) => Promise<Session>;
  offline: boolean;
  remember?: (opening: Reveal, inclusion: string) => void;
  forget?: () => void;
};

export function example(): Lesson {
  return { sheet: 'example', list: 'gap', cent: false };
}
export function routeFor({ page, lesson }: Destination) {
  if (!lesson || (page !== 'read' && page !== 'guide')) return `#${page}`;
  return `#${page === 'guide' ? 'guide/' : ''}${lesson.sheet}${lesson.list === 'ready' ? '' : `/${lesson.list}`}${lesson.cent ? '/cent' : ''}`;
}
export function fromHash(hash: string): Destination {
  const route = hash.slice(1);
  const match = /^(guide\/)?(example|receipt)(?:\/(gap|full|files))?(\/cent)?$/.exec(route);
  if (match) {
    const sheet = match[2] === 'receipt' ? 'receipt' : 'example';
    return {
      page: match[1] ? 'guide' : 'read',
      lesson: {
        sheet,
        list:
          match[3] === 'full'
            ? 'full'
            : match[3] === 'files' && sheet === 'receipt'
              ? 'files'
              : match[3] || sheet === 'example' || match[4]
                ? 'gap'
                : 'ready',
        cent: !!match[4],
      },
    };
  }
  return {
    page:
      route === 'seal' || route === 'ledger' || route === 'verify' || route === 'guide' ? route : 'read',
  };
}
