import type { compareLedger } from '../core/archive.ts';
import { serial } from './client.ts';
import { useText } from './language.ts';
import type { listIssues } from './listIssues.ts';

const plural = new Intl.PluralRules('ru');

export function ListFindings({
  result,
  incomplete,
  imported,
  previous,
  issues,
}: {
  result: ReturnType<typeof compareLedger>;
  incomplete: boolean;
  imported: boolean;
  previous: boolean;
  issues?: ReturnType<typeof listIssues>;
}) {
  const { t } = useText();
  const reasons: string[] = [];
  if (incomplete) {
    reasons.push(
      t(
        'Source incomplete or in conflict. Cannot confirm the list.',
        'В источнике пропуск или конфликт. Подтвердить список нельзя.',
      ),
    );
  }
  if (result.missing.length) {
    const names =
      result.missing
        .slice(0, 8)
        .map((n) => `№ ${serial(n)}`)
        .join(', ') + (result.missing.length > 8 ? '…' : '');
    reasons.push(
      !imported
        ? t(
            `This copy omits ${names}. The saved history includes it.`,
            `В этой копии нет ${names}. В сохранённой истории он есть.`,
          )
        : previous || issues?.extraCount
          ? t(`Missing ${names}.`, `Нет ${names}.`)
          : t(`Missing from the imported list ${names}.`, `В загруженном списке нет ${names}.`),
    );
  }
  if (issues) {
    for (const [number, count] of issues.repeats) {
      const id = `№ ${serial(number)}`;
      const times = plural.select(count) === 'few' ? 'раза' : 'раз';
      reasons.push(
        count === 2
          ? t(`${id} appears twice.`, `${id} встречается дважды.`)
          : t(`${id} appears ${count} times.`, `${id} встречается ${count} ${times}.`),
      );
    }
    if (issues.moreRepeats)
      reasons.push(
        t(
          issues.moreRepeats === 1
            ? '1 other number repeats.'
            : `${issues.moreRepeats} other numbers repeat.`,
          `Других номеров с повторами — ${issues.moreRepeats}.`,
        ),
      );
    if (issues.unknown)
      reasons.push(
        t(
          `${issues.unknown} ${issues.unknown === 1 ? 'entry has' : 'entries have'} no match in this history.`,
          `Записей вне этой истории — ${issues.unknown}.`,
        ),
      );
    if (issues.reversal) {
      const [first, second] = issues.reversal.map(serial);
      reasons.push(
        t(
          `Out of order. № ${first} precedes № ${second}.`,
          `Нарушен порядок. № ${first} идёт перед № ${second}.`,
        ),
      );
    }
  }
  if (result.matches && !incomplete) {
    return t(
      'All available signed records are present in order.',
      'Все доступные подписанные записи идут по порядку.',
    );
  }
  return (
    <span>
      {reasons.join(' ')}
      {issues && issues.extraCount > 0 && (
        <span className="extra-positions">
          {issues.extras.map(({ position, number }) => (
            <span key={position}>
              {t('Position', 'Позиция')} {position} ·{' '}
              {number
                ? t(`Repeat of № ${serial(number)}`, `Повтор № ${serial(number)}`)
                : t('No signed match', 'Нет совпадения в истории')}
            </span>
          ))}
          {issues.extraCount > issues.extras.length && (
            <span>
              {t('Other extra positions', 'Других лишних позиций')} ·{' '}
              {issues.extraCount - issues.extras.length}
            </span>
          )}
        </span>
      )}
    </span>
  );
}
