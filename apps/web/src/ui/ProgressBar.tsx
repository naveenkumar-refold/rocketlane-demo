import './badges.css';

/** Two-tone bar: completed (green), in progress (light green), remainder grey. Values are percentages. */
export function ProgressBar({ completed = 0, inProgress = 0, height = 8, label }: { completed?: number; inProgress?: number; height?: number; label?: string }) {
  const c = Math.max(0, Math.min(100, completed));
  const p = Math.max(0, Math.min(100 - c, inProgress));
  return (
    <div className="pbar" style={{ height }} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(c)} aria-label={label ?? 'Progress'}>
      <span className="pbar-done" style={{ width: `${c}%` }} />
      <span className="pbar-prog" style={{ width: `${p}%` }} />
    </div>
  );
}

/** Circular progress with the percentage in the middle. `value` is 0-100. */
export function ProgressRing({ value, size = 32, stroke = 3.5, color, showLabel = true, label }: { value: number; size?: number; stroke?: number; color?: string; showLabel?: boolean; label?: string }) {
  const v = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  return (
    <span className="pring" style={{ width: size, height: size }} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v)} aria-label={label ?? 'Progress'}>
      <svg width={size} height={size} aria-hidden>
        <circle className="pring-track" cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} />
        <circle className="pring-bar" cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} strokeLinecap="round" stroke={color ?? (v >= 100 ? 'var(--st-done)' : 'var(--accent)')} strokeDasharray={circ} strokeDashoffset={circ * (1 - v / 100)} />
      </svg>
      {showLabel && <span className="pring-label" style={{ fontSize: Math.max(9, Math.round(size * 0.3)) }}>{Math.round(v)}%</span>}
    </span>
  );
}
