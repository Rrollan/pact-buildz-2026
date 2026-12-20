import { ArrowLeft, ArrowRight, Check, ChevronDown, LockKeyhole, Plus, RotateCcw } from 'lucide-react';
import { type Ref, useId, useState } from 'react';
import type { Reveal } from '../core/format.ts';
import { serial, when } from './client.ts';
import { compareExample } from './example.ts';
import { useText } from './language.ts';
import { example, type Lesson, type Screen } from './model.ts';
import { ErrorLine, Price, Spin } from './pieces.tsx';
import type { Proof } from './receipt.ts';
import { Story } from './Story.tsx';

type Props = {
  screen: Screen;
  proof: Proof;
  checkRef: Ref<HTMLButtonElement>;
  change: () => void;
  busy: boolean;
  error: string;
};

function Terms({ r, paired = false }: { r: Reveal; paired?: boolean }) {
  return (
    <span className="terms">
      {paired && `${r.asset}/${r.currency} `}
      {r.comparison === 'gte' ? '≥' : '<'} <Price r={r} />
    </span>
  );
}

function Welcome({ proof, screen, checkRef }: Pick<Props, 'proof' | 'screen' | 'checkRef'>) {
  const { lang, t } = useText();
  const [open, expand] = useState(false);
  const id = useId();
  const { original: r } = proof;
  const { go } = screen;
  return (
    <>
      <section className="front">
        <div className="invitation">
          <h1>{t('Was the forecast edited?', 'Прогноз точно не меняли?')}</h1>
          <p>
            {t(
              'Beacon signed a Bitcoin price forecast in advance. Check if the price still matches and whether any posts are missing.',
              '«Маяк» предсказал цену биткоина. Сравните пост с тем, что автор сохранил заранее.',
            )}
          </p>
        </div>
        <div className="scene">
          <button
            type="button"
            className="publication"
            aria-expanded={open}
            aria-controls={id}
            onClick={() => expand(!open)}
          >
            <span className="publisher">
              <span className="avatar" aria-hidden />
              <b>{t('Beacon', 'Маяк')}</b>
              <span>{t('Demo blog', 'Демо-блог')}</span>
            </span>
            <Terms r={r} paired />{' '}
            <time dateTime={r.deadline}>{when(r.deadline, lang).replace(' UTC', '\u00a0UTC')}</time>
            <span className="source-hint">
              {t('View source', 'Источник')}
              <ChevronDown aria-hidden size={17} />
            </span>
          </button>
        </div>
        <div className="front-actions">
          <button
            type="button"
            className="button primary check-example"
            ref={checkRef}
            onClick={() => go({ page: 'read', lesson: example() })}
          >
            {t('Check example', 'Проверить пример')}
            <ArrowRight aria-hidden size={20} />
          </button>
          <button type="button" className="button create" onClick={() => go({ page: 'seal' })}>
            {t('Create a forecast', 'Создать прогноз')}
          </button>
        </div>
        <div className="origin" hidden={!open} id={id}>
          {open && (
            <>
              <p>
                {t(
                  'Beacon is fictional. The price and date come from a public disclosure. We compare it with signed records saved from Zcash testnet. This checks for edits and omissions, not whether the prediction came true.',
                  '«Маяк» — вымышленный блог. Цена и дата взяты из открытого файла прогноза. Мы сверяем его с подписанными записями из снимка Zcash testnet. Так можно найти правки и пропуски. Сбылся ли прогноз, мы не проверяем.',
                )}
              </p>
              <button
                className="link"
                type="button"
                onClick={() =>
                  go({ page: 'read', lesson: { sheet: 'receipt', list: 'ready', cent: false } })
                }
              >
                {t('Compare the records myself', 'Сверить записи самостоятельно')}
                <ArrowRight size={16} aria-hidden />
              </button>
            </>
          )}
        </div>
      </section>
      <section className="choices">
        <h2>{t('From forecast to proof', 'От прогноза до проверки')}</h2>
        <Story go={go} />
      </section>
    </>
  );
}

function Comparison({ proof }: { proof: Proof }) {
  const { lang, t } = useText();
  const { original, r } = proof;
  return (
    <>
      <p className="verdict-copy">
        {t(
          'Just one cent changed. The author’s signature only matches the original price.',
          'Разница всего в один цент. Подпись автора подходит только к исходной цене.',
        )}
      </p>
      <div className="prices">
        <p>
          {original.asset}/{original.currency} ·{' '}
          <time dateTime={original.deadline}>{when(original.deadline, lang)}</time>
        </p>
        <dl>
          <div>
            <dt>{t('Original', 'Оригинал')}</dt>
            <dd>
              <Price r={original} reference={original} />
            </dd>
          </div>
          <div>
            <dt>{t('Edited copy', 'Копия')}</dt>
            <dd>
              <Price r={r} reference={original} />
            </dd>
          </div>
        </dl>
      </div>
    </>
  );
}

function ShortResult({
  proof,
  screen,
  checkRef,
  change,
  busy,
  error,
  lesson,
}: Props & { lesson: Lesson }) {
  const { lang, t } = useText();
  const { first, last, result } = compareExample(proof, lesson.list === 'full');
  const missing = result.missing.includes(last.number);
  const changed = proof.altered && proof.originalMatches && proof.result.author && !proof.result.content;
  const conclusion = changed
    ? t('The price changed', 'Цена в копии изменилась')
    : result.matches
      ? t('Both forecasts are back', 'Оба прогноза на месте')
      : t('One forecast is missing', 'В посте нет второго прогноза');
  const toggle = () => {
    screen.go({ page: 'read', lesson: { ...lesson, list: missing ? 'full' : 'gap' } }, true);
  };
  if ((!missing && !result.matches) || proof.altered !== changed || !proof.result.series)
    return (
      <ErrorLine>
        {t('Could not confirm this comparison.', 'Не удалось подтвердить результат сверки.')}
      </ErrorLine>
    );
  const records = (
    <div className="entries">
      <div className="first-record">
        <div>
          <span className="sr-only">№ {serial(first.number)}</span>
          <Terms r={proof.original} paired />
          <time dateTime={first.deadline}>{when(first.deadline, lang)}</time>
        </div>
        <span className="included">
          <Check size={17} aria-hidden />
          {t('Price matches', 'Цена совпала')}
        </span>
      </div>
      <div className="second-record" data-included={!missing}>
        <div>
          <span className="sr-only">№ {serial(last.number)}</span>
          <b>
            <LockKeyhole size={16} aria-hidden />
            {t('Price hidden', 'Цена скрыта')}
          </b>
        </div>
        <button type="button" className="link toggle" onClick={toggle}>
          {missing ? t('Restore in copy', 'Вернуть в копию') : t('Remove from copy', 'Убрать из копии')}
        </button>
      </div>
    </div>
  );
  return (
    <section className="readout">
      <button type="button" className="link return" onClick={() => screen.go({ page: 'read' })}>
        <ArrowLeft size={18} aria-hidden />
        {t('Home', 'На главную')}
      </button>
      <div className="report">
        <img
          className="result-art"
          key={conclusion}
          src={changed ? '/art/cent.svg' : missing ? '/art/missing.svg' : '/art/together.svg'}
          alt=""
        />
        <div className="result-copy">
          <h1 aria-live="polite" aria-atomic="true">
            {conclusion}
          </h1>
          <div key={changed ? 'price' : 'list'} className="report-body">
            {changed ? (
              <Comparison proof={proof} />
            ) : (
              <>
                <p className="verdict-copy">
                  {missing
                    ? t(
                        'Beacon saved two forecasts. We removed one from this sample post.',
                        'Блог «Маяк» сохранил два прогноза. Для примера мы убрали один из копии поста.',
                      )
                    : t(
                        'The list matches. We still need the second file to see the price.',
                        'Список совпал. Чтобы узнать вторую цену, нужен файл от автора.',
                      )}
                </p>
                {records}
              </>
            )}
          </div>
          <ErrorLine>{error}</ErrorLine>
          <button
            type="button"
            className="button primary experiment-price"
            ref={checkRef}
            onClick={change}
            aria-disabled={busy}
          >
            {busy ? (
              <Spin />
            ) : changed ? (
              <RotateCcw size={19} aria-hidden />
            ) : (
              <Plus size={19} aria-hidden />
            )}
            {changed
              ? t('Restore original', 'Вернуть оригинал')
              : t('Add 1 cent to the copy', 'Прибавить 1 цент к копии')}
          </button>
          <button
            type="button"
            className="proof-door"
            onClick={() => screen.go({ page: 'read', lesson: { ...lesson, sheet: 'receipt' } })}
          >
            <span className="sr-only">
              {t('Zcash testnet snapshot · no live scan', 'Снимок Zcash testnet · без сети')}
            </span>
            <b>
              {t('Open evidence', 'Открыть доказательства')}
              <ArrowRight size={17} aria-hidden />
            </b>
          </button>
        </div>
      </div>
    </section>
  );
}

export function Publication(props: Props) {
  const lesson = props.screen.destination.lesson;
  return lesson ? <ShortResult {...props} lesson={lesson} /> : <Welcome {...props} />;
}
