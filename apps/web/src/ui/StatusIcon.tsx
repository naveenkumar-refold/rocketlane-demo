export type StatusKind = 'todo' | 'progress' | 'done' | 'blocked' | 'neutral';

const COLORS: Record<StatusKind, string> = {
  todo: 'var(--st-todo)',
  progress: 'var(--st-progress)',
  done: 'var(--st-done)',
  blocked: 'var(--st-blocked)',
  neutral: '#8a8f98',
};

/** Task / milestone status glyph: hollow circle (To do), partial ring (In progress), ringed tick (Completed), diamond for milestones. */
export function StatusIcon({ kind, milestone = false, size = 18, title }: { kind: StatusKind; milestone?: boolean; size?: number; title?: string }) {
  const c = COLORS[kind];
  const common = { width: size, height: size, viewBox: '0 0 20 20', role: 'img' as const, 'aria-label': title ?? kind, style: { flex: 'none' as const } };
  if (milestone) {
    const d = 'M10 2.2 17.8 10 10 17.8 2.2 10Z';
    return (
      <svg {...common}>
        {kind === 'done' ? <path d={d} fill="none" stroke={c} strokeWidth="1.8" strokeLinejoin="round" /> : <path d={d} fill="none" stroke={c} strokeWidth="1.6" strokeLinejoin="round" />}
        {kind === 'done' && <path d="M6.6 10.2l2.4 2.3 4.4-4.6" fill="none" stroke={c} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />}
        {kind === 'progress' && <path d="M10 2.2 17.8 10 10 10Z" fill={c} opacity=".35" />}
      </svg>
    );
  }
  return (
    <svg {...common}>
      <circle cx="10" cy="10" r="7.6" fill="none" stroke={c} strokeWidth="1.6" opacity={kind === 'progress' ? 0.45 : 1} />
      {kind === 'progress' && (
        <>
          <path d="M10 2.4a7.6 7.6 0 0 1 7.6 7.6" fill="none" stroke={c} strokeWidth="1.8" strokeLinecap="round" />
          <path d="M10 5.2V10" stroke={c} strokeWidth="1.6" strokeLinecap="round" />
        </>
      )}
      {kind === 'done' && <path d="M6.4 10.3l2.5 2.4 4.7-4.9" fill="none" stroke={c} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />}
      {kind === 'blocked' && <path d="M5 15 15 5" stroke={c} strokeWidth="1.6" strokeLinecap="round" />}
    </svg>
  );
}
