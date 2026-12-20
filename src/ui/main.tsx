import {
  BookOpen,
  CircleHelp,
  Feather,
  FileCheck2,
  House,
  KeyRound,
  Menu,
  RefreshCw,
  ShieldCheck,
  UserRound,
  WifiOff,
} from 'lucide-react';
import { type MouseEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { FRESH_SECONDS, info, type Manifest, nowSeconds, type Reveal } from '../core/format.ts';
import { rows, type Session } from '../core/session.ts';
import { load } from './client.ts';
import { Guide } from './Guide.tsx';
import { Ledger } from './Ledger.tsx';
import { initialLanguage, type Language, Locale, useText } from './language.ts';
import { type Destination, example, fromHash, routeFor, type Screen } from './model.ts';
import { Explainer, Modal, Profile, Spin } from './pieces.tsx';
import { Seal } from './Seal.tsx';
import { Verify } from './Verify.tsx';
import './styles.css';

function Brand() {
  return (
    <>
      <img width="30" height="24" src="/mark.svg" alt="" />
      <img className="wordmark" width="103" height="39" src="/art/pact.svg" alt="" />
    </>
  );
}

function Application() {
  const [lang, setLang] = useState(initialLanguage);
  const switchTo = (value: Language) => {
    setLang(value);
    try {
      localStorage.setItem('pv-language', value);
    } catch {
      /* Current tab only. */
    }
  };
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  return (
    <Locale.Provider value={lang}>
      <App switchTo={switchTo} />
    </Locale.Provider>
  );
}
function App({ switchTo }: { switchTo: (value: Language) => void }) {
  const { ru, t, message } = useText();
  const pages = [
    { page: 'read', label: t('Home', 'Главная'), Icon: House },
    { page: 'seal', label: t('Create', 'Создать'), Icon: Feather },
    { page: 'ledger', label: t('Ledger', 'Журнал'), Icon: BookOpen },
    { page: 'verify', label: t('Verify', 'Проверить'), Icon: FileCheck2 },
  ] as const;
  const [destination, setPage] = useState<Destination>(() => fromHash(location.hash));
  const [modal, show] = useState<'menu' | 'profile' | 'help' | null>(null);
  // Pointer clicks on WebKit need not focus a button. Give the dialog a
  // real opener before mounting so Escape also works after using the menu.
  const openPanel = (next: NonNullable<typeof modal>) => (event: MouseEvent<HTMLButtonElement>) => {
    if (!modal) event.currentTarget.focus({ preventScroll: true });
    show(next);
  };
  const [snapshot, update] = useState<Session>();
  const [documentProfile, setDocumentProfile] = useState<Manifest>();
  // Watch-only disclosures exist only in this tab and are tied to the checked block.
  const [files, setFiles] = useState<Record<string, { opening: Reveal; inclusion: string }>>({});
  const remember = useCallback((opening: Reveal, inclusion: string) => {
    setFiles((current) => ({ ...current, [opening.number]: { opening, inclusion } }));
  }, []);
  const [now, tick] = useState(nowSeconds);
  const [offline, report] = useState('');
  const [revision, next] = useState(0);
  const seen = useRef(0);
  const main = useRef<HTMLElement>(null);
  const refresh = useCallback(async (force = false) => {
    const serial = ++seen.current;
    try {
      const fresh = await load(force);
      if (serial !== seen.current) throw new Error('Newer check in progress. Review the latest result.');
      update(fresh);
      report('');
      return fresh;
    } catch (e) {
      if (serial === seen.current) report(info(e));
      throw e;
    }
  }, []);
  // A cached result must age out even when a refresh is stuck in flight.
  const stale =
    snapshot?.archive.complete &&
    snapshot.scan &&
    Math.abs(now - snapshot.scan.tip.time) > FRESH_SECONDS;
  const data = stale
    ? {
        ...snapshot,
        warning: 'Incomplete scan, stale tip or wrong source.',
        archive: { ...snapshot.archive, complete: false },
      }
    : snapshot;
  const syncing = !!data?.pending.length;
  const watch = data?.mode === 'watch';
  const practice = data?.mode === 'fixture';
  const active =
    watch && (destination.page === 'seal' || destination.page === 'read')
      ? 'ledger'
      : !practice && destination.page === 'read'
        ? 'seal'
        : destination.page;
  const placeFocus = useRef(false);
  useLayoutEffect(() => {
    if (!placeFocus.current) return;
    placeFocus.current = false;
    main.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  });
  function go(to: Destination, inPlace = false) {
    show(null);
    const hash = routeFor(to);
    if (location.hash !== hash) history.pushState(null, '', hash);
    const continuing =
      active === 'read' &&
      to.page === 'read' &&
      !!to.lesson &&
      (inPlace || destination.lesson?.sheet !== 'receipt');
    placeFocus.current = !inPlace;
    setPage(to);
    if (!continuing) next((x) => x + 1);
  }
  useEffect(() => {
    const onHistory = () => {
      show(null);
      placeFocus.current = true;
      setPage(fromHash(location.hash));
      next((x) => x + 1);
    };
    const onOffline = () => {
      // A delayed read that began before disconnection must not clear this warning.
      seen.current++;
      report('Connection lost. No live status or payments until you reconnect.');
    };
    const reconnect = () => {
      void refresh().catch(() => undefined);
    };
    reconnect();
    window.addEventListener('popstate', onHistory);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', reconnect);
    const ticker = setInterval(() => tick(nowSeconds()), 1000);
    return () => {
      clearInterval(ticker);
      window.removeEventListener('popstate', onHistory);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', reconnect);
    };
  }, [refresh]);
  useEffect(() => {
    if (!snapshot || practice) return;
    const timer = setTimeout(
      () => {
        void refresh().catch(() => undefined);
      },
      syncing ? 10000 : 60000,
    );
    return () => clearTimeout(timer);
  }, [snapshot, syncing, practice, refresh]);

  const title =
    pages.find((p) => p.page === active)?.label ?? t('Independent check', 'Проверить без сайта');
  useEffect(() => {
    document.title = `${title} · PredictionVault`;
  }, [title]);
  if (!data)
    return (
      <div className="startup">
        <div className="brand" role="img" aria-label="pact · PredictionVault">
          <Brand />
        </div>
        {offline ? (
          <>
            <p>{message(offline)}</p>
            <button
              type="button"
              className="button"
              onClick={() => {
                report('');
                void refresh().catch(() => undefined);
              }}
            >
              {t('Try again', 'Повторить')}
            </button>
          </>
        ) : (
          <p role="status">
            <Spin />
            {t('Opening the local ledger…', 'Открываем локальный журнал…')}
          </p>
        )}
      </div>
    );
  const verified: Record<string, Reveal> = {};
  if (watch && !offline && !data.warning && data.archive.complete && !data.archive.faults.length) {
    for (const entry of data.archive.entries) {
      const file = files[entry.header.number];
      if (file?.opening.profile === data.manifest.profile && file.inclusion === entry.note.hash) {
        verified[entry.header.number] = file.opening;
      }
    }
  }
  const screen: Screen = {
    session: watch ? { ...data, disclosures: verified } : data,
    now,
    go,
    destination: { ...destination, page: active },
    refresh,
    offline: !!offline,
    ...(watch ? { remember, forget: () => setFiles({}) } : {}),
  };
  const currentProfile = documentProfile ?? data.manifest;
  const count = rows(data).length;
  const sample = () => go({ page: 'read', lesson: example() });
  const shortPage = active === 'read' && destination.lesson?.sheet !== 'receipt';
  const labelFor = (page: string, label: string) =>
    shortPage && page === 'ledger'
      ? t('My forecasts', 'Мои прогнозы')
      : shortPage && page === 'verify'
        ? t('Check a file', 'Проверить файл')
        : label;
  const navigation = (
    <nav aria-label={t('Main', 'Навигация')}>
      {pages.map(({ page, label, Icon }) =>
        (watch && page === 'seal') ||
        (!practice && page === 'read') ||
        (shortPage && modal !== 'menu' && (page === 'seal' || page === 'read')) ? null : (
          <button
            type="button"
            key={page}
            aria-current={
              active === page && !(page === 'read' && destination.lesson) ? 'page' : undefined
            }
            onClick={() => go({ page })}
          >
            {modal === 'menu' && <Icon size={18} aria-hidden />}
            {labelFor(page, label)}
            {page === 'ledger' && !shortPage && count > 0 ? (
              <span className="nav-count">{count}</span>
            ) : null}
          </button>
        ),
      )}
    </nav>
  );
  return (
    <>
      <button type="button" className="skip" onClick={() => main.current?.focus()}>
        {t('Skip to content', 'К содержанию')}
      </button>
      <header className={shortPage ? 'topbar welcome' : 'topbar'}>
        <div className="wrap top-inner">
          <button
            type="button"
            className="brand"
            aria-label={t('pact · PredictionVault home', 'pact · PredictionVault, главная')}
            onClick={() => go({ page: practice ? 'read' : watch ? 'ledger' : 'seal' })}
          >
            <Brand />
          </button>
          {modal !== 'menu' && navigation}
          <div className="controls">
            <button
              type="button"
              className="lang"
              onClick={() => switchTo(ru ? 'en' : 'ru')}
              aria-label={ru ? 'EN · Switch to English' : 'RU · Переключить на русский'}
            >
              {ru ? 'EN' : 'RU'}
            </button>
            {!shortPage && (
              <button
                type="button"
                className="icon network"
                aria-label={t('Profile and network', 'Профиль и сеть')}
                onClick={openPanel('profile')}
              >
                <UserRound size={20} aria-hidden />
              </button>
            )}
            <button
              type="button"
              className={shortPage ? 'intro-help help' : 'icon help'}
              aria-label={t('How it works', 'Как это работает')}
              onClick={openPanel('help')}
            >
              {shortPage ? t('How it works', 'Как это работает') : <CircleHelp size={20} aria-hidden />}
            </button>
            <button
              type="button"
              className="icon menu"
              aria-label={t('Menu', 'Меню')}
              onClick={openPanel('menu')}
            >
              <Menu size={22} />
            </button>
          </div>
        </div>
      </header>
      <main
        className={shortPage ? 'wrap showcase' : 'wrap workspace'}
        ref={main}
        tabIndex={-1}
        id="main"
      >
        {(offline || data.warning) && (
          <div role="alert" className="notice danger banner">
            <WifiOff size={19} />
            <span>{message(offline || data.warning || '')}</span>
            <button
              className="link"
              type="button"
              onClick={() => void refresh(true).catch(() => undefined)}
            >
              <RefreshCw size={15} />
              {t('Retry', 'Повторить')}
            </button>
          </div>
        )}
        {!watch && <Seal {...screen} />}
        {active === 'ledger' && <Ledger key={revision} {...screen} />}
        {(active === 'read' || active === 'verify') && (
          <Verify
            key={`${active}-${revision}`}
            {...screen}
            sample={sample}
            onProfile={setDocumentProfile}
          />
        )}
        {active === 'guide' && <Guide {...screen} />}
      </main>
      {!shortPage && !practice && (
        <footer className="wrap foot">
          <button type="button" className="link" onClick={openPanel('profile')}>
            <KeyRound size={16} />
            {t('Profile', 'Профиль')}
          </button>
          <span className="footnote">
            <ShieldCheck size={17} />
            {watch
              ? t('Read-only · Zcash testnet', 'Только чтение · Zcash testnet')
              : t('Zcash testnet · TAZ only', 'Zcash testnet · только TAZ')}
          </span>
          <button
            type="button"
            className="link"
            onClick={() => go({ page: 'guide', lesson: destination.lesson })}
          >
            {t('Independent check', 'Проверить без сайта')}
          </button>
        </footer>
      )}
      {modal && (
        <Modal
          key={modal}
          title={
            modal === 'profile'
              ? t('Profile details and files', 'Профиль')
              : modal === 'menu'
                ? t('Menu', 'Меню')
                : t('How it works', 'Как это работает')
          }
          close={() => show(null)}
        >
          {modal === 'profile' ? (
            <Profile key={currentProfile.profile} m={currentProfile} />
          ) : modal === 'menu' ? (
            <div className="nav-menu">
              {navigation}
              {shortPage && (
                <button className="link" type="button" onClick={openPanel('profile')}>
                  <UserRound size={18} aria-hidden />
                  {t('Profile and network', 'Профиль и сеть')}
                </button>
              )}
              <button
                className="link"
                type="button"
                onClick={() => go({ page: 'guide', lesson: destination.lesson })}
              >
                <ShieldCheck size={18} aria-hidden />
                {t('Independent check', 'Проверить без сайта')}
              </button>
              <button className="link" type="button" onClick={openPanel('help')}>
                <CircleHelp size={18} aria-hidden />
                {t('How it works', 'Как это работает')}
              </button>
            </div>
          ) : (
            <Explainer sample={sample} practice={practice} />
          )}
        </Modal>
      )}
    </>
  );
}
const root = document.getElementById('root');
if (root) createRoot(root).render(<Application />);
