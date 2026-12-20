import { ArrowRight } from 'lucide-react';
import { useText } from './language.ts';
import type { Screen } from './model.ts';

export function Story({ go }: { go?: Screen['go'] }) {
  const { t } = useText();
  const stages = [
    {
      page: 'seal',
      image: 'library.webp',
      name: t('Save a forecast', 'Сохранить прогноз'),
      description: t(
        'Choose a price and date. Keep the file private.',
        'Задайте цену и срок. Личный файл оставьте у себя.',
      ),
    },
    {
      page: 'ledger',
      image: 'openletter.webp',
      name: t('Reveal it', 'Раскрыть прогноз'),
      description: t(
        'When the time comes, open the file in your ledger.',
        'Когда придёт время, откройте файл в журнале.',
      ),
    },
    {
      page: 'verify',
      image: 'check-post.svg',
      name: t('Check a copy', 'Проверить копию'),
      description: t(
        'Compare a public file with the original. A link alone won’t work.',
        'Сверьте открытый файл с оригиналом. Одной ссылки мало.',
      ),
    },
  ] as const;
  return (
    <ol className="story">
      {stages.map(({ page, image, name, description }) => {
        const content = (
          <>
            <img src={`/art/${image}`} width="300" height="200" alt="" loading="lazy" />
            <span>
              <b>{name}</b>
              {description}
            </span>
          </>
        );
        return (
          <li key={page}>
            {go ? (
              <button type="button" onClick={() => go({ page })}>
                {content}
                <ArrowRight size={20} aria-hidden />
              </button>
            ) : (
              content
            )}
          </li>
        );
      })}
    </ol>
  );
}
