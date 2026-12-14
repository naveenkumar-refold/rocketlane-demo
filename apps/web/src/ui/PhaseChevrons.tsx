import './badges.css';

export type ChevronState = 'done' | 'progress' | 'todo';

/** Row of small chevrons, one per phase, coloured by phase status. */
export function PhaseChevrons({ phases }: { phases: ChevronState[] }) {
  return (
    <span className="chevrons" role="img" aria-label={`${phases.filter((p) => p === 'done').length} of ${phases.length} phases complete`}>
      {phases.map((s, i) => (
        <svg key={i} width="8" height="16" viewBox="0 0 8 16" aria-hidden>
          <path d="M1.5 1.5 6.5 8l-5 6.5" fill="none" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" stroke={s === 'done' ? 'var(--st-done)' : s === 'progress' ? 'var(--st-progress)' : '#d4d8df'} />
        </svg>
      ))}
    </span>
  );
}
