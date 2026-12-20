import {
  ArrowDownToLine,
  ArrowUpRight,
  Check,
  ChevronDown,
  Copy,
  FileCheck2,
  Fingerprint,
  LoaderCircle,
  LockKeyhole,
  Upload,
  X,
} from 'lucide-react';
import { type ReactNode, type Ref, useId, useLayoutEffect, useRef, useState } from 'react';
import { type Header, info, type Manifest, manifest, type Reveal } from '../core/format.ts';
import { download, localTime, readFile, short, when } from './client.ts';
import { amount, useText } from './language.ts';
import { Story } from './Story.tsx';

// Compare from the cents column, including carries into a new leading digit.
// Separators belong to the locale and must never appear as edited digits.
export function PriceDigits({ cents, original }: { cents: string; original: string }) {
  const { lang } = useText();
  const display = amount(cents, lang);
  const baseline = amount(original, lang);
  return (
    <span>
      {Array.from(display, (glyph, index) => {
        const place = display.length - index;
        const changed = /[0-9]/.test(glyph) && glyph !== baseline.at(-place);
        return (
          <span key={place} className={changed ? 'digit changed' : 'digit'}>
            {glyph}
          </span>
        );
      })}
    </span>
  );
}

export function ErrorLine({ children }: { children: ReactNode }) {
  const { message } = useText();
  return children ? (
    <div className="notice danger" role="alert">
      <img src="/art/oops.svg" width="40" alt="" />
      <span>{typeof children === 'string' ? message(children) : children}</span>
    </div>
  ) : null;
}
export function Spin() {
  return <LoaderCircle className="spin" size={18} aria-hidden="true" />;
}
export function CopyText({
  value,
  label,
  full = false,
}: {
  value: string;
  label: string;
  full?: boolean;
}) {
  const { t } = useText();
  const [state, set] = useState<'ready' | 'copied' | 'manual'>('ready');
  const [expanded, expand] = useState(full);
  return (
    <div className="copybox">
      <button
        type="button"
        className="mono hash"
        title={t('Show full ', 'Показать полностью · ') + label}
        aria-expanded={expanded}
        onClick={() => expand(!expanded)}
      >
        {expanded ? value : short(value)}
        <ChevronDown size={13} />
      </button>
      <button
        type="button"
        aria-label={t('Copy ', 'Скопировать · ') + label}
        title={t('Copy ', 'Скопировать · ') + label}
        className="icon"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            set('copied');
            setTimeout(() => set('ready'), 2000);
          } catch {
            expand(true);
            set('manual');
          }
        }}
      >
        {state === 'copied' ? <Check size={17} /> : <Copy size={16} />}
      </button>
      <span className={state === 'ready' ? 'sr-only' : 'copy-note'} role="status">
        {state === 'copied'
          ? t('Copied', 'Скопировано')
          : state === 'manual'
            ? t('Select text to copy', 'Выделите текст для копирования')
            : ''}
      </span>
    </div>
  );
}

export function FilePick({
  text,
  onPick,
  buttonRef,
  loaded = false,
  disabled = false,
  variant = '',
  icon,
}: {
  text: string;
  onPick: (file: File) => void;
  buttonRef?: Ref<HTMLButtonElement>;
  loaded?: boolean;
  disabled?: boolean;
  variant?: string;
  icon?: ReactNode;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div className="file-picker">
      <input
        aria-label={text}
        type="file"
        accept=".json,application/json"
        hidden
        ref={ref}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onPick(file);
          e.currentTarget.value = '';
        }}
      />
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        className={`button ${variant}${loaded ? ' loaded' : ''}`}
        onClick={() => ref.current?.click()}
      >
        {loaded ? <FileCheck2 size={18} /> : (icon ?? <Upload size={18} />)}
        {text}
      </button>
    </div>
  );
}

export function Modal({
  title,
  children,
  close,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  wide?: boolean;
}) {
  const { t } = useText();
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useLayoutEffect(() => {
    const el = ref.current;
    const trigger = document.activeElement;
    el?.showModal();
    el?.querySelector<HTMLButtonElement>('.modal-head button')?.focus({ preventScroll: true });
    return () => {
      el?.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      className={wide ? 'wide' : ''}
      aria-labelledby={id}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <header className="modal-head">
        <h2 id={id}>{title}</h2>
        <button
          className="icon"
          type="button"
          onClick={close}
          aria-label={t('Close dialog', 'Закрыть окно')}
        >
          <X size={21} />
        </button>
      </header>
      {children}
    </dialog>
  );
}
export function Price({ r, reference }: { r: Reveal; reference?: Reveal }) {
  const { lang, ru } = useText();
  return (
    <span className="dollars">
      {!ru && '$'}
      {reference ? (
        <PriceDigits cents={r.cents} original={reference.cents} />
      ) : (
        amount(r.cents, lang).replace(/[.,]00$/, '')
      )}
      {ru && ' $'}
    </span>
  );
}

export function Prediction({ r, mark = false }: { r: Reveal; mark?: boolean }) {
  const { lang } = useText();
  return (
    <span className="statement">
      <b>{r.asset}</b> {r.comparison === 'gte' ? '≥' : '<'}{' '}
      <span className={mark ? 'marked' : ''}>{amount(r.cents, lang)}</span> USD
    </span>
  );
}
export function Dates({ date }: { date: string }) {
  const { lang } = useText();
  return (
    <span className="dates" title={localTime(date, lang)}>
      <strong>{when(date, lang)}</strong>
    </span>
  );
}

export function PublicPrivate({ header, fixture }: { header?: Header; fixture: boolean }) {
  const { t } = useText();
  return (
    <div className="boundaries">
      <div>
        <LockKeyhole size={21} />
        <div>
          <strong>{t('Stays with you', 'Остаётся у вас')}</strong>
          <p>
            {t(
              'Asset, direction, price, note and a random secret.',
              'Монета, условие, цена, заметка и секрет из файла.',
            )}
          </p>
        </div>
      </div>
      <div>
        <Fingerprint size={22} />
        <div>
          <strong>
            {fixture
              ? t('In the practice ledger', 'В журнале')
              : t('In the shielded memo', 'В защищённом сообщении')}
          </strong>
          <p>
            {t(
              'Signed fingerprint, record number, time and link to the previous record.',
              'Подписанный отпечаток, номер, срок и ссылка на предыдущую запись.',
            )}
          </p>
          {header && <CopyText value={header.digest} label={t('commitment', 'отпечаток записи')} />}
        </div>
      </div>
    </div>
  );
}
export function Profile({ m }: { m: Manifest }) {
  const { t } = useText();
  const [error, setError] = useState('');
  const [checked, check] = useState(false);
  const picked = useRef(0);
  return (
    <section className="profile">
      <img className="step-art" src="/art/hello.svg" alt="" />
      <p>
        {t(
          'Pin this fingerprint before relying on a prediction. Compare it through a trusted channel. A replacement profile can hide another series.',
          'Сверьте отпечаток с автором по другому каналу связи. Так вы узнаете его профиль, даже если кто-то скопирует имя.',
        )}
      </p>
      <details>
        <summary>{t('Compare the fingerprint', 'Посмотреть отпечаток')}</summary>
        <dl className="pairs">
          <dt>{t('Profile', 'Профиль')}</dt>
          <dd>
            <CopyText value={m.profile} label={t('profile fingerprint', 'отпечаток профиля')} full />
          </dd>
        </dl>
      </details>
      <details>
        <summary>{t('Profile details', 'Данные профиля')}</summary>
        <dl className="pairs">
          <dt>{t('Network', 'Сеть')}</dt>
          <dd>
            {m.network === 'fixture'
              ? t('Local practice', 'На этом устройстве')
              : 'Zcash testnet · Ironwood'}
          </dd>
          <dt>{t('Scan start', 'Начало сканирования')}</dt>
          <dd>
            {m.network === 'fixture'
              ? t('First local record', 'Первый прогноз')
              : t('Block ', 'Блок ') + m.startHeight}
          </dd>
          <dt>{t('Signing key', 'Ключ подписи')}</dt>
          <dd>
            <CopyText value={m.authorKey} label={t('public signing key', 'открытый ключ подписи')} />
          </dd>
          {m.network === 'testnet' && (
            <>
              <dt>{t('View key ID', 'ID ключа просмотра')}</dt>
              <dd>
                <CopyText
                  value={m.viewKeyFingerprint}
                  label={t('view key fingerprint', 'отпечаток ключа просмотра')}
                />
              </dd>
              <dt>{t('Receiver', 'Получатель')}</dt>
              <dd>
                <CopyText value={m.address} label={t('testnet address', 'адрес testnet')} />
              </dd>
            </>
          )}
        </dl>
      </details>
      {m.network === 'testnet' && (
        <p className="muted">
          {t(
            'The separate incoming key can read all payments and memos to this dedicated inbox. It cannot spend. Never share a personal wallet key.',
            'Отдельный входящий ключ позволяет читать все входящие суммы и сообщения этого счёта без права тратить. Никому не давайте ключ личного кошелька.',
          )}
        </p>
      )}
      <div className="actions">
        <button type="button" className="button primary" onClick={() => download('pv-manifest.json', m)}>
          <ArrowDownToLine size={17} />
          {t('Download profile', 'Скачать профиль')}
        </button>
        <FilePick
          text={
            checked
              ? t('Profile matches', 'Профиль совпадает')
              : t('Check saved profile', 'Сверить профиль')
          }
          loaded={checked}
          onPick={async (file) => {
            const id = ++picked.current;
            check(false);
            setError('');
            try {
              await manifest(await readFile(file), m.profile);
              if (picked.current === id) check(true);
            } catch (e) {
              if (picked.current === id) setError(info(e));
            }
          }}
        />
      </div>
      <ErrorLine>{error}</ErrorLine>
    </section>
  );
}
export function Explainer({ sample, practice }: { sample: () => void; practice: boolean }) {
  const { t } = useText();
  return (
    <section className="help-body">
      <Story />
      <p>
        {t('This won’t tell you if the forecast came true.', 'Проверка не покажет, сбылся ли прогноз.')}
      </p>
      <details>
        <summary>{t('Can I verify the time?', 'Можно ли проверить время?')}</summary>
        <p>
          {t(
            'Checking the time requires a fresh scan from a trusted source.',
            'Для проверки времени нужны свежие данные из надёжного источника.',
          )}
        </p>
        {practice && (
          <p>
            {t(
              'The example uses a saved Zcash testnet snapshot. Your own practice forecasts stay on this device.',
              'В примере мы используем снимок Zcash testnet. Ваши прогнозы остаются на этом устройстве без перевода денег.',
            )}
          </p>
        )}
      </details>
      {practice && (
        <button type="button" className="button primary" onClick={sample}>
          {t('Check example', 'Проверить пример')} <ArrowUpRight size={17} />
        </button>
      )}
    </section>
  );
}
