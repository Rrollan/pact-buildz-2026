import { ArrowLeft, Check, Clipboard } from 'lucide-react';
import { useState } from 'react';
import { useText } from './language.ts';
import type { Screen } from './model.ts';

function Command({ text }: { text: string }) {
  const { t } = useText();
  const [state, set] = useState<'ready' | 'copy' | 'manual'>('ready');
  return (
    <div className="command">
      <code>{text}</code>
      <button
        type="button"
        className="link"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            set('copy');
          } catch {
            set('manual');
          }
        }}
      >
        {state === 'copy' ? <Check size={16} /> : <Clipboard size={16} />}
        <span aria-live="polite">
          {state === 'copy'
            ? t('Copied', 'Скопировано')
            : state === 'manual'
              ? t('Select and copy the text above', 'Выделите текст выше и скопируйте')
              : t('Copy command', 'Скопировать команду')}
        </span>
      </button>
    </div>
  );
}

function Replay() {
  const { t } = useText();
  const [variant, select] = useState('original');
  const changed = variant === 'cent';
  const gap = variant === 'gap';
  const disclosure = changed ? 'changed' : 'reveal';
  const list = gap ? 'truncated' : 'series';
  return (
    <section className="replay">
      <h2>{t('Try the example files', 'Проверка на файлах примера')}</h2>
      <div className="actions">
        {[
          ['original', t('Original', 'Оригинал')],
          ['gap', t('Missing entry', 'Пропуск')],
          ['cent', t('One-cent edit', 'Правка на цент')],
        ].map(([value, label]) => (
          <button
            key={value}
            type="button"
            className="button"
            aria-pressed={variant === value}
            onClick={() => select(value)}
          >
            {label}
          </button>
        ))}
      </div>
      <p role="status">
        {gap
          ? t(
              'Expect exit 1. The list leaves out the second signed entry.',
              'Ожидаемый код 1. В списке нет второй подписанной записи.',
            )
          : changed
            ? t(
                'Expect exit 1. The price differs from the signed original.',
                'Ожидаемый код 1. Цена расходится с подписанным оригиналом.',
              )
            : t(
                'Expect exit 2. The content matches, but the snapshot alone cannot prove when it was recorded.',
                'Ожидаемый код 2. Содержимое совпало, но по снимку нельзя подтвердить время записи.',
              )}
      </p>
      <Command
        key={variant}
        text={`node cli/verify.ts --network testnet --manifest examples/manifest.json --pin "$PIN" --reveal examples/${disclosure}.json --offline examples/receipt.json --ledger examples/${list}.json`}
      />
    </section>
  );
}

export function Guide({ go, session, destination }: Screen) {
  const { t } = useText();
  return (
    <section className="guide">
      <button
        type="button"
        className="link back"
        onClick={() =>
          go(
            session.mode === 'fixture' && destination.lesson
              ? { page: 'read', lesson: destination.lesson }
              : { page: 'verify' },
          )
        }
      >
        <ArrowLeft size={16} />
        {t('Back to verification', 'К проверке')}
      </button>
      <img className="step-art" src="/art/book.svg" alt="" />
      <h1>{t('Check without the site.', 'Проверить без сайта')}</h1>
      <p>
        {t(
          'Use the example paths below or substitute your own public files. Run these commands in a separate checkout with the web service stopped.',
          'Подставьте свои файлы или используйте пример. Запускайте команды в отдельном клоне при остановленном сайте.',
        )}
      </p>
      <ol className="steps">
        <li>
          <b>{t('Pin the author first.', 'Сначала сверьте автора.')}</b>{' '}
          {t(
            'Confirm all 64 characters of the profile fingerprint through a separate trusted channel. Set PIN to that value.',
            'Узнайте отпечаток профиля у автора по независимому каналу. Сверьте все 64 знака и запишите их в PIN.',
          )}
        </li>
        <li>
          <b>{t('Replay locally.', 'Повторите локально.')}</b>{' '}
          {t(
            'Use Node 22.22 or later. Choose a case below and run the command in your terminal.',
            'Нужен Node от 22.22. Выберите пример и выполните команду в терминале.',
          )}
        </li>
      </ol>
      <Replay />
      <details>
        <summary>{t('Check against Zcash testnet', 'Как проверить в сети Zcash testnet')}</summary>
        <p>
          {t(
            'Set INCOMING to a private path outside the checkout for this dedicated inbox. Its incoming viewing key exposes all incoming amounts and memos without spend authority. Use only a disposable testnet account. See docs/LIVE.md for creating one.',
            'Укажите в INCOMING закрытый путь к файлу выделенного входящего ключа за пределами проекта. Ключ открывает все входящие суммы и сообщения без права тратить. Создание отдельной серии описано в docs/LIVE.md.',
          )}
        </p>
        <Command
          text={
            'npm run scanner && npm run preflight -- --live --pin "$PIN" --view-key-file "$INCOMING"'
          }
        />
        <Command
          text={
            'node cli/verify.ts --network testnet --manifest examples/manifest.json --pin "$PIN" --view-key-file "$INCOMING" --reveal examples/reveal.json --ledger examples/series.json'
          }
        />
        <p>
          {t(
            'Exit 0 requires a fresh complete match. Repeat with changed.json or truncated.json for exit 1. Exit 2 signals a limit or missing evidence, never success. A scan trusts the chosen lightwalletd. No check establishes the market outcome.',
            'Код 0 требует полного совпадения при свежем сканировании. С changed.json или truncated.json ожидается код 1. Код 2 означает, что доказательств недостаточно. Проверка зависит от узла lightwalletd и не оценивает рыночный результат.',
          )}
        </p>
      </details>
    </section>
  );
}
