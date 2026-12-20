import {
  ArrowDownToLine,
  Check,
  ChevronDown,
  CircleCheck,
  CircleDashed,
  Clock3,
  EyeOff,
  GitCompareArrows,
  ListChecks,
  RotateCcw,
  Search,
  TriangleAlert,
  X,
} from 'lucide-react';
import { type ReactNode, type Ref, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { type Archive, compareLedger, type Entry, status } from '../core/archive.ts';
import { demand, info, type Reveal, utc } from '../core/format.ts';
import { download, readSnapshot, recordNumber, serial, when } from './client.ts';
import { ListFindings } from './ListFindings.tsx';
import { useText } from './language.ts';
import { listIssues } from './listIssues.ts';
import type { Lesson } from './model.ts';
import { CopyText, ErrorLine, FilePick, Prediction, Spin } from './pieces.tsx';

type Reading = { state: 'idle' | 'loading' | 'cancelled' } | { state: 'failed'; reason: string };
type Copy = { kind: 'source' | 'prepared' | 'excluded' | 'restored' } | { kind: 'file'; list: string[] };

function RowStatus({
  entry,
  file,
  now,
  mismatch,
  edited,
}: {
  entry: Entry;
  file?: Reveal;
  now: number;
  mismatch: boolean;
  edited: boolean;
}) {
  const { t } = useText();
  const state = status(entry, !!file, now);
  const observation =
    state === 'Conflict' || state === 'Pending'
      ? state
      : mismatch
        ? 'Mismatch'
        : edited
          ? 'Edited'
          : state;
  const [Icon, text] =
    observation === 'Conflict'
      ? ([TriangleAlert, t('Conflicting signed records', 'Конфликт подписанных записей')] as const)
      : observation === 'Pending'
        ? ([Clock3, t('Unconfirmed', 'Нет подтверждения')] as const)
        : observation === 'Mismatch'
          ? ([TriangleAlert, t('Disclosure does not match', 'Файл не совпал с записью')] as const)
          : observation === 'Edited'
            ? ([TriangleAlert, t('Price changed in copy', 'Цена в копии изменена')] as const)
            : file
              ? ([CircleCheck, t('Disclosure received', 'Файл с прогнозом получен')] as const)
              : ([
                  CircleDashed,
                  t('No disclosure file received', 'Файл с прогнозом не получен'),
                ] as const);
  return (
    <span className="row-status" data-state={observation}>
      <Icon aria-hidden size={17} />
      {text}
    </span>
  );
}

function RowDetails({
  entry,
  file,
  now,
  mismatch,
  practice,
}: {
  entry: Entry;
  file?: Reveal;
  now: number;
  mismatch: boolean;
  practice: boolean;
}) {
  const { t, lang } = useText();
  const late = status(entry, !!file, now) === 'Overdue';
  return (
    <div className="seq-detail">
      {file ? (
        <Prediction r={file} />
      ) : mismatch ? (
        <p>{t('No matching disclosure loaded.', 'Подходящий файл не загружен.')}</p>
      ) : (
        <>
          <p>
            {late
              ? t(
                  'Past due. No disclosure in the available data.',
                  'Срок прошёл. В доступных данных раскрытия нет.',
                )
              : t('No matching disclosure loaded.', 'Подходящий файл не загружен.')}
          </p>
          <p>
            {t(
              'We cannot tell if the author published elsewhere or if this forecast was right.',
              'Автор мог раскрыть прогноз в другом месте. По этой записи нельзя узнать, сбылся ли он.',
            )}
          </p>
        </>
      )}
      <p>
        {t('Observation', 'Срок')} · {when(entry.header.deadline, lang)}
      </p>
      {!practice && entry.note.time && (
        <p>
          {t('Reported block', 'Блок по данным источника')} {entry.note.height} ·{' '}
          {when(utc(entry.note.time), lang)}
        </p>
      )}
      <CopyText value={entry.header.digest} label={t('signed digest', 'подписанный отпечаток')} />
      {!practice && (
        <CopyText value={entry.note.txid} label={t('transaction ID', 'идентификатор транзакции')} />
      )}
    </div>
  );
}

export function CompareList({
  archive,
  disclosures = {},
  now,
  sample = false,
  lesson,
  onEdit,
  compareRef,
  children,
  scope,
  rejectedNumber,
  editedNumber,
}: {
  archive: Archive;
  disclosures?: Record<string, Reveal>;
  now: number;
  sample?: boolean;
  lesson?: Lesson;
  onEdit?: (list: Lesson['list']) => void;
  compareRef?: Ref<HTMLButtonElement>;
  children?: ReactNode;
  scope?: ReactNode;
  rejectedNumber?: string;
  editedNumber?: string;
}) {
  const { t, lang, message } = useText();
  const { entries, faults, mode } = archive;
  const last = entries.at(-1);
  const demo = sample && !faults.length && entries.length === 2 && last?.header.number === '2';
  const initialList = lesson?.list ?? 'ready';
  const [copy, setCopy] = useState<Copy>({
    kind:
      !demo || initialList === 'files'
        ? 'source'
        : initialList === 'gap'
          ? 'excluded'
          : initialList === 'full'
            ? 'restored'
            : 'prepared',
  });
  const [reading, setReading] = useState<Reading>({ state: 'idle' });
  const loading = reading.state === 'loading';
  const current = reading.state === 'idle';
  const feedback = useRef<HTMLDivElement>(null);
  const listPicker = useRef<HTMLButtonElement>(null);
  const announcement = useRef<HTMLDivElement>(null);
  const [overdue, filter] = useState(false);
  const [target, select] = useState('');
  const [search, type] = useState('');
  const [jumpError, miss] = useState<'format' | 'absent'>();
  const root = useRef<HTMLElement>(null);
  const read = useRef(0);
  const pendingFocus = useRef<{ id: number; target: 'result' | 'picker' } | null>(null);
  // Clear and retry can both remove a focused button. Wait for the new
  // layout and never take focus from a reader who has already moved on.
  useLayoutEffect(() => {
    if (reading.state === 'loading' || pendingFocus.current?.id !== read.current) return;
    const { target } = pendingFocus.current;
    pendingFocus.current = null;
    if (document.activeElement !== document.body) return;
    if (target === 'picker') {
      listPicker.current?.focus({ preventScroll: true });
      listPicker.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      return;
    }
    const next =
      reading.state === 'idle' ? announcement.current : feedback.current?.querySelector('button');
    next?.focus();
  }, [reading]);
  const source = useMemo(() => entries.map((e) => e.note.memo), [entries]);
  const omitted = copy.kind === 'prepared' || copy.kind === 'excluded';
  // Only the built-in example starts with an edited list. User imports, including
  // [] and reordered memos, are compared byte-for-byte in the supplied order.
  const list = useMemo(
    () => (copy.kind === 'file' ? copy.list : omitted ? source.slice(0, -1) : source),
    [copy, source, omitted],
  );
  const checked = copy.kind === 'file' || copy.kind === 'excluded' || copy.kind === 'restored';
  const result = useMemo(
    () => (checked ? compareLedger(archive, list) : undefined),
    [archive, checked, list],
  );
  const missing = new Set(result?.missing);
  const incomplete = entries.length === 0 || !!faults.length || (mode === 'live' && !archive.complete);
  const mismatch = result && (!result.matches || incomplete);
  const visible = entries.filter(
    (e) => !overdue || status(e, !!disclosures[e.header.number], now) === 'Overdue',
  );
  const [hasCompared, compare] = useState(!demo || initialList !== 'ready');
  const positions = useMemo(() => new Map(entries.map((e, i) => [e.header.number, i])), [entries]);
  const byMemo = useMemo(() => new Map(entries.map((e) => [e.note.memo, e.header.number])), [entries]);
  const supplied = useMemo(() => new Set(list), [list]);
  const issues = useMemo(
    () => (copy.kind === 'file' && !result?.matches ? listIssues(byMemo, list) : undefined),
    [copy.kind, result?.matches, byMemo, list],
  );
  const stopReading = (state: 'idle' | 'cancelled') => {
    read.current++;
    pendingFocus.current = state === 'cancelled' ? { id: read.current, target: 'result' } : null;
    setReading({ state });
  };
  const reset = (returnToPicker: boolean) => {
    stopReading('idle');
    if (returnToPicker) pendingFocus.current = { id: read.current, target: 'picker' };
    if (copy.kind !== 'prepared') setCopy({ kind: 'source' });
  };
  const toggleCopy = () => {
    onEdit?.(copy.kind === 'excluded' ? 'full' : 'gap');
    stopReading('idle');
    compare(true);
    setCopy({ kind: copy.kind === 'excluded' ? 'restored' : 'excluded' });
  };
  async function fromFile(file: File) {
    // File.text() may finish after a second selection or cancellation. Keep
    // the current copy (including a prepared omission) until the read commits.
    // Only public sample edits may survive a reload. Drop the previous verdict
    // from navigation as soon as a file is chosen, even if its read later fails.
    if (initialList !== 'files') onEdit?.('files');
    const id = ++read.current;
    if (feedback.current?.contains(document.activeElement))
      pendingFocus.current = { id, target: 'result' };
    setReading({ state: 'loading' });
    try {
      const values = await readSnapshot(file);
      demand(
        Array.isArray(values) && values.every((x) => typeof x === 'string' && x.length <= 512),
        'Choose the signed list exported from Ledger.',
      );
      if (id !== read.current) return;
      setCopy({ kind: 'file', list: values });
      setReading({ state: 'idle' });
      compare(true);
      filter(false);
      select('');
    } catch (e) {
      if (id === read.current) setReading({ state: 'failed', reason: info(e) });
    }
  }
  const findings = result && (
    <ListFindings
      result={result}
      incomplete={incomplete}
      imported={copy.kind === 'file'}
      previous={!current}
      issues={issues}
    />
  );
  const dates = useMemo(
    () =>
      new Intl.DateTimeFormat(lang === 'ru' ? 'ru-RU' : 'en-GB', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'UTC',
      }),
    [lang],
  );
  const previousLabel = t('Previous list', 'Предыдущий список');
  const copyLabel =
    !current && copy.kind !== 'source'
      ? previousLabel
      : copy.kind === 'file'
        ? t('Imported list', 'Из файла')
        : demo
          ? t('Report copy', 'Копия отчёта')
          : t('Local copy', 'Копия');
  const longList = entries.length > 8;
  const controls = (
    <details className="series-tools">
      <summary>
        <ListChecks size={18} />
        {t('Find a record or open a list', 'Поиск и загрузка списка')}
        <ChevronDown size={17} />
      </summary>
      <div className="count-row">
        <span className="tally">
          {t('Rows shown', 'Показано строк')} · {visible.length}
        </span>
        <button type="button" className="filter" aria-pressed={overdue} onClick={() => filter(!overdue)}>
          <span>{overdue && <Check aria-hidden size={15} />}</span>
          {t('Past due without a file', 'Просроченные без файла')}
        </button>
      </div>
      <form
        className="jump"
        onSubmit={(e) => {
          e.preventDefault();
          const n = recordNumber(search);
          if (!n || !entries.some((entry) => entry.header.number === n)) {
            miss(n ? 'absent' : 'format');
            return;
          }
          filter(false);

          select(n);
          miss(undefined);
          requestAnimationFrame(() =>
            root.current?.querySelector<HTMLButtonElement>(`button[data-number="${n}"]`)?.focus(),
          );
        }}
      >
        <input
          type="text"
          inputMode="numeric"
          placeholder="№ 0001"
          aria-label={t('Record number', 'Номер записи')}
          aria-invalid={!!jumpError}
          aria-describedby={jumpError ? 'jump-error' : undefined}
          value={search}
          onChange={(e) => {
            type(e.target.value);
            miss(undefined);
          }}
        />
        <button className="link" type="submit">
          <Search size={16} />
          {t('Find record', 'К записи')}
        </button>
      </form>
      <div id="jump-error">
        <ErrorLine>
          {jumpError === 'format'
            ? t(
                'Enter a positive record number, e.g. № 0001.',
                'Введите номер больше нуля, например № 0001.',
              )
            : jumpError === 'absent'
              ? t(
                  'Number absent from these data. Check the source.',
                  'В этих данных номера нет. Проверьте источник.',
                )
              : ''}
        </ErrorLine>
      </div>
      <div className="actions">
        <FilePick
          buttonRef={listPicker}
          text={t('Open a signed list', 'Открыть подписанный список')}
          onPick={fromFile}
        />
        {(copy.kind === 'file' || reading.state === 'failed') && (
          <button
            className="link"
            type="button"
            onClick={(event) => reset(document.activeElement === event.currentTarget)}
          >
            {t('Clear comparison', 'Убрать сравнение')}
          </button>
        )}
        <button className="link" type="button" onClick={() => download('pv-series.json', source)}>
          <ArrowDownToLine size={16} />
          {t('Save signed list', 'Сохранить список')}
        </button>
        {(omitted || copy.kind === 'file') && (
          <button className="link" type="button" onClick={() => download('pv-list-copy.json', list)}>
            <ArrowDownToLine size={16} />
            {t('Save this list copy', 'Сохранить копию списка')}
          </button>
        )}
      </div>
      <p>
        {t(
          'Only a fresh scan from the start of this profile can check coverage. A saved list may itself be truncated.',
          'Для проверки полноты нужно заново просканировать историю с первого блока профиля. Сам снимок тоже может быть усечён.',
        )}
      </p>
    </details>
  );
  const comparison = (
    <>
      <div className="reconcile">
        <div className="reconcile-text">
          {!current && (
            <div className="list-feedback" ref={feedback}>
              {reading.state === 'loading' ? (
                <>
                  <p role="status">{t('Reading a list…', 'Читаем список…')}</p>
                  <button className="link" type="button" onClick={() => stopReading('cancelled')}>
                    <Spin />
                    {t('Cancel reading', 'Отменить чтение')}
                  </button>
                </>
              ) : (
                <>
                  {reading.state === 'failed' ? (
                    <ErrorLine>
                      <strong>{t('New file rejected', 'Новый файл не принят')}</strong>
                      {message(reading.reason)}
                    </ErrorLine>
                  ) : (
                    <p role="status">{t('Reading cancelled.', 'Чтение отменено.')}</p>
                  )}
                  <FilePick text={t('Try another file', 'Выбрать другой файл')} onPick={fromFile} />
                </>
              )}
              {mismatch && (
                <div className="previous-issues">
                  {t('Previous list', 'Предыдущий список')} · {findings}
                </div>
              )}
            </div>
          )}
          <div
            role="status"
            aria-atomic="true"
            ref={announcement}
            tabIndex={-1}
            className={current && mismatch ? 'series-result bad' : 'series-result'}
          >
            {current && result && (
              <>
                {mismatch ? <TriangleAlert aria-hidden size={18} /> : <Check aria-hidden size={18} />}
                {findings}
              </>
            )}
          </div>
          {!result && current && (
            <p className="setup">
              {copy.kind === 'prepared'
                ? t('One entry in the copy, two in the snapshot.', 'В копии одна запись, в снимке две.')
                : t(
                    'Open a list to compare with this history. Only the local copy can be edited.',
                    'Откройте список для сравнения с историей. Менять можно только локальную копию.',
                  )}
            </p>
          )}
          {scope}
        </div>
        {last && copy.kind !== 'file' && !loading && (
          <button
            ref={compareRef}
            title={
              copy.kind === 'excluded'
                ? t(
                    `Restore № ${serial(last.header.number)} in the copy`,
                    `Вернуть № ${serial(last.header.number)} в копию`,
                  )
                : undefined
            }
            className={`button compare-action${copy.kind === 'prepared' ? ' primary' : ''}`}
            type="button"
            onClick={toggleCopy}
          >
            {copy.kind === 'prepared' ? (
              <>
                <GitCompareArrows size={19} />
                {t('Compare list', 'Сверить список')}
              </>
            ) : copy.kind === 'excluded' ? (
              <>
                <RotateCcw size={17} />
                {t('Restore in copy', 'Восстановить в копии')}
              </>
            ) : (
              <>
                <EyeOff size={17} />
                {t('Exclude № ', 'Исключить № ') +
                  serial(last.header.number) +
                  t(' from copy', ' из копии')}
              </>
            )}
          </button>
        )}
      </div>
      {hasCompared && children}
    </>
  );
  return (
    <section className="series" ref={root} aria-label={t('Signed series', 'Подписанная серия')}>
      {faults.length > 0 && <ErrorLine>{message(faults[0])}</ErrorLine>}
      {longList && controls}
      {longList && comparison}
      <div className="series-head">
        <div className="sequence-columns" aria-hidden="true">
          <span
            className="copy-heading"
            data-previous={copy.kind === 'file' ? previousLabel : undefined}
          >
            <span>{copyLabel}</span>
          </span>
          <span>{t('History', 'История')}</span>
          <span>{t('Deadline', 'Срок')} · UTC</span>
          <span className="status-label">{t('Disclosure', 'Раскрытие')}</span>
        </div>
      </div>
      <ol className="sequence" data-compared={!!result}>
        {visible.map((e) => {
          const n = e.header.number;
          const gap = missing.has(n);
          const opened = target === n;
          const file = disclosures[n];
          const present = supplied.has(e.note.memo);
          // Align gaps with signed rows and keep repeats outside the source.
          // For a permutation, show the actual order side by side.
          const slot =
            !missing.size && !issues?.extraCount && copy.kind === 'file'
              ? byMemo.get(list[positions.get(n) ?? -1])
              : n;
          const moved = slot !== n;
          const display = slot ? `№ ${serial(slot)}` : t('Other', 'Иное');
          const id = `№ ${serial(n)}`;
          const state = status(e, !!file, now);
          return (
            <li key={n} className={gap ? 'gap' : moved ? 'moved' : ''} data-state={state}>
              <button
                type="button"
                className="seq-row"
                data-number={n}
                aria-expanded={opened}
                onClick={() => select(opened ? '' : n)}
              >
                <span className="copy-slot">
                  <span className="sr-only">{copyLabel} </span>
                  {present ? (
                    display
                  ) : gap ? (
                    <>
                      <X size={16} aria-hidden />
                      {t('Missing', 'Нет')}
                    </>
                  ) : (
                    '—'
                  )}
                </span>
                <span aria-hidden className="bridge" />
                <span className="seq-no">
                  <span className="sr-only">{t('History', 'История')} </span>
                  {id}
                </span>
                <time dateTime={e.header.deadline}>
                  <span className="sr-only">{t('Deadline', 'Срок')} </span>
                  {dates.format(new Date(e.header.deadline))}
                  <span className="sr-only row-zone"> UTC</span>
                </time>
                <span className="row-observation">
                  <RowStatus
                    entry={e}
                    file={file}
                    now={now}
                    mismatch={n === rejectedNumber}
                    edited={n === editedNumber}
                  />
                  {mode !== 'fixture' && e.note.height > 0 && (
                    <span className="row-block">
                      {t('Block', 'Блок')} {e.note.height}
                    </span>
                  )}
                </span>

                <ChevronDown size={18} aria-hidden />
              </button>
              {opened && (
                <RowDetails
                  entry={e}
                  file={file}
                  now={now}
                  mismatch={n === rejectedNumber}
                  practice={mode === 'fixture'}
                />
              )}
            </li>
          );
        })}
      </ol>
      {!visible.length && (
        <p className="empty-list">
          {overdue
            ? t('No overdue records in this set.', 'Здесь нет просроченных записей.')
            : t(
                'No authenticated entries in these data.',
                'В этих данных нет записей с верной подписью.',
              )}
        </p>
      )}
      {!longList && comparison}
      {!longList && controls}
      {longList && (
        <button
          type="button"
          className="link series-return"
          onClick={() => root.current?.querySelector('summary')?.focus()}
        >
          {t('Back to search and comparison', 'К поиску и сверке')}
        </button>
      )}
    </section>
  );
}
