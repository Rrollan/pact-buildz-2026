type Stage = 'draft' | 'folded' | 'waiting' | 'sealed' | 'opened';
type Props = { stage: Stage; num: string; practice: boolean; caption: string };

export function Stationery({ writing = false }: { writing?: boolean }) {
  return (
    <img
      className="stationery"
      src={writing ? '/art/write.svg' : '/art/library.webp'}
      width={writing ? 144 : 720}
      height={writing ? 120 : 480}
      alt=""
    />
  );
}

// The artwork carries no private fields. A draft, file match or pending
// payment must never show the stamp of a confirmed record.
export function Paper({ stage, num, practice, caption }: Props) {
  const confirmed = stage === 'sealed' || stage === 'opened';
  return (
    <figure className="paper" data-stage={stage} data-number={num} data-practice={practice}>
      {confirmed && (
        <span
          aria-hidden="true"
          data-testid={stage === 'sealed' ? 'wax' : undefined}
          className={stage === 'sealed' ? 'stamp stamp-sealed' : 'stamp stamp-open'}
        />
      )}
      {stage === 'draft' && <Stationery writing />}
      {stage === 'waiting' && <img className="stationery" alt="" src="/art/wait.svg" />}
      {stage === 'folded' && <img className="stationery" src="/art/write.svg" alt="" />}
      {caption && (
        <figcaption>
          <strong>{caption}</strong>
        </figcaption>
      )}
    </figure>
  );
}
