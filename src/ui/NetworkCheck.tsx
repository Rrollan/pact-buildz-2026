import { Check, ChevronDown, Radio } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Scan } from '../core/archive.ts';
import { nowSeconds } from '../core/format.ts';
import { type BlockCheck, matchesPublicRecords } from '../core/public-check.ts';
import { checkBlocks } from './client.ts';
import { useText } from './language.ts';
import { Spin } from './pieces.tsx';

export function NetworkCheck({ scan, now, offline }: { scan: Scan; now: number; offline: boolean }) {
  const { t } = useText();
  const [state, set] = useState<'idle' | 'checking' | 'failed' | 'install' | 'stale' | BlockCheck>(
    'idle',
  );
  const request = useRef(0);
  useEffect(() => {
    if (offline) {
      request.current++;
      set('stale');
    }
    return () => {
      request.current++;
    };
  }, [offline]);
  const match = typeof state === 'object' && matchesPublicRecords(state, scan.notes, now) && !offline;
  async function run() {
    const current = ++request.current;
    set('checking');
    try {
      const check = await checkBlocks();
      if (current !== request.current) return;
      set(matchesPublicRecords(check, scan.notes, nowSeconds()) ? check : 'failed');
    } catch (e) {
      if (current === request.current)
        set(
          e instanceof Error && e.message === 'Build the reader with npm run scanner first.'
            ? 'install'
            : 'failed',
        );
    }
  }
  return (
    <details className="network-check">
      <summary>
        <Radio size={19} />
        {t('Check on Zcash testnet', 'Сверить с сетью Zcash')}
        <ChevronDown size={17} />
      </summary>
      <div className="block-panel">
        <div role="status">
          {match && typeof state === 'object' ? (
            <>
              <h3>
                <Check size={22} />
                {t('Both transactions found', 'Обе транзакции найдены')}
              </h3>
              <p>
                {new URL(state.tip.source).hostname} · {t('Latest block', 'Последний блок')}{' '}
                {state.tip.height}
              </p>
              <ol>
                {state.records.map((r) => (
                  <li key={r.txid}>
                    <Check size={18} />
                    {t('Block', 'Блок')} {r.height}
                  </li>
                ))}
              </ol>
              <p>
                {t(
                  'The block and transaction IDs match. Reading the private memos still requires a viewing key.',
                  'Номера и хеши совпали. Для чтения закрытых сообщений нужен ключ просмотра.',
                )}
              </p>
            </>
          ) : offline ? (
            <p>{t('Reconnect to check the blocks.', 'Подключитесь к интернету для сверки.')}</p>
          ) : state === 'install' ? (
            <p>
              {t(
                'Build the local reader once, then retry here.',
                'Один раз соберите модуль и повторите проверку.',
              )}{' '}
              <code>npm run scanner</code>
            </p>
          ) : state === 'failed' ? (
            <p>
              {t(
                'The network check could not confirm both transactions. The saved copy is still available.',
                'Сеть не подтвердила обе транзакции. Сохранённая копия доступна.',
              )}
            </p>
          ) : typeof state === 'object' || state === 'stale' ? (
            <p>
              {t('Check again for a fresh result.', 'Повторите проверку для актуального результата.')}
            </p>
          ) : (
            <p>
              {t(
                'Look up both public transactions without a wallet. The provider sees your IP and these public IDs.',
                'Проверьте обе транзакции без кошелька. Узел увидит ваш IP и номера транзакций.',
              )}
            </p>
          )}
        </div>
        <button
          className="button primary"
          type="button"
          onClick={run}
          disabled={state === 'checking' || offline}
        >
          {state === 'checking' ? (
            <>
              <Spin />
              {t('Checking blocks…', 'Сверяем блоки…')}
            </>
          ) : state === 'idle' ? (
            t('Check both blocks', 'Проверить оба блока')
          ) : (
            t('Check again', 'Проверить снова')
          )}
        </button>
      </div>
    </details>
  );
}
