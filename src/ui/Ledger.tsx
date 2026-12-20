import {
  ArrowDownToLine,
  ArrowRight,
  Check,
  ChevronRight,
  Clock3,
  Download,
  FileCheck2,
  FileText,
  LockKeyhole,
  RefreshCw,
  ShieldCheck,
  UnlockKeyhole,
} from 'lucide-react';
import QRCode from 'qrcode';
import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { type Entry, type Scan, status } from '../core/archive.ts';
import {
  commitment,
  demand,
  epoch,
  info,
  MARGIN_SECONDS,
  nowSeconds,
  type Reveal,
  reveal,
  same,
  TAZ,
  utc,
} from '../core/format.ts';
import { type Row, rows, type Session, zip321 } from '../core/session.ts';
import { download, localTime, publish, readFile, serial, when } from './client.ts';
import { useText } from './language.ts';
import type { Screen } from './model.ts';
import { Paper, Stationery } from './Paper.tsx';
import { CopyText, Dates, ErrorLine, FilePick, Modal, Prediction, Price, Spin } from './pieces.tsx';
import { publicReceipt } from './receipt.ts';

function usable(session: Session, offline = false) {
  return (
    !offline &&
    !session.warning &&
    !session.archive.faults.length &&
    (session.mode === 'fixture' || session.archive.complete)
  );
}

// Never let a saved disclosure override a conflicting header, a pending
// transfer or a withdrawn scan. The list and the dialog use the same state.
export function rowLabel(row: Row, now: number, watch = false, current = true) {
  const { entry, pending } = row;
  if (entry?.conflicts.length || (entry && pending && !same(entry.header, pending.header)))
    return 'Conflict';
  if (pending?.phase === 'failed') return 'Needs review';
  if (pending?.phase === 'detached') return 'Recheck';
  if (pending || !entry?.note.height) return 'Pending';
  if (!current) return 'Recheck';
  const state = status(entry, !!row.reveal, now);
  if (watch && state === 'Revealed') return 'Checked here';
  if (watch && (state === 'Due' || state === 'Overdue')) return 'File needed';
  return state;
}
type Label = ReturnType<typeof rowLabel>;
function disclosed(label: Label) {
  return label === 'Revealed' || label === 'Checked here';
}
function actionable(label: Label) {
  return label === 'Due' || label === 'Overdue';
}
const states: Record<Label | Entry['timing'], string> = {
  'Needs review': 'Требует проверки',
  Recheck: 'Перепроверить',
  Conflict: 'Конфликт',
  Pending: 'Ожидание',
  Sealed: 'Зафиксировано',
  Due: 'Пора раскрыть',
  Overdue: 'Просрочено',
  Revealed: 'Раскрыто',
  'Checked here': 'Проверено здесь',
  'File needed': 'Нет файла',
  early: 'до срока',
  late: 'поздно',
  uncertain: 'время неясно',
  unconfirmed: 'не подтверждено',
};
function stateText(text: keyof typeof states, lang: string) {
  return lang === 'ru' ? states[text] : text;
}
function PaymentRequest({ uri, address }: { uri: string; address: string }) {
  const { t } = useText();
  const [image, setImage] = useState<{ uri: string; url: string; cells: number }>();
  const [error, setError] = useState('');
  const [compact, setCompact] = useState(() => window.innerWidth <= 420);
  useEffect(() => {
    const resize = () => setCompact(window.innerWidth <= 420);
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  useEffect(() => {
    let active = true;
    setError('');
    QRCode.toDataURL(uri, { errorCorrectionLevel: 'M', margin: 4, scale: 6 })
      .then((url) => {
        if (active)
          setImage({
            uri,
            url,
            cells: QRCode.create(uri, { errorCorrectionLevel: 'M' }).modules.size + 8,
          });
      })
      .catch(() => {
        if (active) setError('QR unavailable. Copy the payment request instead.');
      });
    return () => {
      active = false;
    };
  }, [uri]);
  return (
    <div className="payment">
      {image?.uri === uri && (
        // Keep both source and display dimensions at an integer multiple of
        // the module count, including the four modules of quiet zone per edge.
        <img
          alt={t('ZIP 321 payment request', 'Запрос на оплату ZIP 321')}
          src={image.url}
          width={image.cells * (compact ? 2 : 3)}
        />
      )}
      <h3>{t('Pay once on Zcash testnet', 'Однократная оплата в Zcash testnet')}</h3>
      <p>
        {TAZ}{' '}
        {t(
          'TAZ plus the wallet fee. Use a testnet wallet that keeps the full memo. After sending, wait for detection. Never pay again if the receipt takes time.',
          'TAZ и комиссия кошелька. Нужен кошелёк testnet с поддержкой полного сообщения. После отправки дождитесь обнаружения платежа. Не отправляйте его повторно.',
        )}
      </p>
      <p>{t('Receiver', 'Получатель')}</p>
      <CopyText label={t('receiver', 'получатель')} value={address} />
      <p>{t('ZIP 321 request', 'Запрос ZIP 321')}</p>
      <CopyText label={t('payment request', 'запрос оплаты')} value={uri} />
      <ErrorLine>{error}</ErrorLine>
    </div>
  );
}

function Details({ record, session }: { record: RecordView; session: Session }) {
  const { row, label } = record;
  const { t, lang } = useText();
  const { entry, header: h, pending } = row;
  const { scan, manifest, archive } = session;
  const note = entry?.note;
  const practice = session.mode === 'fixture';
  return (
    <details className="record-receipt">
      <summary>{t('Signature & receipt', 'Подпись и квитанция')}</summary>
      {label !== 'Conflict' && (
        <div className="record-id">
          <span>{t('Fingerprint', 'Отпечаток')}</span>
          <CopyText label={t('commitment', 'отпечаток записи')} value={h.digest} />
        </div>
      )}
      <dl className="pairs">
        <dt>{t('Profile', 'Профиль')}</dt>
        <dd>
          <CopyText label={t('profile fingerprint', 'отпечаток профиля')} value={h.profile} />
        </dd>
        {label === 'Conflict' && (
          <>
            <dt>{t('First fingerprint', 'Первый отпечаток')}</dt>
            <dd>
              <CopyText label={t('first fingerprint', 'первый отпечаток')} value={h.digest} />
            </dd>
          </>
        )}
        {h.number !== '1' && (
          <>
            <dt>{t('Previous', 'Предыдущая запись')}</dt>
            <dd>
              <CopyText label={t('previous', 'предыдущий отпечаток')} value={h.previous} />
            </dd>
          </>
        )}
        {practice ? (
          <>
            <dt>{t('Local signature', 'Локальная подпись')}</dt>
            <dd>{t('Ed25519 · practice only', 'Ed25519 · учебная запись')}</dd>
          </>
        ) : (
          note &&
          scan && (
            <>
              <dt>{t('Transfer', 'Транзакция')}</dt>
              <dd>
                <CopyText label={t('transaction ID', 'ID транзакции')} value={note.txid} />
              </dd>
              <dt>{t('Output', 'Выход')}</dt>
              <dd>
                Ironwood #{note.output} · {TAZ} TAZ
              </dd>
              {note.height && note.hash && note.time ? (
                <>
                  <dt>{t('Inclusion', 'Включение в блок')}</dt>
                  <dd>
                    {t('Block', 'Блок')} {note.height} · {scan.tip.height - note.height + 1}{' '}
                    {t(scan.tip.height === note.height ? 'confirmation' : 'confirmations', 'подтв.')}
                    <br />
                    {when(utc(note.time), lang)}
                  </dd>
                  <dt>{t('Block hash', 'Хеш блока')}</dt>
                  <dd>
                    <CopyText label={t('block hash', 'хеш блока')} value={note.hash} />
                  </dd>
                </>
              ) : null}
            </>
          )
        )}
      </dl>
      {!!entry?.duplicates && (
        <p>
          {t(
            `Identical repeats counted once · ${entry.duplicates}`,
            `Одинаковых повторов · ${entry.duplicates}. Запись учтена один раз.`,
          )}
        </p>
      )}
      {entry?.conflicts.map((c) => (
        <div key={c.txid + c.output}>
          <p>{t('Conflicting transaction', 'Конфликтующая транзакция')}</p>
          <CopyText label={t('conflicting transaction', 'конфликтующая транзакция')} value={c.txid} />
        </div>
      ))}
      {pending && entry && !same(entry.header, pending.header) && (
        <div>
          <p>{t('Pending fingerprint', 'Отпечаток ожидающей записи')}</p>
          <CopyText
            label={t('pending fingerprint', 'отпечаток ожидающей записи')}
            value={pending.header.digest}
          />
        </div>
      )}
      <button type="button" className="link" onClick={() => download('pv-manifest.json', manifest)}>
        <FileText size={17} />
        {t('Download profile', 'Скачать профиль')}
      </button>
      {!practice && entry && scan && (
        <button
          type="button"
          className="link"
          onClick={() =>
            download(`pv-receipt-${h.number}.json`, publicReceipt({ m: manifest, scan, archive }))
          }
        >
          <ArrowDownToLine size={17} />
          {t('Save scan snapshot', 'Сохранить снимок')}
        </button>
      )}
    </details>
  );
}

function Pending({ row, screen }: { row: Row; screen: Screen }) {
  const { t } = useText();
  const { session, now, offline } = screen;
  const { entry, pending, header: h } = row;
  const request = pending?.phase === 'request' && !entry && session.payment === 'zip321';
  const safeToPay =
    request &&
    !pending.txid &&
    session.mode === 'live' &&
    usable(session, offline) &&
    epoch(h.deadline) > Math.max(now, session.scan?.tip.time ?? 0) + MARGIN_SECONDS;
  return (
    <div className="wait">
      {pending && (
        <p className="pending-age">
          {t('Time since request', 'С момента запроса')} · {Math.max(0, now - pending.created)}{' '}
          {t('s', 'с')}
        </p>
      )}
      {safeToPay && pending ? (
        <PaymentRequest
          uri={zip321(session.manifest, pending.memo)}
          address={session.manifest.address}
        />
      ) : (
        <p>
          {request
            ? t(
                'This payment request is unavailable because the scan is incomplete or the deadline is too close.',
                'Запрос недоступен. Проверка неполная или срок слишком близок.',
              )
            : pending?.phase === 'failed'
              ? t(
                  'Check the sending wallet before taking any action.',
                  'Сначала проверьте кошелёк отправителя.',
                )
              : pending?.phase === 'detached'
                ? t(
                    'The previous block disappeared from the current scan.',
                    'Есть расхождение с прошлой проверкой блока.',
                  )
                : entry
                  ? t(
                      'The receiver detected this payment in the mempool. No block yet.',
                      'Платёж обнаружен в мемпуле. Блока ещё нет.',
                    )
                  : pending?.txid
                    ? t(
                        'Broadcast sent. Waiting for the receiver to detect it.',
                        'Транзакция отправлена. Ждём обнаружения у получателя.',
                      )
                    : t(
                        'Waiting for the wallet or a matching payment.',
                        'Ждём кошелёк или подходящий платёж.',
                      )}{' '}
          {session.mode !== 'watch' && t('Do not pay again.', 'Не платите повторно.')}
        </p>
      )}
      {pending?.txid && (
        <CopyText label={t('pending transaction', 'ожидающая транзакция')} value={pending.txid} />
      )}
    </div>
  );
}

// The clock ticks every second. Format the two time zones only when a
// deadline or language changes, even in a long ledger.
const Deadline = memo(function Deadline({ date, local = false }: { date: string; local?: boolean }) {
  const { t, lang } = useText();
  return (
    <span className="record-deadline">
      <span className="deadline-label">{t('Deadline', 'Срок')}</span>{' '}
      {local ? (
        <time dateTime={date} title={when(date, lang)}>
          {localTime(date, lang)}
        </time>
      ) : (
        <Dates date={date} />
      )}
    </span>
  );
});

function timeLeft(remaining: number) {
  const hours = Math.floor(remaining / 3600);
  return [...(hours ? [hours] : []), Math.floor(remaining / 60) % 60, remaining % 60]
    .map((x) => String(x).padStart(2, '0'))
    .join(':');
}

function Countdown({ remaining }: { remaining: number }) {
  const { t } = useText();
  if (remaining > 86400 || remaining <= 0) return null;
  return (
    <div className="record-timer" role="timer">
      <Clock3 size={18} />
      {t('Time left', 'Осталось')} {timeLeft(remaining)}
    </div>
  );
}

// The request belongs to the ledger, so closing and reopening a dialog cannot
// send the same disclosure twice while the local service is still writing.
function usePublication({ refresh }: Screen) {
  const [result, setResult] = useState<{
    digest: string;
    state: 'writing' | 'saved' | 'unknown';
    error?: string;
  }>();
  const busy = useRef(false);
  async function release(row: Row, preview: Reveal) {
    const h = row.header;
    if (busy.current || row.reveal || epoch(h.deadline) > nowSeconds()) return;
    busy.current = true;
    setResult({ digest: h.digest, state: 'writing' });
    try {
      // A lost response is ambiguous. Read back the signed row exactly once,
      // even when the write returned an error. Never retry a write here.
      let error: string | undefined;
      try {
        await publish(preview);
      } catch (e) {
        error = info(e);
      }
      const fresh = await refresh();
      const saved = rows(fresh).find((candidate) => same(h, candidate.header));
      if (saved && disclosed(rowLabel(saved, nowSeconds(), false, usable(fresh)))) {
        setResult({ digest: h.digest, state: 'saved' });
      } else setResult({ digest: h.digest, state: 'unknown', error });
    } catch (e) {
      setResult({ digest: h.digest, state: 'unknown', error: info(e) });
    } finally {
      busy.current = false;
    }
  }
  return {
    result,
    release,
    reset: () => {
      if (!busy.current) setResult(undefined);
    },
  };
}

function Recovery({
  row,
  release,
  practice,
}: {
  row: Row;
  practice: boolean;
  release: (row: Row, preview: Reveal) => void;
}) {
  const { t } = useText();
  const [reading, load] = useState(false);
  const [error, report] = useState('');
  const [preview, setPreview] = useState<Reveal>();
  const read = useRef(0);
  const picker = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLDivElement>(null);
  const focusPicker = useRef(false);
  useLayoutEffect(
    () => () => {
      read.current++;
    },
    [],
  );
  useLayoutEffect(() => {
    if (preview) heading.current?.focus();
    else if (focusPicker.current) {
      focusPicker.current = false;
      picker.current?.focus();
    }
  }, [preview]);
  function cancel() {
    read.current++;
    load(false);
    if (preview) {
      focusPicker.current = true;
      setPreview(undefined);
    } else picker.current?.focus();
  }
  async function restore(file: File) {
    const id = ++read.current;
    report('');
    load(true);
    try {
      const value = await readFile(file);
      if (read.current !== id) return;
      const r = reveal(value);
      demand(
        same(row.header, await commitment(r)),
        'Recovery mismatch. Select the original file for this record.',
      );
      if (read.current === id) setPreview(r);
    } catch (e) {
      if (read.current === id) {
        report(info(e));
        picker.current?.focus();
      }
    } finally {
      if (read.current === id) load(false);
    }
  }
  if (preview)
    return (
      <>
        <div className="match" ref={heading} tabIndex={-1}>
          <Check size={18} />
          {t('The file matches. This is a private preview.', 'Пока прогноз видите только вы')}
        </div>
        <Prediction r={preview} />
        <Deadline local={practice} date={row.header.deadline} />
        {preview.comment && <p className="comment">{preview.comment}</p>}
        <div className="reveal-panel">
          <p>
            {t(
              'Revealing saves your prediction and its secret in this local ledger. Anyone with the disclosure can read both.',
              'Журнал сохранит прогноз и секрет. Оба будут видны тем, кому вы отправите открытую копию.',
            )}
          </p>
          <button type="button" className="button primary" onClick={() => release(row, preview)}>
            <UnlockKeyhole size={18} />
            {t('Reveal prediction', 'Раскрыть прогноз')}
          </button>
          <button type="button" className="link" onClick={cancel}>
            {t('Cancel', 'Отмена')}
          </button>
        </div>
      </>
    );
  return (
    <>
      <h3 aria-live="polite">{t('Ready to reveal', 'Можно раскрыть')}</h3>
      <Deadline local={practice} date={row.header.deadline} />
      <div className="reveal-panel">
        <p>
          {t(
            'Open the recovery file you saved for this number. You’ll see a private preview first.',
            'Откройте сохранённый файл. Сначала прогноз увидите только вы.',
          )}
        </p>
        <FilePick
          buttonRef={picker}
          variant="primary"
          text={t('Import recovery file', 'Выбрать файл')}
          onPick={restore}
        />
        {reading && (
          <button type="button" className="link" onClick={cancel}>
            <Spin />
            {t('Cancel reading', 'Отменить чтение')}
          </button>
        )}
        <ErrorLine>{error}</ErrorLine>
      </div>
    </>
  );
}

function Published({ opening, saved, screen }: { opening: Reveal; saved: boolean; screen: Screen }) {
  const { t } = useText();
  const heading = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    if (saved) heading.current?.focus();
  }, [saved]);
  return (
    <>
      <p className="match" ref={heading} role="status" tabIndex={-1}>
        <FileCheck2 size={18} />
        {screen.session.mode === 'watch'
          ? t('Checked in this tab', 'Проверено в этой вкладке')
          : saved
            ? t('Revealed in this ledger', 'Раскрыто в журнале')
            : t('Disclosure available', 'Прогноз раскрыт')}
      </p>
      <Prediction r={opening} />
      <Deadline local={screen.session.mode === 'fixture'} date={opening.deadline} />
      {opening.comment && <p className="comment">{opening.comment}</p>}
      <div className="reveal-panel">
        <button
          type="button"
          className="button primary"
          onClick={() => screen.go({ page: 'verify', opening })}
        >
          <ShieldCheck size={18} />
          {t('Verify this record', 'Проверить прогноз')}
        </button>
        <button
          type="button"
          className="link"
          onClick={() => download(`pv-reveal-${opening.number}.json`, opening)}
        >
          <Download size={17} />
          {t('Save disclosure', 'Скачать открытую копию')}
        </button>
        {screen.session.mode !== 'watch' && (
          <p>
            {t(
              'Share the disclosure with readers. Keep your recovery file private.',
              'Делитесь открытой копией. Исходный файл оставьте у себя.',
            )}
          </p>
        )}
      </div>
    </>
  );
}

type RecordView = { row: Row; label: Label };

function Detail({
  screen,
  record,
  publication,
  close,
}: {
  screen: Screen;
  record: RecordView;
  publication: ReturnType<typeof usePublication>;
  close: () => void;
}) {
  const { t, lang } = useText();
  const { row, label } = record;
  const { session, now, go, refresh } = screen;
  const { entry, header: h } = row;
  const practice = session.mode === 'fixture';
  const watch = session.mode === 'watch';
  const [checking, wait] = useState(false);
  const [error, report] = useState('');
  const result = publication.result?.digest === h.digest ? publication.result : undefined;
  const unknown = result?.state === 'unknown';
  const writing = publication.result?.state === 'writing';
  const opened = disclosed(label) && row.reveal;
  const conflict = label === 'Conflict';
  const pending = !conflict && (!entry?.note.height || !!row.pending);
  const blocked = conflict || pending || label === 'Recheck';
  const stage = blocked ? 'waiting' : opened ? 'opened' : 'sealed';
  const remaining = epoch(h.deadline) - now;
  const caption = blocked
    ? stateText(label, lang)
    : practice
      ? t('Saved on this device', 'Сохранено на этом устройстве')
      : t(`Zcash testnet · Block ${entry?.note.height}`, `Zcash testnet · Блок ${entry?.note.height}`);
  async function recheck() {
    if (checking) return;
    wait(true);
    report('');
    try {
      const fresh = await refresh(true);
      if (usable(fresh)) publication.reset();
      else
        report(
          fresh.warning ?? fresh.archive.faults[0] ?? 'No fresh scan. Check the network and try again.',
        );
    } catch (e) {
      report(info(e));
    } finally {
      wait(false);
    }
  }
  return (
    <Modal
      title={
        practice && session.archive.entries.length === 1
          ? t('My forecast', 'Мой прогноз')
          : t('Record № ', 'Запись № ') + serial(h.number)
      }
      close={close}
      wide
    >
      <div className="detail-body" data-local={practice}>
        <div className="record-main">
          {entry?.note.height && entry.timing !== 'early' && !blocked ? (
            <ErrorLine>
              {entry.timing === 'late'
                ? t('Late inclusion. The timing check failed.', 'Запись не попала в блок до срока.')
                : t(
                    'The block was too close to the deadline to prove timing.',
                    'Блок слишком близок к сроку. Время не подтверждено.',
                  )}
            </ErrorLine>
          ) : null}
          {blocked || (unknown && !opened) ? (
            <>
              <h3>
                {conflict
                  ? t('Conflicting records', 'Разные версии записи')
                  : pending
                    ? row.pending?.phase === 'failed'
                      ? t('Transfer status unknown', 'Статус платежа неизвестен')
                      : t('Payment pending', 'Ждём подтверждения')
                    : t('Check this record again', 'Перепроверьте запись')}
              </h3>
              {!conflict && <Deadline local={practice} date={h.deadline} />}
              {conflict ? (
                <ErrorLine>
                  {t(
                    'Conflicting signed records. No single version can be accepted. Review the receipt before proceeding.',
                    'Под одним номером есть разные подписанные записи. Выбрать одну нельзя. Сверьте квитанцию.',
                  )}
                </ErrorLine>
              ) : pending ? (
                <Pending row={row} screen={screen} />
              ) : (
                <ErrorLine>
                  {unknown
                    ? (result.error ??
                      t(
                        'Could not confirm publication. Refresh before trying again.',
                        'Раскрытие не подтверждено. Обновите журнал перед новой попыткой.',
                      ))
                    : t(
                        'Fresh evidence unavailable. Refresh the ledger.',
                        'Нет свежих данных. Обновите журнал.',
                      )}
                </ErrorLine>
              )}
              <button type="button" className="button primary" onClick={recheck} disabled={checking}>
                {checking ? <Spin /> : <RefreshCw size={17} />}
                {t('Check now', 'Проверить сейчас')}
              </button>
              <ErrorLine>{error}</ErrorLine>
            </>
          ) : opened ? (
            <Published opening={opened} saved={result?.state === 'saved'} screen={screen} />
          ) : watch ? (
            <>
              <h3>{t('File not supplied', 'Файл не загружен')}</h3>
              <Deadline local={practice} date={h.deadline} />
              <div className="reveal-panel">
                <p>
                  {t(
                    'Ask the author for the disclosure file. An incoming key alone cannot show the prediction.',
                    'Попросите у автора файл раскрытия. Одного входящего ключа для чтения прогноза недостаточно.',
                  )}
                </p>
                <button type="button" className="button primary" onClick={() => go({ page: 'verify' })}>
                  {t('Verify a disclosure', 'Сверить раскрытие')} <ArrowRight size={17} />
                </button>
              </div>
            </>
          ) : actionable(label) ? (
            writing ? (
              <p className="record-writing" role="status">
                <Spin />
                {result?.state === 'writing'
                  ? t('Saving the disclosure…', 'Сохраняем раскрытие…')
                  : t('Another disclosure is being saved…', 'Сохраняем раскрытие другой записи…')}
              </p>
            ) : (
              <Recovery practice={practice} row={row} release={publication.release} />
            )
          ) : (
            <>
              <h3>{t('Prediction hidden', 'Прогноз закрыт')}</h3>
              <Deadline local={practice} date={h.deadline} />
              <Countdown remaining={remaining} />
              <div className="reveal-panel">
                <p>
                  {t(
                    'Keep your recovery file private. After the deadline, open it here and decide whether to reveal.',
                    'Когда придёт время, откройте здесь сохранённый файл. Вы сами решите, раскрывать ли прогноз.',
                  )}
                </p>
                <button type="button" className="button primary" onClick={close}>
                  {t('Back to ledger', 'К журналу')}
                  <ArrowRight size={17} />
                </button>
              </div>
            </>
          )}
        </div>
        <div className="receipt-side" data-ready={actionable(label)}>
          <Paper stage={stage} num={h.number} practice={practice} caption={caption} />
          <Details record={record} session={session} />
        </div>
      </div>
    </Modal>
  );
}

const LocalDate = memo(function LocalDate({ date }: { date: string }) {
  const { lang } = useText();
  const instant = new Date(date);
  const short = new Intl.DateTimeFormat(lang === 'ru' ? 'ru-RU' : 'en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    ...(instant.getSeconds() ? { second: '2-digit' } : {}),
  }).format(instant);
  return (
    <time dateTime={date} title={localTime(date, lang)}>
      {short}
    </time>
  );
});

function RecordLine({ record, screen, open }: { record: RecordView; screen: Screen; open: () => void }) {
  const { t, lang } = useText();
  const { row, label } = record;
  const { header: h, entry } = row;
  const opened = disclosed(label) && row.reveal;
  const alert = ['Conflict', 'Overdue', 'Needs review', 'Recheck'].includes(label);
  const watch = screen.session.mode === 'watch';
  const local = screen.session.mode === 'fixture';
  const remaining = epoch(h.deadline) - screen.now;
  const ready = actionable(label);
  const simple = local && (!!opened || ready || label === 'Sealed');
  const countdown = label === 'Sealed' && remaining > 0 && remaining <= 3600;
  return (
    <button
      type="button"
      className="ledger-line item"
      data-number={h.number}
      data-phase={simple ? label : undefined}
      aria-haspopup="dialog"
      onClick={open}
    >
      <span className="sr-only">
        {t('Open record ', 'Открыть запись ')}
        {h.number},{' '}
      </span>
      {simple ? (
        <>
          <img
            alt=""
            width="108"
            height="78"
            loading="lazy"
            src={opened ? '/art/openletter.webp' : ready ? '/art/rise.svg' : '/art/midnight.webp'}
          />
          <span className="local-copy">
            <strong>
              {opened ? (
                <span className="statement">
                  {opened.asset} {opened.comparison === 'gte' ? '≥' : '<'} <Price r={opened} />
                </span>
              ) : ready ? (
                t('Ready to reveal', 'Можно раскрыть')
              ) : countdown ? (
                <span role="timer">
                  {t('Time left', 'Осталось')} {timeLeft(remaining)}
                </span>
              ) : (
                t('Prediction hidden', 'Прогноз закрыт')
              )}
            </strong>
            <LocalDate date={h.deadline} />
            {opened && (
              <span className="local-outcome">
                <Check size={17} />
                {stateText(label, lang)}
              </span>
            )}
            {label === 'Overdue' && <span className="sr-only">{stateText(label, lang)}</span>}
          </span>
        </>
      ) : (
        <>
          <span className="index" aria-hidden="true">
            {local ? (
              <img width="52" alt="" src={alert ? '/art/oops.svg' : '/art/wait.svg'} />
            ) : (
              <>№ {serial(h.number)}</>
            )}
          </span>
          <span className="entry-content">
            {opened ? (
              <Prediction r={opened} />
            ) : (
              <>
                <LockKeyhole size={16} />
                {label === 'Conflict'
                  ? t('Conflicting records', 'Разные версии')
                  : watch
                    ? t('Signed record', 'Есть подпись')
                    : t('Private prediction', 'Прогноз закрыт')}
              </>
            )}
          </span>
          {label !== 'Conflict' && <Deadline date={h.deadline} />}
          <span className="entry-state">
            <span className={`badge${alert ? ' bad' : ''}`} data-state={label}>
              {opened && <Check size={16} />}
              {stateText(label, lang)}
            </span>
            {label !== 'Conflict' && screen.session.mode !== 'fixture' && entry && (
              <span className="block-ref">
                {entry.note.height
                  ? `${t('Block', 'Блок')} ${entry.note.height}`
                  : t('Mempool', 'Мемпул')}
                {entry.timing === 'late' || entry.timing === 'uncertain' ? (
                  <span className="bad"> · {stateText(entry.timing, lang)}</span>
                ) : null}
              </span>
            )}
          </span>
        </>
      )}
      <ChevronRight className="row-arrow" size={19} />
    </button>
  );
}

function exportSeries(all: Row[]) {
  // Keep both versions of a conflict in the export. A first-match-only list
  // could make two incompatible signed records look like a single record.
  const signed = new Set<string>();
  for (const { entry, pending } of all) {
    if (entry) {
      signed.add(entry.note.memo);
      for (const conflict of entry.conflicts) signed.add(conflict.memo);
    }
    if (pending) signed.add(pending.memo);
  }
  download('pv-series.json', [...signed]);
}

export function Ledger(screen: Screen) {
  const { session, now, go, destination, refresh, offline } = screen;
  const { t } = useText();
  const [onlyLate, filter] = useState(false);
  const [selected, select] = useState(destination.record);
  const [lost, setLost] = useState<string>();
  const missingNotice = useRef<HTMLDivElement>(null);
  const [checking, wait] = useState(false);
  const [error, report] = useState('');
  const [confirmedScan, checked] = useState<Scan>();
  const guard = useRef(false);
  const publication = usePublication(screen);
  const { scan, mode, archive } = session;
  const fixture = mode === 'fixture';
  const watch = mode === 'watch';
  const current = usable(session, offline);
  const all = rows(session);
  const records = all.map<RecordView>((row) => ({ row, label: rowLabel(row, now, watch, current) }));
  const chosen = records.find(({ row }) => row.header.number === selected);
  const missing = selected && !chosen ? selected : undefined;
  const returned = !!lost && records.some(({ row }) => row.header.number === lost);
  const withdrawn = missing ?? lost;
  // A number withdrawn by a scan must not reopen on its own if it returns.
  useLayoutEffect(() => {
    if (missing) {
      setLost(missing);
      select(undefined);
      missingNotice.current?.focus();
    } else if (returned) setLost(undefined);
  }, [missing, returned]);
  const count = records.filter(({ label }) => disclosed(label)).length;
  const overdue = records.filter(
    ({ row, label }) =>
      label === 'Overdue' ||
      (label === 'File needed' && row.entry && status(row.entry, false, now) === 'Overdue'),
  );
  const shown = onlyLate ? overdue : records;
  const urgent =
    records.find(({ label }) => label === 'Conflict') ??
    records.find(({ row, label }) => row.pending || label === 'Pending') ??
    records.find(({ label }) => actionable(label));
  const showReview = urgent && !(fixture && actionable(urgent.label));
  const canCreate = !watch && current && !session.pending.length;
  const filterButton = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const returnTo = useRef<string | undefined>(undefined);
  // After sealing there is no row trigger to return to. The filtered row
  // may also have disappeared following a successful disclosure.
  useLayoutEffect(() => {
    if (selected || !returnTo.current) return;
    const record = returnTo.current;
    returnTo.current = undefined;
    if (
      document.activeElement === document.body ||
      document.activeElement === document.querySelector('main')
    ) {
      const item = list.current?.querySelector<HTMLButtonElement>(`[data-number="${record}"]`);
      (item ?? filterButton.current)?.focus();
    }
  }, [selected]);
  async function check() {
    if (guard.current) return;
    guard.current = true;
    wait(true);
    report('');
    checked(undefined);
    try {
      const data = await refresh(true);
      if (usable(data) && !data.pending.length) checked(data.scan ?? undefined);
    } catch (e) {
      report(info(e));
    } finally {
      guard.current = false;
      wait(false);
    }
  }
  const unavailable = !current && !records.length;
  const refreshPrimary = !urgent && (!current || (watch && !records.length));
  const refreshButton = (
    <button
      type="button"
      className={refreshPrimary ? 'button primary' : 'link'}
      aria-label={t('Refresh ledger', 'Обновить журнал')}
      disabled={checking}
      onClick={check}
    >
      {checking ? <Spin /> : <RefreshCw size={17} />} {t('Refresh', 'Обновить')}
    </button>
  );
  const create = canCreate && (
    <button
      type="button"
      className={showReview ? 'link' : 'button primary'}
      onClick={() => go({ page: 'seal' })}
    >
      {t('New prediction', 'Создать прогноз')}
      <ArrowRight size={17} />
    </button>
  );
  return (
    <section className="ledger" data-local={fixture}>
      <div className="title-row">
        <div>
          <h1>
            {watch ? t('Author’s forecasts', 'Прогнозы автора') : t('My forecasts', 'Мои прогнозы')}
          </h1>
        </div>
        {!!all.length && (
          <div className="actions">
            {showReview && (
              <button
                type="button"
                className="button primary"
                aria-haspopup="dialog"
                onClick={() => select(urgent.row.header.number)}
              >
                {t('Review record', 'Открыть запись')} № {serial(urgent.row.header.number)}
                <ArrowRight size={17} />
              </button>
            )}
            {create}
            {watch && !urgent && current && (
              <button type="button" className="button primary" onClick={() => go({ page: 'verify' })}>
                {t('Check a file', 'Проверить файл')} <ArrowRight size={17} />
              </button>
            )}
            {refreshPrimary && refreshButton}
          </div>
        )}
      </div>
      {all.length ? (
        <div className="ledger-info">
          {fixture && current && all.length > 1 && (
            <svg
              className="ledger-progress"
              width="36"
              height="36"
              viewBox="0 0 40 40"
              aria-hidden="true"
              fill="none"
            >
              <circle cx="20" cy="20" r="16" stroke="#e7edea" />
              {count > 0 && (
                <circle
                  cx="20"
                  cy="20"
                  r="16"
                  stroke="var(--green)"
                  transform="rotate(-90 20 20)"
                  pathLength="1"
                  strokeDasharray={`${count / all.length} 1`}
                />
              )}
            </svg>
          )}
          <strong className={fixture && all.length === 1 ? 'sr-only' : undefined}>
            {watch
              ? t(
                  `${count} of ${all.length} checked in this tab`,
                  `В этой вкладке проверено ${count} из ${all.length}`,
                )
              : current
                ? t(`${count} of ${all.length} revealed`, `Раскрыто ${count} из ${all.length}`)
                : t(`Records in view · ${all.length}`, `Записей в журнале · ${all.length}`)}
          </strong>
          {!refreshPrimary && !fixture && refreshButton}
          {watch && (
            <p>
              {t(
                'Files checked here are cleared on reload. The author may have shared other files elsewhere.',
                'После перезагрузки проверенные файлы исчезнут. Автор мог опубликовать другие файлы отдельно.',
              )}
            </p>
          )}
        </div>
      ) : (
        <div className="empty">
          {!unavailable && <Stationery />}
          <h2>
            {unavailable
              ? t('Records unavailable', 'Записи недоступны')
              : t('No records yet', 'Записей пока нет')}
          </h2>
          <p>
            {unavailable
              ? t(
                  'Refresh to check which records are available.',
                  'Обновите журнал, чтобы увидеть доступные записи.',
                )
              : watch
                ? t(
                    'No signed memos are visible in the current scan. Refresh when the author confirms a record.',
                    'Подписанных сообщений пока нет. Обновите журнал, когда автор зафиксирует прогноз.',
                  )
                : t(
                    'Save your first forecast. Come back with your file when it’s time to reveal it.',
                    'Создайте прогноз. После срока откройте его здесь с помощью сохранённого файла.',
                  )}
          </p>
          <div className="actions">
            {create}
            {(!fixture || unavailable) && refreshButton}
          </div>
        </div>
      )}
      {confirmedScan && confirmedScan === scan && current && !session.pending.length && (
        <div className="match" role="status">
          <Check size={17} />
          {fixture
            ? t('Local ledger refreshed.', 'Журнал обновлён.')
            : t(
                `Checked through block ${confirmedScan.tip.height}.`,
                `Проверено до блока ${confirmedScan.tip.height}.`,
              )}
        </div>
      )}
      <ErrorLine>{error}</ErrorLine>
      {archive.faults
        .filter((fault) => !fault.startsWith('Unconfirmed'))
        .map((fault) => (
          <ErrorLine key={fault}>{fault}</ErrorLine>
        ))}
      {withdrawn && (
        <div tabIndex={-1} ref={missingNotice}>
          <ErrorLine>
            {t(
              `Record № ${serial(withdrawn)} is missing from the latest scan. Check the source again.`,
              `В последней проверке нет записи № ${serial(withdrawn)}. Проверьте источник ещё раз.`,
            )}
          </ErrorLine>
        </div>
      )}
      {!!records.length && (
        <div className="shelf" ref={list}>
          {(!fixture || !!overdue.length || onlyLate) && (
            <button
              className="filter"
              type="button"
              aria-pressed={onlyLate}
              ref={filterButton}
              onClick={() => filter(!onlyLate)}
            >
              <span>{onlyLate && <Check size={16} />}</span>
              {t('Past due without a file', 'Просроченные без файла')} · {overdue.length}
            </button>
          )}
          {!shown.length && (
            <div className="empty-filter">
              <p role="status">{t('No overdue entries here.', 'Здесь нет просроченных записей.')}</p>
              <button
                type="button"
                className="link"
                onClick={() => {
                  filter(false);
                  filterButton.current?.focus();
                }}
              >
                {t('Show all records', 'Показать все записи')}
              </button>
            </div>
          )}
          {shown.map((record) => (
            <RecordLine
              key={record.row.header.number}
              record={record}
              screen={screen}
              open={() => select(record.row.header.number)}
            />
          ))}
        </div>
      )}
      <div className="ledger-foot">
        {!fixture && (
          <span className="scan-summary">
            {scan
              ? `${t('Blocks ', 'Блоки ')}${scan.from}–${scan.tip.height}`
              : t('Waiting for a complete scan', 'Ждём полной проверки')}
            {!fixture && (
              <span>
                {offline || session.warning
                  ? t('Source unavailable', 'Источник недоступен')
                  : !archive.complete
                    ? t('Scan incomplete', 'Проверка неполная')
                    : archive.faults.length
                      ? t('Check the series', 'Проверьте серию')
                      : t(
                          '1 confirmation minimum · reorgs possible',
                          'От одного подтверждения · возможна реорганизация',
                        )}
              </span>
            )}
          </span>
        )}
        {screen.forget && count > 0 && (
          <button type="button" className="link" onClick={screen.forget}>
            {t('Clear checked files', 'Забыть файлы')}
          </button>
        )}
        {fixture && !refreshPrimary && !!all.length && refreshButton}
        {!!all.length && (
          <button className="link" type="button" onClick={() => exportSeries(all)}>
            <Download size={17} />
            {t('Export signed list', 'Скачать подписанный список')}
          </button>
        )}
      </div>
      {chosen && (
        <Detail
          key={chosen.row.header.digest}
          record={chosen}
          screen={screen}
          publication={publication}
          close={() => {
            returnTo.current = selected;
            select(undefined);
          }}
        />
      )}
    </section>
  );
}
