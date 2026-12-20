// Describe the supplied positions without adding unsigned entries to the archive.
// Only exact memo matches can inherit a record number. Never render an unknown memo.
type Extra = { position: number; number?: string };
const previewLimit = 8;

export function listIssues(numbers: ReadonlyMap<string, string>, list: readonly string[]) {
  const counts = new Map<string, number>();
  const extras: Extra[] = [];
  let extraCount = 0;
  let unknown = 0;
  let previous: string | undefined;
  let reversal: [string, string] | undefined;

  for (const [index, memo] of list.entries()) {
    const number = numbers.get(memo);
    const seen = number ? (counts.get(number) ?? 0) : 0;
    if (number) counts.set(number, seen + 1);
    if (!number || seen) {
      if (!number) unknown++;
      extraCount++;
      if (extras.length < previewLimit) extras.push({ position: index + 1, number });
      continue;
    }

    // Compare first occurrences only. A repeated number is a separate finding.
    if (!reversal && previous && Number(previous) > Number(number)) {
      reversal = [previous, number];
    }
    previous = number;
  }
  const repeats = [...counts].filter(([, count]) => count > 1);
  return {
    repeats: repeats.slice(0, previewLimit),
    moreRepeats: Math.max(0, repeats.length - previewLimit),
    reversal,
    unknown,
    extras,
    extraCount,
  };
}
