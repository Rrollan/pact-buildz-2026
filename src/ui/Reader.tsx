import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Download,
  FileCheck2,
  Fingerprint,
  Minus,
  PenLine,
  RotateCcw,
  Scale,
  TriangleAlert,
  X,
} from 'lucide-react';
import { type Ref, useId, useState } from 'react';
import { utc } from '../core/format.ts';
import { CompareList } from './CompareList.tsx';
import { download, localTime, serial, short, when } from './client.ts';
import { amount, useText } from './language.ts';
import { example, type Screen } from './model.ts';
import { NetworkCheck } from './NetworkCheck.tsx';
import { CopyText, ErrorLine, Prediction, PriceDigits, Spin } from './pieces.tsx';
import { type Collection, type Proof, publicReceipt } from './receipt.ts';
import { Zingo } from './Zingo.tsx';

function Value({
  cents,
  original,
  comparison,
}: {
  cents: string;
  original: string;
  comparison: string;
}) {
  return (
    <span className="value">
      <b className="sign">{comparison === 'gte' ? '≥' : '<'}</b>
      <PriceDigits cents={cents} original={original} />
      <small>USD</small>
    </span>
  );
}

function Threshold({
  proof,
  sample,
  change,
  busy,
  error,
}: {
  proof: Proof;
  sample: boolean;
  change: () => void;
  busy: boolean;
  error: string;
}) {
  const { lang, t, message } = useText();
  const { original, r, altered, result, archive } = proof;
  const [open, expand] = useState(!sample || altered);
  const fold = useId();
  const blocked = !proof.originalMatches || !result.series;
  const invalid = !result.series || !result.content || (archive.mode === 'live' && !result.verified);
  const decision =
    altered && result.author && !result.content
      ? t(
          'Original signature valid. The amount in the copy differs.',
          'Подпись исходной записи верна. Сумма в копии не совпала.',
        )
      : invalid
        ? message(result.reason)
        : t(
            'Original signature valid. The amounts match.',
            'Подпись исходной записи верна. Суммы совпадают.',
          );
  const delta = `${(BigInt(r.cents) > BigInt(original.cents) ? '+' : '−') + amount('1', lang)} USD`;
  return (
    <section className="threshold" aria-labelledby="threshold-title">
      <h2 id="threshold-title">
        <button
          type="button"
          className="price-toggle"
          aria-expanded={open}
          aria-controls={fold}
          onClick={() => expand(!open)}
        >
          <ChevronRight size={20} aria-hidden />
          <span>
            {t('Check price in', 'Проверить цену в')}{' '}
            <span className="record-number">№ {serial(original.number)}</span>
          </span>
          {altered && !open && (
            <span className="fold-alert">
              <TriangleAlert size={16} aria-hidden /> {delta}
            </span>
          )}
        </button>
      </h2>
      <div id={fold} className="price-fold" inert={!open} aria-hidden={!open}>
        <div className="price-clip">
          <div className="price-grid">
            <div className="threshold-info">
              <p className="condition">
                <strong>
                  {t('Threshold for', 'Порог')} {original.asset}
                </strong>{' '}
                <time dateTime={original.deadline}>{when(original.deadline, lang)}</time>
              </p>
              {original.comment && <p className="comment">{original.comment}</p>}
            </div>
            <div
              className={`values${original.cents.length > 9 ? ' wide-price' : ''}`}
              data-testid="amounts"
            >
              <div className="original-value">
                <span className="value-label">
                  {proof.originalMatches ? t('Original', 'Оригинал') : t('File', 'Из файла')}
                </span>
                <Value
                  cents={original.cents}
                  original={original.cents}
                  comparison={original.comparison}
                />
              </div>
              {proof.originalMatches && (
                <div className="local-value">
                  <span className="value-label">{t('Copy', 'Копия')}</span>
                  <Value cents={r.cents} original={original.cents} comparison={original.comparison} />
                </div>
              )}
            </div>
            <div className={invalid ? 'decision bad' : 'decision'} role="status" aria-atomic="true">
              {invalid ? <TriangleAlert size={18} aria-hidden /> : <Check size={18} aria-hidden />}
              <span>
                {altered && <strong className="delta">{delta} </strong>}
                {decision}
              </span>
            </div>
            <button
              type="button"
              className={`button experiment${altered ? '' : ' primary'}`}
              disabled={blocked}
              aria-disabled={busy || blocked}
              aria-busy={busy}
              onClick={change}
            >
              {busy ? <Spin /> : altered ? <RotateCcw size={18} /> : <PenLine size={18} />}
              {altered
                ? t('Restore original', 'Вернуть оригинал')
                : t('Change copy by 1 cent', 'Изменить копию на 1 цент')}
            </button>
            <ErrorLine>{message(error)}</ErrorLine>
          </div>
        </div>
      </div>
    </section>
  );
}

function Fact({ title, detail, ok }: { title: string; detail: string; ok: boolean | null }) {
  const { t } = useText();
  const Icon = ok === null ? Minus : ok ? Check : X;
  return (
    <div className={ok === null ? 'fact limited' : ok ? 'fact' : 'fact failed'}>
      <dt>
        <Icon
          size={16}
          aria-label={
            ok === null ? t('Limited', 'Ограничено') : ok ? t('Pass', 'Успех') : t('Fail', 'Ошибка')
          }
        />
        {title}
      </dt>
      <dd>{detail}</dd>
    </div>
  );
}

function Facts({ proof }: { proof: Proof }) {
  const { t } = useText();
  const { archive, result } = proof;
  const { entry, author, content, series, complete, onTime } = result;
  const live = archive.mode === 'live';
  const certainty = live && complete && entry;
  const timing =
    certainty && entry.timing !== 'uncertain' && entry.timing !== 'unconfirmed' ? onTime : null;
  return (
    <dl className="facts">
      <Fact
        title={t('Author signature', 'Подпись автора')}
        ok={author}
        detail={author ? t('Valid', 'Верна') : t('No match', 'Не подтверждена')}
      />
      <Fact
        title={t('Contents', 'Содержимое')}
        ok={content}
        detail={content ? t('Match', 'Совпадает') : t('Mismatch', 'Не совпадает')}
      />
      <Fact
        title={t('Block inclusion', 'Включение в блок')}
        ok={certainty ? !!entry.note.height : null}
        detail={
          certainty && entry.note.height ? `№ ${entry.note.height}` : t('Unconfirmed', 'Не проверено')
        }
      />
      <Fact
        title={t('Block time', 'Дата блока')}
        ok={timing}
        detail={
          timing === null
            ? t('Uncertain', 'Не установлена')
            : timing
              ? t('Before deadline', 'До срока')
              : t('Too late', 'После срока')
        }
      />
      <Fact
        title={t('Full series', 'Вся серия')}
        ok={archive.faults.length ? false : live && complete && author ? series : null}
        detail={
          archive.faults.length
            ? t('Check conflicts', 'Есть ошибки')
            : live && complete && series
              ? t('Through scan tip', 'До конца скана')
              : t('Needs live scan', 'Нужна сеть')
        }
      />
    </dl>
  );
}

function Technical({ proof }: { proof: Proof }) {
  const { t, lang } = useText();
  const { m, scan, archive, original, altered, r, result } = proof;
  const entry = result.entry;
  const note = entry?.note;
  return (
    <details className="technical">
      <summary>
        <Fingerprint size={18} />
        {t('Verification details and files', 'Подробности проверки и файлы')}
        <ChevronDown size={17} />
      </summary>
      <div>
        <Facts proof={proof} />
        <p>
          {t('Observation time', 'Срок прогноза')} · {when(original.deadline, lang)} ·{' '}
          {localTime(original.deadline, lang)}
        </p>
        <p>
          {t(
            'Author signature covers the header and its digest. The disclosure is hashed again locally.',
            'Подпись охватывает заголовок и отпечаток. Браузер заново вычисляет отпечаток раскрытых данных.',
          )}
        </p>
        <p>{t('Profile', 'Профиль')}</p>
        <CopyText label={t('profile fingerprint', 'отпечаток профиля')} value={m.profile} full />
        {entry && (
          <>
            <p>{t('Signed digest', 'Подписанный отпечаток')}</p>
            <CopyText label={t('signed digest', 'подписанный отпечаток')} value={entry.header.digest} />
          </>
        )}
        <p>{t('Recomputed', 'Вычисленный отпечаток')}</p>
        <CopyText label={t('recomputed digest', 'вычисленный отпечаток')} value={result.header.digest} />
        {archive.mode !== 'fixture' && (
          <>
            <p>
              {t('Source', 'Источник')} · {scan.tip.source} · {scan.from}–{scan.tip.height}
            </p>
            {note && (
              <>
                <p>
                  {t('Reported block', 'Блок по данным источника')} {note.height || '—'} · Ironwood #
                  {note.output} {note.time && when(utc(note.time), lang)}
                </p>
                {note.hash && <CopyText label={t('block hash', 'хеш блока')} value={note.hash} />}
                <CopyText label={t('transfer ID', 'идентификатор транзакции')} value={note.txid} />
              </>
            )}
            <p>
              {t(
                'One confirmation is used for this demo. A reorganization can change the result.',
                'Для демонстрации хватает одного подтверждения. Реорганизация сети может изменить результат.',
              )}
            </p>
          </>
        )}
        <div className="actions">
          <button type="button" className="link" onClick={() => download('pv-manifest.json', m)}>
            <Download size={16} />
            {t('Manifest', 'Манифест')}
          </button>
          <button
            type="button"
            className="link"
            onClick={() => download(`pv-reveal-${original.number}.json`, original)}
          >
            <Download size={16} />
            {t('Original disclosure', 'Исходное раскрытие')}
          </button>
          {altered && (
            <button
              type="button"
              className="link"
              onClick={() => download(`pv-changed-${r.number}.json`, r)}
            >
              <Download size={16} />
              {t('Edited copy', 'Изменённая копия')}
            </button>
          )}
        </div>
      </div>
    </details>
  );
}

export function ExportReceipt({ collection }: { collection: Collection }) {
  const { t } = useText();
  return (
    <div className="export-receipt">
      <button
        className="link"
        type="button"
        onClick={() => download('pv-receipt.json', publicReceipt(collection))}
      >
        <Download size={17} />
        {t('Save public receipt', 'Скачать открытую квитанцию')}
      </button>
      <p>
        {t(
          'Signed entries and reported block details only. The separate incoming key can read all incoming payments and memos, but cannot spend. Never share a personal key.',
          'В файле только подписанные записи и данные блоков. Отдельный входящий ключ открывает все входящие платежи и сообщения без права тратить. Берегите личный ключ.',
        )}
      </p>
    </div>
  );
}

export function Byline({ data, sample = false }: { data: Collection; sample?: boolean }) {
  const { t } = useText();
  const live = data.archive.mode === 'live';
  const practice = data.archive.mode === 'fixture';
  const source = live
    ? t('Independent scan · Zcash testnet', 'Независимое сканирование · Zcash testnet')
    : practice
      ? t('Saved on this device', 'Сохранено на этом устройстве')
      : t('Zcash testnet snapshot', 'Снимок Zcash testnet');
  return (
    <div className="byline" data-example={sample}>
      {sample ? (
        <span className="author">
          <b>{t('Beacon', 'Маяк')}</b>
        </span>
      ) : (
        <span className="author">
          {t('Profile', 'Профиль')} <b className="mono">{short(data.m.profile, 6)}</b>
        </span>
      )}
      <span className="edition">
        <FileCheck2 size={17} aria-hidden />
        {source}
      </span>
    </div>
  );
}

export function CheckScope({ data }: { data: Collection }) {
  const { t } = useText();
  const live = data.archive.mode === 'live';
  const practice = data.archive.mode === 'fixture';
  return (
    <div className="scope-line">
      <CircleHelp size={17} aria-hidden />
      <p>
        {live
          ? t(
              'Coverage through block ' +
                data.scan.tip.height +
                ' depends on this provider. The outcome is unknown.',
              'Полнота до блока ' +
                data.scan.tip.height +
                ' зависит от узла. Результат прогноза неизвестен.',
            )
          : practice
            ? t(
                'Local signatures only. No blockchain evidence.',
                'Только локальные подписи. Данных блокчейна нет.',
              )
            : t(
                'A snapshot cannot prove timing, freshness, full history or outcome.',
                'Снимок не доказывает время, актуальность, полноту и исход.',
              )}
      </p>
    </div>
  );
}

export function Reader({
  proof,
  compareRef,
  screen,
  change,
  reset,
  sample,
  error,
  busy,
}: {
  proof: Proof;
  compareRef?: Ref<HTMLButtonElement>;
  screen: Screen;
  change: () => void;
  reset: () => void;
  sample: boolean;
  error: string;
  busy: boolean;
}) {
  const { t, lang, message } = useText();
  const { go, now } = screen;
  const lesson = sample ? screen.destination.lesson : undefined;
  const { archive, original, result } = proof;
  const live = archive.mode === 'live';
  const practice = archive.mode === 'fixture';
  const rejected = !result.content || !result.series || (live && !result.verified);
  const details = (
    <>
      <Byline data={proof} sample={sample} />
      <CompareList
        compareRef={compareRef}
        lesson={lesson}
        onEdit={
          lesson && lesson.list !== 'ready'
            ? (list) => go({ page: 'read', lesson: { ...lesson, list } }, true)
            : undefined
        }
        archive={archive}
        now={now}
        sample={sample}
        scope={<CheckScope data={proof} />}
        rejectedNumber={!proof.originalMatches ? original.number : undefined}
        editedNumber={
          proof.altered && proof.originalMatches && !result.content ? original.number : undefined
        }
        disclosures={proof.originalMatches ? { [original.number]: original } : {}}
      >
        <Threshold proof={proof} sample={sample} change={change} busy={busy} error={error} />
      </CompareList>
      {sample && <NetworkCheck scan={proof.scan} now={now} offline={screen.offline} />}
      <Technical proof={proof} />
      <Zingo proof={proof} />
      <div className="reader-links">
        <button
          type="button"
          className="link guide-link"
          onClick={() => go({ page: 'guide', record: original.number, lesson })}
        >
          <Scale size={17} />
          {t('Verify independently', 'Как проверить самостоятельно')}
          <ArrowRight size={16} />
        </button>
        {sample && (
          <button type="button" className="link import-link" onClick={() => go({ page: 'verify' })}>
            {t('Check your own files', 'Проверить свои файлы')}
            <ArrowRight size={16} />
          </button>
        )}
      </div>
      {!practice && <ExportReceipt collection={proof} />}
    </>
  );
  return (
    <section className="proof reader">
      {lesson && (
        <div className="evidence-title">
          <button
            type="button"
            className="link back"
            onClick={() =>
              go({
                page: 'read',
                lesson:
                  lesson.list === 'ready' || lesson.list === 'files'
                    ? { ...example(), cent: lesson.cent }
                    : { ...lesson, sheet: 'example' },
              })
            }
          >
            <ArrowLeft size={17} aria-hidden />
            {t('Back to example', 'К примеру')}
          </button>
          <h1>{t('Evidence', 'Доказательства')}</h1>
        </div>
      )}
      {!sample && (
        <button type="button" className="link back" onClick={reset}>
          <ArrowLeft size={16} />
          {t('Check another record', 'Проверить другую запись')}
        </button>
      )}
      {!sample && (
        <img className="step-art" src={rejected ? '/art/oops.svg' : '/art/together.svg'} alt="" />
      )}
      {!sample && (
        <h1>
          {rejected
            ? t('Record mismatch.', 'Прогноз не совпал')
            : result.verified
              ? t('Record verified.', 'Запись проверена.')
              : t('Content matches.', 'Прогноз совпал')}
        </h1>
      )}
      {!sample && !live ? (
        <div className="personal-result">
          <Prediction r={proof.r} />
          <time dateTime={original.deadline}>{when(original.deadline, lang)}</time>
          <p>
            {rejected
              ? message(result.reason)
              : !practice
                ? t(
                    'The forecast matches the saved receipt. It can’t prove when it was recorded or whether the prediction came true.',
                    'Прогноз совпал с квитанцией. По ней нельзя подтвердить время записи или узнать, сбылся ли прогноз.',
                  )
                : t(
                    'The file matches your saved forecast. This check doesn’t compare it to the market price.',
                    'Файл совпадает с записью в журнале. Рыночную цену мы не проверяли.',
                  )}
          </p>
          <details>
            <summary>{t('Show evidence', 'Как мы проверили')}</summary>
            {details}
          </details>
        </div>
      ) : (
        details
      )}
    </section>
  );
}
