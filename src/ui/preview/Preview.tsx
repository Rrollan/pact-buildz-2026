import { useLayoutEffect, useRef, useState } from 'react';
import type { Reveal } from '../../core/format.ts';
import { useText } from '../language.ts';
import { Paper } from '../Paper.tsx';
import { Dates, Prediction } from '../pieces.tsx';
import { mount, type View } from './buttons.ts';

export function Preview({
  opening,
  practice,
  working,
}: {
  opening: Reveal;
  practice: boolean;
  working: boolean;
}) {
  const { t } = useText();
  const root = useRef<HTMLDivElement>(null);
  const [view, select] = useState<View>('private');
  const author = view === 'private';
  useLayoutEffect(() => {
    if (!root.current) return;
    const controller = mount(root.current, select);
    return () => controller.destroy();
  }, []);
  return (
    <aside className="private-preview">
      <div ref={root} className="pb pb-f pb-publicprivate vp" data-value="private">
        <div className="vp-seg" role="radiogroup" aria-label={t('Preview as', 'Посмотреть как')}>
          <i />
          {/* biome-ignore lint/a11y/useSemanticElements: SL UI radio controller handles roving focus and arrow keys on these buttons. */}
          <button
            className="vp-opt"
            type="button"
            role="radio"
            aria-checked="false"
            tabIndex={-1}
            data-value="public"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <ellipse cx="12" cy="12" rx="4" ry="9" />
              <path d="M3 12h18" />
            </svg>
            {t('Reader', 'Читатель')}
          </button>
          {/* biome-ignore lint/a11y/useSemanticElements: SL UI radio controller handles roving focus and arrow keys on these buttons. */}
          <button className="vp-opt" type="button" role="radio" aria-checked="true" data-value="private">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <rect x="5" y="11" width="14" height="10" rx="2.6" />
              <path d="M8 11V7.5a4 4 0 0 1 8 0V11" />
            </svg>
            {t('Author', 'Автор')}
          </button>
        </div>
      </div>
      <div aria-live="polite">
        <Paper
          stage={working ? 'waiting' : 'folded'}
          practice={practice}
          num={opening.number}
          caption={working ? t('Waiting for the ledger', 'Ждём ответа журнала') : ''}
        />
        {author && <Prediction r={opening} />}
        {!author && (
          <p className="reader-preview">
            {t(
              'The signed record will show the deadline. The asset, price and note stay hidden.',
              'Читатель увидит срок. Цена, монета и заметка пока скрыты.',
            )}
          </p>
        )}
        <Dates date={opening.deadline} />
        {author && opening.comment && <p className="comment">{opening.comment}</p>}
      </div>
    </aside>
  );
}
