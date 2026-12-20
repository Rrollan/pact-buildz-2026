import { ArrowLeft, ArrowRight, BadgeCheck, FileJson, Library, RotateCcw } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { audit, type Scan } from '../core/archive.ts';
import {
  demand,
  info,
  type Manifest,
  manifest,
  nowSeconds,
  type Reveal,
  reveal,
} from '../core/format.ts';
import { CompareList } from './CompareList.tsx';
import { readFile, readSnapshot, when } from './client.ts';
import { readExample } from './example.ts';
import { useText } from './language.ts';
import type { Screen } from './model.ts';
import { Publication } from './Publication.tsx';
import { CopyText, ErrorLine, FilePick, Prediction, Spin } from './pieces.tsx';
import { Byline, CheckScope, ExportReceipt, Reader } from './Reader.tsx';
import { type Collection, flipCent, inspect, type Proof, sameEvidence } from './receipt.ts';

type Field = 'profile' | 'opening' | 'snapshot';
export function Verify({
  sample,
  onProfile,
  ...screen
}: Screen & { sample: () => void; onProfile: (m?: Manifest) => void }) {
  const { session, refresh, remember, destination, now } = screen;
  const { lang, t, message } = useText();
  const example = destination.page === 'read';
  const lesson = destination.lesson;
  const [m, chooseProfile] = useState<Manifest>(session.manifest);
  const [r, chooseFile] = useState<Reveal | undefined>(destination.opening);
  const [savedScan, setSavedScan] = useState<Scan>();
  const [proof, setProof] = useState<Proof>();
  const [collection, showSeries] = useState<Collection>();
  const [error, report] = useState('');
  const [fields, errors] = useState<Partial<Record<Field, string>>>({});
  const [busy, setBusy] = useState(false);
  const retryTarget = useRef<HTMLButtonElement>(null);
  const restoreRetryFocus = useRef(false);
  // On a manual retry the old button disappears. Its replacement is either
  // Retry again or the primary action on the validated page.
  useLayoutEffect(() => {
    if (busy || !restoreRetryFocus.current) return;
    restoreRetryFocus.current = false;
    if (document.activeElement === document.body) retryTarget.current?.focus();
  }, [busy]);
  const guard = useRef(false);
  const reads = useRef<Record<Field, number>>({ profile: 0, opening: 0, snapshot: 0 });
  const [pending, setPending] = useState<Partial<Record<Field, boolean>>>({});
  const reading = Object.values(pending).some(Boolean);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [invalidated, invalidate] = useState(false);
  const outdated =
    proof?.archive.mode === 'live' &&
    (screen.offline ||
      !!session.warning ||
      !session.archive.complete ||
      session.manifest.profile !== proof.m.profile ||
      (proof.result.series && session.archive.faults.length > 0) ||
      !session.scan ||
      session.scan.tip.height < proof.scan.tip.height ||
      (session.scan.tip.height === proof.scan.tip.height &&
        session.scan.tip.hash !== proof.scan.tip.hash) ||
      (proof.scan !== session.scan && !sameEvidence(proof, session.manifest, session.archive)));
  // Once withdrawn a receipt cannot silently reappear after a reconnect.
  useEffect(() => {
    if (outdated) invalidate(true);
  }, [outdated]);
  // A calculation belongs only to the committed view in which it began.
  // A new list, navigation or withdrawn evidence supersedes its result.
  const view = useRef({ lesson, proof, outdated, invalidated });
  useLayoutEffect(() => {
    view.current = { lesson, proof, outdated, invalidated };
  }, [lesson, proof, outdated, invalidated]);
  const displayed =
    invalidated || outdated
      ? session.manifest
      : (proof?.m ?? collection?.m ?? (example ? undefined : m));
  useLayoutEffect(() => {
    onProfile(displayed);
    return () => onProfile(undefined);
  }, [onProfile, displayed]);
  const initial = useRef(false);
  const practice = session.mode === 'fixture';
  const fromSnapshot = practice && m.network === 'testnet';
  const differentInbox = !fromSnapshot && m.profile !== session.manifest.profile;
  const incompatible = r && (r.network !== m.network || r.profile !== m.profile);
  const wrongScan =
    savedScan &&
    (m.address !== savedScan.receiver.address ||
      m.viewKeyFingerprint !== savedScan.receiver.viewKeyFingerprint);
  const fieldError = (field: Field, value: string) => errors((prev) => ({ ...prev, [field]: value }));
  function cancel(field: Field) {
    reads.current[field]++;
    setPending((state) => ({ ...state, [field]: false }));
  }
  const cancelButton = (field: Field) =>
    pending[field] && (
      <button className="link" type="button" onClick={() => cancel(field)}>
        <Spin />
        {t('Cancel reading', 'Отменить чтение')}
      </button>
    );
  async function select(field: Field, file: File) {
    if (guard.current) return;
    // Imports in different slots are independent. A cancelled or superseded
    // read must not install either an old value or an old error.
    const id = ++reads.current[field];
    const current = () => mounted.current && id === reads.current[field];
    setPending((state) => ({ ...state, [field]: true }));
    report('');
    fieldError(field, '');
    if (field === 'opening') chooseFile(undefined);
    if (field === 'snapshot') setSavedScan(undefined);
    try {
      if (field === 'snapshot') {
        const json = (await readSnapshot(file)) as Scan;
        demand(
          json?.tip && json.receiver && Array.isArray(json.notes),
          'Choose a scan snapshot from a testnet receipt.',
        );
        if (!current()) return;
        await audit(m, json, 'replay', nowSeconds());
        if (current()) setSavedScan(json);
      } else {
        const json = await readFile(file);
        if (!current()) return;
        if (field === 'profile') {
          const checked = await manifest(json);
          if (current()) chooseProfile(checked);
        } else chooseFile(reveal(json));
      }
    } catch (e) {
      if (current()) fieldError(field, info(e));
    } finally {
      if (current()) setPending((state) => ({ ...state, [field]: false }));
    }
  }
  const check = async (seriesOnly = false) => {
    if (guard.current || reading) return;
    guard.current = true;
    setBusy(true);
    report('');
    try {
      if (example) {
        demand(practice, 'Examples are isolated from live scans.');
        const checked = await readExample(!!lesson?.cent);
        if (mounted.current) setProof(checked);
        return;
      }
      const opening = r;
      let data: Collection;
      if (fromSnapshot) {
        demand(savedScan, 'Choose a scan snapshot from a testnet receipt.');
        data = { m, scan: savedScan, archive: await audit(m, savedScan, 'replay', nowSeconds()) };
      } else {
        demand(
          m.profile === session.manifest.profile,
          'This profile differs from the configured inbox. Check the fingerprint or use a matching watch-only reader.',
        );
        const fresh = await refresh(true);
        demand(!fresh.warning && fresh.scan, 'No fresh scan. Check the network and try again.');
        demand(fresh.manifest.profile === m.profile, 'Profile changed between scans.');
        data = { m, archive: fresh.archive, scan: fresh.scan };
      }
      if (seriesOnly) showSeries(data);
      else {
        demand(
          opening && opening.profile === data.m.profile && opening.network === data.m.network,
          'Wrong profile or network for this disclosure.',
        );
        const checked = await inspect(data, opening);
        if (!mounted.current) return;
        if (checked.result.verified && checked.result.entry?.note.hash)
          remember?.(opening, checked.result.entry.note.hash);
        setProof(checked);
      }
      if (mounted.current) window.scrollTo(0, 0);
    } catch (e) {
      report(info(e));
    } finally {
      guard.current = false;
      setBusy(false);
    }
  };
  useEffect(() => {
    if (!initial.current && (example || destination.opening)) {
      initial.current = true;
      void check();
    }
  });
  async function change() {
    if (!proof || guard.current) return;
    guard.current = true;
    setBusy(true);
    const started = view.current;
    const current = () => mounted.current && view.current === started;
    try {
      const changed = await flipCent(proof);
      if (!current()) return;
      if (example && lesson) {
        demand(
          changed.result.series && changed.result.author && changed.result.content !== changed.altered,
          'Could not read the example data.',
        );
        // Manual evidence checks reset on Back and reload. Only the guided lesson
        // preserves experiments in the URL.
        if (lesson.list !== 'ready')
          screen.go({ page: 'read', lesson: { ...lesson, cent: changed.altered } }, true);
      }
      setProof(changed);
      report('');
    } catch (e) {
      if (current()) {
        setProof(undefined);
        report(example ? 'Could not read the example data.' : info(e));
      }
    } finally {
      guard.current = false;
      setBusy(false);
    }
  }
  const reset = () => {
    if (outdated || invalidated) {
      if (m.profile !== session.manifest.profile) chooseFile(undefined);
      chooseProfile(session.manifest);
      invalidate(false);
    }
    setProof(undefined);
    showSeries(undefined);
    report('');
  };
  if (outdated || invalidated) {
    return (
      <section className="proof">
        <h1>{t('Check the chain again.', 'Снова проверьте сеть.')}</h1>
        <ErrorLine>
          {t(
            'The connection or the evidence changed. The previous receipt is out of date.',
            'Изменились связь или данные сети. Квитанция устарела.',
          )}
        </ErrorLine>
        <button className="button" type="button" onClick={reset}>
          {t('Review inputs', 'Сверить файлы')}
        </button>
      </section>
    );
  }
  if (proof && example && lesson?.sheet !== 'receipt')
    return (
      <Publication
        screen={screen}
        change={change}
        busy={busy}
        error={error}
        proof={proof}
        checkRef={retryTarget}
      />
    );
  if (proof)
    return (
      <Reader
        proof={proof}
        compareRef={example ? retryTarget : undefined}
        screen={screen}
        change={change}
        busy={busy}
        reset={() => {
          chooseFile(undefined);
          reset();
        }}
        error={error}
        sample={example}
      />
    );
  if (example)
    return (
      <section className="startup sample-status">
        {error && <img alt="" width="118" src="/art/oops.svg" />}
        {error ? (
          <>
            <div role="alert">
              <h1>{message(error)}</h1>
            </div>
            <button
              ref={retryTarget}
              type="button"
              className="button primary"
              onClick={(event) => {
                restoreRetryFocus.current = document.activeElement === event.currentTarget;
                void check();
              }}
            >
              <RotateCcw size={17} aria-hidden="true" />
              {t('Retry', 'Повторить')}
            </button>
          </>
        ) : (
          <p role="status">
            <Spin />
            {t('Reading signed files…', 'Проверяем подписи…')}
          </p>
        )}
        <button type="button" className="link" onClick={() => screen.go({ page: 'seal' })}>
          {t('Create a forecast', 'Создать прогноз')}
        </button>
        <button type="button" className="link" onClick={() => screen.go({ page: 'verify' })}>
          {t('Check a file', 'Проверить файл')}
        </button>
      </section>
    );
  if (collection)
    return (
      <div className="browse-series">
        <button type="button" className="link back" onClick={reset}>
          <ArrowLeft size={16} />
          {t('Review inputs', 'Сверить файлы')}
        </button>
        <Byline data={collection} />
        <h1>{t('Public records', 'Открытые записи')}</h1>
        <CompareList archive={collection.archive} now={now} scope={<CheckScope data={collection} />} />
        <ExportReceipt collection={collection} />
      </div>
    );
  const canRead =
    !differentInbox &&
    !reading &&
    !busy &&
    !fields.profile &&
    (!fromSnapshot || (savedScan && !wrongScan && !fields.snapshot));
  const profileTitle = differentInbox
    ? t('Different inbox', 'Другой профиль')
    : t('Zcash testnet profile', 'Профиль Zcash testnet');
  const needsScan = fromSnapshot && (!savedScan || wrongScan || !!fields.snapshot);
  const needsFile = !r || !!incompatible;
  const chooseSource = practice && !differentInbox && !fromSnapshot && !r;
  const identity = (
    <CopyText key={m.profile} value={m.profile} label={t('profile fingerprint', 'отпечаток профиля')} />
  );
  const pickProfile = (
    <>
      {' '}
      <FilePick
        text={t('Open author profile', 'Открыть профиль автора')}
        disabled={busy}
        onPick={(f) => select('profile', f)}
        variant={differentInbox || fields.profile ? 'primary' : ''}
      />
      {cancelButton('profile')}
      <ErrorLine>
        {message(
          fields.profile ||
            (differentInbox
              ? 'This profile differs from the configured inbox. Check the fingerprint or use a matching watch-only reader.'
              : ''),
        )}
      </ErrorLine>
      {(fields.profile || m.profile !== session.manifest.profile) && (
        <button
          type="button"
          disabled={busy}
          className="link switch-profile"
          onClick={() => {
            cancel('profile');
            cancel('snapshot');
            chooseProfile(session.manifest);
            fieldError('profile', '');
            report('');
          }}
        >
          {t('Use configured manifest', 'Вернуться к своим прогнозам')}
        </button>
      )}
    </>
  );
  return (
    <div className="import-page page-grid">
      <section>
        <img className="search-art" alt="" src="/art/check-post.svg" width="300" height="200" />
        <h1>{t('Check a forecast', 'Проверить прогноз')}</h1>
        <p className="lead">
          {practice && r && !fromSnapshot && !incompatible
            ? t('Check this copy against your ledger.', 'Сравните открытую копию с записью в журнале.')
            : fromSnapshot
              ? t(
                  'Confirm the profile fingerprint with the author. Then open the saved receipt and forecast.',
                  'Сверьте отпечаток профиля с автором. Затем откройте квитанцию и прогноз.',
                )
              : practice
                ? t(
                    'Ask the author for their public files, or open a forecast you’ve revealed here.',
                    'Для своего прогноза нужна открытая копия из журнала. Для чужого начните с профиля автора.',
                  )
                : t(
                    'Check the author’s disclosure against a new scan of this inbox.',
                    'Сверьте раскрытый прогноз с новым сканированием этого профиля.',
                  )}
        </p>
        <div className="file-set" data-choose={practice && !differentInbox}>
          <div
            hidden={
              practice &&
              !fromSnapshot &&
              !!r &&
              !incompatible &&
              !fields.profile &&
              !differentInbox &&
              !pending.profile
            }
          >
            {fromSnapshot ? (
              <details className="chosen">
                <summary>
                  {t('Check or change the author’s profile', 'Сверить или сменить профиль')}
                </summary>
                {identity}
                {pickProfile}
              </details>
            ) : (
              <>
                {(!practice || differentInbox) && (
                  <div className="chosen">
                    <b>{profileTitle}</b>
                    {identity}
                  </div>
                )}
                {pickProfile}
              </>
            )}
          </div>
          {fromSnapshot && (
            <div>
              <FilePick
                text={
                  savedScan
                    ? t('Snapshot loaded', 'Квитанция загружена')
                    : t('Import snapshot', 'Открыть квитанцию')
                }
                variant={needsScan && !fields.profile ? 'primary' : ''}
                loaded={!!savedScan && !wrongScan}
                disabled={busy}
                onPick={(f) => select('snapshot', f)}
              />
              {cancelButton('snapshot')}
              <ErrorLine>
                {message(fields.snapshot || (wrongScan ? 'Wrong incoming key or receiver.' : ''))}
              </ErrorLine>
            </div>
          )}
          <div>
            {r && !incompatible && (
              <div className="file-overview">
                <Prediction r={r} />
                <time dateTime={r.deadline}>{when(r.deadline, lang)}</time>
              </div>
            )}
            <FilePick
              text={
                r
                  ? t('File loaded', 'Прогноз загружен')
                  : t('Open forecast file', chooseSource ? 'Открыть свой прогноз' : 'Открыть прогноз')
              }
              variant={needsFile && !needsScan && !differentInbox && !fields.profile ? 'primary' : ''}
              disabled={busy}
              loaded={!!r && !incompatible}
              icon={<FileJson size={18} />}
              onPick={(f) => select('opening', f)}
            />
            {cancelButton('opening')}
            <ErrorLine>
              {message(
                fields.opening || (incompatible ? 'Wrong profile or network for this disclosure.' : ''),
              )}
            </ErrorLine>
          </div>
        </div>
        <ErrorLine>{message(error)}</ErrorLine>
        {(!practice || (!needsFile && !needsScan && !fields.profile && !differentInbox)) && (
          <button
            type="button"
            className={needsFile || !canRead ? 'button main-cta' : 'button primary main-cta'}
            disabled={needsFile || !canRead}
            onClick={() => check()}
          >
            {busy ? <Spin /> : <BadgeCheck size={19} aria-hidden />}
            {busy
              ? t('Checking…', 'Проверка…')
              : fromSnapshot
                ? t('Check saved files', 'Проверить файлы')
                : practice
                  ? t('Check forecast', 'Проверить прогноз')
                  : t('Run independent scan', 'Проверить в сети')}
            <ArrowRight size={18} aria-hidden />
          </button>
        )}
        {fromSnapshot && canRead && !r && (
          <button type="button" className="link browse" disabled={!canRead} onClick={() => check(true)}>
            <Library size={18} aria-hidden />
            {t('Browse snapshot without disclosures', 'Посмотреть список без прогноза')}
          </button>
        )}
        {chooseSource && (
          <button type="button" className="link sample" onClick={sample}>
            {t('Check example', 'Проверить пример')}
            <ArrowRight size={16} aria-hidden />
          </button>
        )}
      </section>
      <aside className="verification-aside">
        <img className="search-art" alt="" src="/art/check-post.svg" width="300" height="200" />
        <details>
          <summary>{t('Which files do I need?', 'Какие файлы нужны?')}</summary>
          <p>
            {t(
              'For your own forecast, use the public copy from your ledger. Keep the private recovery file to yourself.',
              'Для своего прогноза скачайте открытую копию из журнала. Личный файл оставьте у себя.',
            )}
          </p>
          <p>
            {t(
              'Ask another author for their public profile, saved receipt and disclosure. Confirm the fingerprint with them through a separate trusted channel.',
              'Попросите у автора профиль, квитанцию и открытый прогноз. Сверьте отпечаток профиля с автором по другому каналу связи.',
            )}
          </p>
        </details>
        <details>
          <summary>{t('What can I check offline?', 'Что покажет проверка?')}</summary>
          <p>
            {practice
              ? t(
                  'A saved receipt contains a snapshot of signed records. It can’t establish current coverage or prove when a block was mined. A fresh check needs a local scanner and an incoming viewing key.',
                  'По квитанции видно, меняли ли цену. Чтобы подтвердить время записи, нужно заново проверить сеть.',
                )
              : t(
                  'This scan depends on the selected provider. Reloading a watch-only tab clears checked disclosures.',
                  'Проверка зависит от выбранного узла. В режиме чтения вкладка забывает раскрытия после перезагрузки.',
                )}
          </p>
          <button className="link" type="button" onClick={() => screen.go({ page: 'guide' })}>
            {t('Open the CLI guide', 'Проверить без сайта')}
            <ArrowRight size={16} aria-hidden />
          </button>
        </details>
      </aside>
    </div>
  );
}
