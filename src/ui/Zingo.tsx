import { ArrowDownToLine, ClipboardCopy, ShieldQuestion } from 'lucide-react';
import { useState } from 'react';
import request from '../../examples/support.json';
import { download, short } from './client.ts';
import { useText } from './language.ts';
import type { Proof } from './receipt.ts';

// A public, separately signed statement. Do not build payment URIs or put a
// disclosure in the hand-off. Zingo rechecks everything against an external pin.
export function Zingo({ proof }: { proof: Proof }) {
  const { t } = useText();
  const [outcome, report] = useState<'copied' | 'error'>();
  const { manifest, binding } = request;
  if (proof.m.profile !== manifest.profile || proof.m.network !== 'testnet' || !proof.originalMatches)
    return null;
  const enabled = !proof.altered && proof.result.content && proof.result.series;
  async function copy() {
    try {
      const data = btoa(JSON.stringify(request))
        .replaceAll('+', '-')
        .replaceAll('/', '_')
        .replace(/=+$/, '');
      await navigator.clipboard.writeText(`pv-zns:1:${data}`);
      report('copied');
    } catch {
      report('error');
    }
  }
  return (
    <details className="zingo">
      <summary>
        <ShieldQuestion size={18} />
        {t('Review recipient in Zingo', 'Сверить получателя в Zingo')}
      </summary>
      <p>
        {t(
          'Optional support · testnet only. This check does not change the forecast verdict.',
          'Добровольная поддержка в testnet. Эта проверка не меняет результат сверки прогноза.',
        )}
      </p>
      {enabled ? (
        <>
          <strong>{binding.name}</strong>
          <p>
            {t('Signed by this demo profile', 'Подписано этим демопрофилем')} ·{' '}
            <span className="mono">{short(manifest.profile, 6)}</span>
          </p>
          <p>
            {t(
              'Public directory example. The author has not proved control of this name. No payment.',
              'Пример из открытого реестра. Владение именем не доказано. Платежей нет.',
            )}
          </p>
          <p>
            {t(
              'Download the request. In the patched Zingo PC build, choose Review PredictionVault recipient and open the file. Check the profile pin separately.',
              'Сохраните запрос. В сборке Zingo PC с расширением выберите «Проверить получателя PredictionVault» и откройте файл. Отдельно сверьте отпечаток.',
            )}
          </p>
          <button
            className="button"
            type="button"
            onClick={() => download('pv-recipient.json', request)}
          >
            <ArrowDownToLine size={18} />
            {t('Save Zingo request', 'Скачать запрос Zingo')}
          </button>
          <button className="link" type="button" onClick={copy}>
            <ClipboardCopy size={16} />
            {t('Copy data link', 'Скопировать ссылку с данными')}
          </button>
          {outcome && (
            <p role="status">
              {outcome === 'copied'
                ? t('Copied. Paste into Zingo.', 'Скопировано. Вставьте в Zingo.')
                : t(
                    'Clipboard unavailable. Use the JSON download.',
                    'Буфер обмена недоступен. Скачайте JSON.',
                  )}
            </p>
          )}
          <button
            className="link"
            type="button"
            onClick={() =>
              download('pv-recipient-tampered.json', {
                ...request,
                binding: { ...binding, address: manifest.address },
              })
            }
          >
            {t('Save a tampered request for testing', 'Скачать тестовую подмену адреса')}
          </button>
          <p>
            {t(
              'Zingo should reject the altered copy before any lookup. Build instructions are in docs/ZINGO.md.',
              'Zingo должен отклонить изменённую копию до запроса в сеть. Как собрать клиент, см. docs/ZINGO.md.',
            )}
          </p>
        </>
      ) : (
        <p>{t('Restore and check the original first.', 'Сначала верните оригинал и сверьте данные.')}</p>
      )}
    </details>
  );
}
