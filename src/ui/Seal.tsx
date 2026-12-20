import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  ChevronDown,
  Clock3,
  LockKeyhole,
  Plus,
  X,
} from 'lucide-react';
import { type FormEvent, type RefObject, useId, useLayoutEffect, useRef, useState } from 'react';
import { nextRecord } from '../core/archive.ts';
import {
  ASSETS,
  type Asset,
  commitment,
  demand,
  epoch,
  type Header,
  info,
  MARGIN_SECONDS,
  nonce,
  nowSeconds,
  type Reveal,
  reveal,
  same,
  TAZ,
  utc,
} from '../core/format.ts';
import { rows } from '../core/session.ts';
import { download, localTime, readFile, sendHeader, serial, upcoming } from './client.ts';
import { amount, type Language, localCents, useText } from './language.ts';
import type { Screen } from './model.ts';
import { Paper } from './Paper.tsx';
import { CopyText, ErrorLine, FilePick, PublicPrivate, Spin } from './pieces.tsx';
import { Preview } from './preview/Preview.tsx';

type Fields = {
  asset: Asset;
  comparison: Reveal['comparison'];
  price: string;
  language: Language;
  date: string;
  time: string;
  note: string | null;
};
type Field = 'price' | 'date' | 'time' | 'note';
type Draft = { private: Reveal; public: Header };

function schedule(seconds: number) {
  const time = upcoming(seconds);
  return { date: time.slice(0, 10), time: time.slice(11) };
}

function initialFields(): Fields {
  return {
    asset: 'BTC',
    comparison: 'gte',
    price: '100000.00',
    language: 'en',
    ...schedule(86400),
    note: null,
  };
}

function restoreFields(r: Reveal): Fields {
  const digits = r.cents.padStart(3, '0');
  return {
    asset: r.asset,
    comparison: r.comparison,
    price: `${digits.slice(0, -2)}.${digits.slice(-2)}`,
    language: 'en',
    date: r.deadline.slice(0, 10),
    time: r.deadline.slice(11, r.deadline.endsWith(':00Z') ? 16 : 19),
    note: r.comment || null,
  };
}

function validate(fields: Fields, minimum: number, practice: boolean, text: ReturnType<typeof useText>) {
  const { lang, t } = text;
  const { date, time, note } = fields;
  const price =
    fields.language === lang
      ? fields.price
      : lang === 'ru'
        ? fields.price.replace('.', ',')
        : fields.price.replace(',', '.');
  const errors: Partial<Record<Field, string>> = {};
  let cents: string | undefined;
  try {
    cents = localCents(price, lang);
  } catch {
    if (!price.trim()) errors.price = t('Enter a price in USD.', 'Укажите цену в USD.');
    else if (/^\d{13}/.test(price))
      errors.price = t(
        'Use up to 12 digits before the decimal point.',
        'До запятой или точки можно ввести до 12 цифр.',
      );
    else if (/^-|^0([.,]0{1,2})?$/.test(price))
      errors.price = t('The minimum is $0.01.', 'Минимальная цена — 0,01 $.');
    else
      errors.price = t(
        'Use digits and a decimal point, with up to two decimal places. Try 12.50.',
        'Введите цену без пробелов, до двух знаков после запятой или точки. Например, 12,50.',
      );
  }

  let deadline: string | undefined;
  if (!date) errors.date = t('Choose a date in UTC.', 'Выберите дату в UTC.');
  else if (date < utc(minimum).slice(0, 10))
    errors.date = t('Choose a future date.', 'Выберите дату в будущем.');
  if (!time) errors.time = t('Set the time in UTC.', 'Укажите время в UTC.');
  if (date && time) {
    const iso = `${date}T${time}${time.length === 5 ? ':00' : ''}Z`;
    try {
      const at = epoch(iso);
      deadline = iso;
      if (at <= minimum && !errors.date)
        errors.time = practice
          ? t('Choose a later time.', 'Выберите время в будущем.')
          : t('Allow more than 90 seconds for testnet.', 'Оставьте больше 90 секунд для testnet.');
    } catch {
      errors.date = t(
        'Choose a valid date through 2099.',
        'Выберите корректную дату до конца 2099 года.',
      );
    }
  }
  const comment = note?.trim().normalize('NFC') ?? '';
  if (/[\p{Cc}\p{Cs}\p{Bidi_Control}]/u.test(comment))
    errors.note = t(
      'Remove control characters from your note.',
      'Уберите управляющие символы из заметки.',
    );
  return { errors, cents, deadline, comment, price };
}

function Sentence({
  asset,
  comparison,
  cents,
  deadline,
}: Pick<Fields, 'asset' | 'comparison'> & {
  cents?: string;
  deadline?: string;
}) {
  const { lang, ru, t } = useText();
  const day =
    deadline &&
    new Intl.DateTimeFormat(ru ? 'ru-RU' : 'en-GB', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(deadline));
  const date = deadline ? (
    <time dateTime={deadline}>
      <span className="date-utc">
        {day} {t('at', 'в')} {deadline.slice(11, deadline.endsWith(':00Z') ? 16 : 19)} UTC
      </span>
      <span className="date-short">{t('the selected date', 'К этому сроку')}</span>
    </time>
  ) : (
    '…'
  );
  const value = cents && amount(cents, lang);
  const direction = comparison === 'gte' ? t('at least', 'не ниже') : t('below', 'ниже');
  return (
    <output
      className="sentence"
      aria-label={t('Prediction preview', 'Текст прогноза')}
      aria-atomic="true"
    >
      {ru ? (
        <>
          {date} цена <strong>{asset}</strong> будет {direction}{' '}
          <strong>{value ? `${value} $` : '…'}</strong>
          {value && '.'}
        </>
      ) : (
        <>
          <strong>{asset}</strong> will be worth {direction} <strong>{value ? `$${value}` : '…'}</strong>{' '}
          on {date}
          {deadline && '.'}
        </>
      )}
    </output>
  );
}

export function Seal({ session, go, refresh, offline, now, destination }: Screen) {
  const text = useText();
  const { lang, t } = text;
  const practice = session.mode === 'fixture';
  const [fields, setFields] = useState(initialFields);
  const [attempted, validateFields] = useState(false);
  const [draft, prepare] = useState<Draft | null>(null);
  const [copy, setCopy] = useState<'new' | 'download' | 'restored' | 'matched'>('new');
  const [sending, setSending] = useState<'idle' | 'sending' | 'checking' | 'unknown'>('idle');
  const [reading, read] = useState(false);
  const [error, report] = useState('');
  const guard = useRef(false);
  const upload = useRef(0);
  const active = useRef(false);
  const picker = useRef<HTMLButtonElement>(null);
  const review = useRef<HTMLHeadingElement>(null);
  const scheduleEditor = useRef<HTMLDetailsElement>(null);
  const extras = useRef<HTMLDetailsElement>(null);
  useLayoutEffect(() => {
    if (!draft && extras.current && (error || fields.note !== null)) extras.current.open = true;
  }, [error, fields.note, draft]);
  const noteButton = useRef<HTMLButtonElement>(null);
  const priceField = useRef<HTMLInputElement>(null);
  const dateField = useRef<HTMLInputElement>(null);
  const timeField = useRef<HTMLInputElement>(null);
  const noteField = useRef<HTMLInputElement>(null);
  const focusAfter = useRef<RefObject<HTMLElement | null> | null>(null);
  const id = useId();

  useLayoutEffect(() => {
    active.current = destination.page === 'seal';
    if (!active.current) {
      upload.current++;
      read(false);
    }
  }, [destination.page]);
  useLayoutEffect(() => {
    const target = focusAfter.current?.current;
    focusAfter.current = null;
    if (extras.current && target && (target === noteField.current || target === noteButton.current))
      extras.current.open = true;
    if (target) {
      if (scheduleEditor.current && (target === dateField.current || target === timeField.current))
        scheduleEditor.current.open = true;
      if (target === review.current) window.scrollTo(0, 0);
      target.focus();
    }
  });
  if (destination.page !== 'seal') return null;

  const m = session.manifest;
  const pending = session.pending.at(0);
  const series = rows(session);
  const reserved = draft && series.find((record) => record.header.number === draft.public.number);
  const stale = draft && draft.public.profile !== m.profile;
  const blocked =
    offline ||
    !!session.warning ||
    !!pending ||
    !!reserved ||
    !!stale ||
    !!session.archive.faults.length ||
    (!practice && !session.archive.complete);
  const minimum = (clock: number) =>
    practice ? clock : Math.max(clock, session.scan?.tip.time ?? 0) + MARGIN_SECONDS;
  const expired = !!draft && epoch(draft.public.deadline) <= minimum(now);
  const working = sending === 'sending' || sending === 'checking';
  const uncertain = sending === 'unknown';
  const checked = copy === 'matched' && !expired;
  const saved = copy !== 'new';

  function cancelRead() {
    upload.current++;
    read(false);
  }
  function change(values: Partial<Fields>) {
    cancelRead();
    report('');
    setFields((current) => ({ ...current, ...values }));
  }
  function editDraft(renew = false) {
    change(renew ? schedule(15 * 60) : {});
    setSending('idle');
    prepare(null);
    setCopy('new');
    validateFields(false);
    focusAfter.current = renew ? dateField : priceField;
  }

  async function start(e: FormEvent) {
    e.preventDefault();
    if (blocked || reading || guard.current) return;
    const { errors, deadline, cents, comment } = validate(fields, minimum(nowSeconds()), practice, text);
    validateFields(true);
    report('');
    const first = (Object.keys(errors) as Field[])[0];
    if (first || !deadline || !cents) {
      const refs = { price: priceField, date: dateField, time: timeField, note: noteField };
      if (scheduleEditor.current && (errors.date || errors.time)) scheduleEditor.current.open = true;
      if (extras.current && errors.note) extras.current.open = true;
      refs[first]?.current?.focus();
      return;
    }
    guard.current = true;
    const revision = ++upload.current;
    try {
      const r = reveal({
        format: m.format,
        network: m.network,
        profile: m.profile,
        ...nextRecord(session.archive),
        deadline,
        asset: fields.asset,
        comparison: fields.comparison,
        currency: 'USD',
        cents,
        comment,
        salt: nonce(),
      });
      const header = await commitment(r);
      if (upload.current !== revision) return;
      setCopy('new');
      prepare({ private: r, public: header });
      focusAfter.current = review;
    } catch (err) {
      if (upload.current === revision) report(info(err));
    } finally {
      guard.current = false;
    }
  }

  async function openFile(file: File) {
    if (guard.current || blocked || (draft && (!saved || expired || uncertain))) return;
    const capture = ++upload.current;
    read(true);
    report('');
    if (draft && checked) setCopy('download');
    try {
      const input = await readFile(file);
      if (upload.current !== capture) return;
      const recovered = reveal(input);
      const header = await commitment(recovered);
      if (upload.current !== capture) return;
      if (draft) {
        demand(
          same(header, draft.public),
          'This file does not match your draft. Reopen the copy you just saved.',
        );
        if (epoch(header.deadline) > minimum(nowSeconds())) setCopy('matched');
      } else {
        const next = nextRecord(session.archive);
        demand(
          recovered.profile === m.profile && recovered.network === m.network,
          'Wrong profile or network for this disclosure.',
        );
        demand(
          recovered.number === next.number && recovered.previous === next.previous,
          'This number is no longer next. Check the ledger for an existing record.',
        );
        setFields(restoreFields(recovered));
        prepare({ private: recovered, public: header });
        // Import restores the editor. A separate reopen must still match this exact draft.
        setCopy('restored');
        focusAfter.current = review;
      }
    } catch (e) {
      if (upload.current === capture) report(info(e));
    } finally {
      if (upload.current === capture) read(false);
    }
  }

  async function submit() {
    if (
      guard.current ||
      !draft ||
      reading ||
      blocked ||
      !checked ||
      epoch(draft.public.deadline) <= minimum(nowSeconds())
    )
      return;
    guard.current = true;
    report('');
    try {
      if (!uncertain) {
        setSending('sending');
        try {
          await sendHeader(draft.public);
        } catch (err) {
          // The service may have accepted the header even if the reply was lost.
          report(info(err));
        }
      }
      setSending('checking');
      const current = await refresh().catch(() => undefined);
      if (!current || !rows(current).some((r) => same(r.header, draft.public))) {
        setSending('unknown');
        return;
      }
      if (active.current) go({ page: 'ledger', record: draft.public.number });
      prepare(null);
      setCopy('new');
      setFields(initialFields());
      validateFields(false);
      report('');
      setSending('idle');
    } finally {
      guard.current = false;
    }
  }

  const cancel = reading && (
    <button
      className="link"
      type="button"
      onClick={() => {
        cancelRead();
        picker.current?.focus();
      }}
    >
      <Spin />
      {t('Cancel reading', 'Отменить чтение')}
    </button>
  );

  const reviewLedger = !!pending || !!session.archive.faults.length || !!reserved;
  if (draft) {
    const filename = `pv-recovery-${serial(draft.private.number)}-${draft.public.digest.slice(0, 6)}.json`;
    const ready = !working && !blocked && !expired && !uncertain;
    const problem = working
      ? ''
      : stale
        ? t(
            'The profile changed. Edit and prepare a new file.',
            'Профиль изменился. Вернитесь к прогнозу и сохраните новый файл.',
          )
        : reserved
          ? t(
              'That number is already in your ledger. Check the existing record before continuing.',
              'Этот номер уже занят. Проверьте запись в журнале.',
            )
          : expired
            ? t(
                'This deadline is too close or has passed. Edit the prediction and save a new copy.',
                'Срок уже прошёл или слишком близок. Измените прогноз и сохраните новый файл.',
              )
            : error;
    const backup = (
      <div className="backup" data-saved={saved}>
        <button
          type="button"
          className={`button${!saved && ready ? ' primary' : ''}`}
          disabled={working || expired}
          onClick={() => {
            download(filename, draft.private);
            if (!checked) setCopy('download');
            if (!saved) focusAfter.current = picker;
          }}
        >
          <ArrowDownToLine size={18} />
          {saved ? t('Save again', 'Скачать ещё раз') : t('Save recovery file', 'Скачать файл')}
        </button>
        {saved && (
          <FilePick
            text={t('Reopen saved file', 'Выбрать файл')}
            disabled={!saved || !ready}
            loaded={checked}
            variant={saved && !checked && ready ? 'primary' : ''}
            buttonRef={picker}
            onPick={openFile}
          />
        )}
      </div>
    );
    return (
      <div className="page-grid review">
        <section className="review-heading">
          <button type="button" disabled={working} className="link back" onClick={() => editDraft()}>
            <ArrowLeft size={16} /> {t('Edit prediction', 'Изменить прогноз')}
          </button>
          <img
            className="step-art"
            src={
              expired
                ? '/art/wait.svg'
                : checked
                  ? '/art/hello.svg'
                  : saved
                    ? '/art/find.svg'
                    : '/art/secret.svg'
            }
            alt=""
          />
          <h1 ref={review} tabIndex={-1}>
            {expired
              ? t('Choose a new time.', 'Выберите новый срок')
              : !saved
                ? t('Save your file', 'Сохраните файл')
                : checked
                  ? t('Ready to save?', 'Всё верно?')
                  : t('Check the saved file.', 'Откройте файл')}
          </h1>
          {practice && ready && epoch(draft.public.deadline) - now <= 90 && (
            <p className="minor" role="timer">
              {t('Time left', 'Осталось')} {epoch(draft.public.deadline) - now} {t('s', 'с')}
            </p>
          )}
          <p className="lead">
            {checked
              ? t(
                  'Share only the public copy you get after revealing.',
                  'Делитесь только открытой копией после раскрытия.',
                )
              : saved
                ? t(
                    'Reopen your download so we can check it before saving the forecast.',
                    'Снова откройте скачанный файл. Так мы убедимся, что с ним всё в порядке.',
                  )
                : t(
                    'Keep this file private. It contains your unencrypted secret. Without it you cannot reveal your forecast.',
                    'Без файла раскрыть прогноз не получится. Внутри секрет без шифрования, храните файл у себя.',
                  )}
          </p>
        </section>
        <Preview
          key={draft.public.digest}
          opening={draft.private}
          practice={practice}
          working={working}
        />
        <div className="finalize" data-checked={checked}>
          {!checked && backup}
          {cancel}
          <div role="status" className="copy-status">
            {saved &&
              ready &&
              !reading &&
              (checked ? (
                t('Recovery matched. Keep this file.', 'Файл совпал. Не удаляйте его.')
              ) : copy === 'restored' ? (
                t(
                  'Draft restored. Reopen the same file to check it.',
                  'Черновик восстановлен. Откройте тот же файл ещё раз для проверки.',
                )
              ) : (
                <>
                  {t('Open the copy you just saved', 'Найдите в загрузках')} <bdi>{filename}</bdi>
                </>
              ))}
          </div>
          <ErrorLine>{problem}</ErrorLine>
          {expired && !working && !reviewLedger && !stale && (
            <button type="button" className="button primary renew" onClick={() => editDraft(true)}>
              <CalendarDays size={18} />
              {t('Set a new deadline · 15 min from now', 'Новый срок · через 15 минут')}
            </button>
          )}
          {reviewLedger && !working && (
            <button type="button" className="link" onClick={() => go({ page: 'ledger' })}>
              {t('Check existing record', 'Открыть запись в журнале')} <ArrowRight size={16} />
            </button>
          )}
          {uncertain && !expired && !reviewLedger && (
            <p className="seal-warning" role="status">
              {t(
                'Submission unconfirmed. Check the ledger before trying again. No second submission will be sent.',
                'Подтверждения нет. Сверьте журнал. Повторной отправки не будет.',
              )}
            </p>
          )}
          {(checked || !practice) && (
            <p className="seal-warning">
              {practice
                ? t(
                    'This stays on this device with no transfer. You can’t edit it later.',
                    'Сохраним здесь, без перевода денег. Изменить прогноз будет нельзя.',
                  )
                : t(
                    `${TAZ} TAZ plus a wallet fee. One block confirmation required. You cannot edit a sealed record.`,
                    `${TAZ} TAZ и комиссия кошелька. Нужно одно подтверждение блока. После фиксации запись нельзя изменить.`,
                  )}
            </p>
          )}
          {(checked || uncertain || working) && (
            <button
              type="button"
              className={`button main-cta${checked && !blocked ? ' primary' : ''}`}
              onClick={submit}
              disabled={!checked || reading || working || blocked}
            >
              {working ? <Spin /> : <LockKeyhole size={18} />}
              {working
                ? sending === 'checking'
                  ? t('Reading the ledger…', 'Читаем журнал…')
                  : t('Submitting once…', 'Отправляем один раз…')
                : uncertain
                  ? t('Recheck ledger', 'Сверить журнал')
                  : practice
                    ? t('Save forecast', 'Сохранить прогноз')
                    : session.payment === 'zecd'
                      ? `${t('Send ', 'Отправить ') + TAZ} TAZ`
                      : t('Create payment request', 'Создать запрос оплаты')}
              <ArrowRight size={19} />
            </button>
          )}
          {checked && (
            <details className="file-actions">
              <summary>
                <span>{t('File options', 'Действия с файлом')}</span>
              </summary>
              {backup}
            </details>
          )}
        </div>
        <div className="review-facts">
          {practice ? (
            <details>
              <summary>{t('What stays private?', 'Что останется скрытым?')}</summary>
              <PublicPrivate header={draft.public} fixture />
            </details>
          ) : (
            <PublicPrivate header={draft.public} fixture={false} />
          )}
          {!practice && (
            <div className="receiver">
              {t('Testnet recipient', 'Получатель testnet')}{' '}
              <CopyText label={t('recipient', 'получатель')} value={m.address} />
            </div>
          )}
        </div>
      </div>
    );
  }

  const { price, deadline, cents, errors } = validate(fields, minimum(now), practice, text);
  const feedback = (name: Field) =>
    attempted && errors[name] ? { 'aria-invalid': true, 'aria-describedby': `${id}-${name}` } : {};
  const issue = (name: Field) =>
    attempted &&
    errors[name] && (
      <span id={`${id}-${name}`} role="alert" className="field-error">
        {errors[name]}
      </span>
    );
  return (
    <form
      className="page-grid compose"
      onSubmit={start}
      noValidate
      spellCheck={false}
      autoComplete="off"
    >
      <section className="compose-fields">
        <h1>{t('Create a forecast', 'Создать прогноз')}</h1>
        <div className="quote-fields">
          <label>
            <select
              className="asset"
              aria-label={t('Asset', 'Актив')}
              value={fields.asset}
              onChange={(e) => change({ asset: e.target.value as Asset })}
            >
              {ASSETS.map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
          </label>
          <label>
            <select
              aria-label={t('Direction', 'Условие')}
              value={fields.comparison}
              onChange={(e) => change({ comparison: e.target.value as Reveal['comparison'] })}
            >
              <option value="gte">{t('At least', 'Не ниже')}</option>
              <option value="lt">{t('Below', 'Ниже')}</option>
            </select>
          </label>
          <label className="price-field">
            <span className="usd" aria-hidden="true">
              $
            </span>
            <input
              type="text"
              inputMode="decimal"
              aria-label={t('Price in USD', 'Цена в USD')}
              ref={priceField}
              placeholder={t('0.00', '0,00')}
              value={price}
              required
              {...feedback('price')}
              onChange={(e) => change({ price: e.target.value, language: lang })}
              onFocus={(e) => e.currentTarget.select()}
            />
            {issue('price')}
          </label>
        </div>
        <div className="time-tools">
          <details className="deadline-edit" ref={scheduleEditor}>
            <summary>
              <CalendarDays size={19} aria-hidden />
              <span id={`${id}-local`}>
                {deadline ? localTime(deadline, lang) : t('Choose a deadline', 'Выберите срок')}
              </span>
              <ChevronDown size={18} aria-hidden />
            </summary>
            <div className="date-label">{t('Deadline (UTC)', 'Срок прогноза (UTC)')}</div>
            <div className="date-fields">
              <label>
                <input
                  aria-label={t('Observation date in UTC', 'Дата наблюдения в UTC')}
                  ref={dateField}
                  aria-describedby={`${id}-local`}
                  type="date"
                  min={utc(minimum(now)).slice(0, 10)}
                  max="2099-12-31"
                  value={fields.date}
                  required
                  {...feedback('date')}
                  onChange={(e) => change({ date: e.target.value })}
                />
                {issue('date')}
              </label>
              <label>
                <input
                  aria-label={t('Observation time in UTC', 'Время наблюдения в UTC')}
                  ref={timeField}
                  aria-describedby={`${id}-local`}
                  type="time"
                  value={fields.time}
                  required
                  step={fields.time.length > 5 ? 1 : 60}
                  {...feedback('time')}
                  onChange={(e) => change({ time: e.target.value })}
                />
                {issue('time')}
              </label>
            </div>
          </details>
          <button
            type="button"
            className="link preset"
            onClick={() => {
              change(schedule(practice ? 30 : 15 * 60));
              if (scheduleEditor.current) scheduleEditor.current.open = false;
            }}
          >
            <Clock3 size={16} />
            <span>
              {practice
                ? t('Set a short deadline', 'Короткий срок')
                : t('+15 min from now', 'Через 15 минут')}
            </span>{' '}
            {practice && <span className="duration">{t('30–90 s', '30–90 с')}</span>}
          </button>
        </div>
      </section>
      <aside className="compose-preview">
        {!reviewLedger && (
          <Paper stage="draft" num={String(series.length + 1)} practice={practice} caption="" />
        )}
        <Sentence
          asset={fields.asset}
          comparison={fields.comparison}
          cents={cents}
          deadline={deadline}
        />
      </aside>
      <div className="compose-actions">
        {reviewLedger ? (
          <button
            type="button"
            className="button primary main-cta"
            onClick={() => go({ page: 'ledger' })}
          >
            {t('Review ledger before sealing', 'Сначала проверьте журнал')}
            <ArrowRight size={19} />
          </button>
        ) : (
          <button type="submit" disabled={blocked || reading} className="button primary main-cta">
            {t('Continue', 'Дальше')}
            <ArrowRight size={20} />
          </button>
        )}
      </div>
      <details className="resume" ref={extras}>
        <summary>{t('Note or saved draft', 'Заметка или черновик')}</summary>
        <div className="compose-fields">
          {fields.note !== null ? (
            <div className="note-editor">
              <label>
                {t('Note · visible after reveal', 'Заметка · будет видна после раскрытия')}
                <input
                  aria-label={t('Private note', 'Личная заметка')}
                  maxLength={240}
                  placeholder={t('Up to 120 characters', 'До 120 знаков')}
                  value={fields.note}
                  ref={noteField}
                  {...feedback('note')}
                  onChange={(e) => change({ note: [...e.target.value].slice(0, 120).join('') })}
                />
                {issue('note')}
              </label>
              <button
                className="icon"
                type="button"
                aria-label={t('Remove note', 'Удалить заметку')}
                onClick={() => {
                  change({ note: null });
                  focusAfter.current = noteButton;
                }}
              >
                <X size={18} />
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="link note"
              ref={noteButton}
              onClick={() => {
                change({ note: '' });
                focusAfter.current = noteField;
              }}
            >
              <Plus size={17} /> {t('Add a private note', 'Добавить заметку')}
            </button>
          )}
        </div>
        <FilePick
          text={t('Resume from recovery file', 'Продолжить из файла')}
          onPick={openFile}
          buttonRef={picker}
          disabled={blocked}
        />
        {cancel}
        <ErrorLine>{error}</ErrorLine>
      </details>
    </form>
  );
}
