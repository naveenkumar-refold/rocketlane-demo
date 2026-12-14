import './badges.css';

/** Two-tone bar: completed (dark green), in progress (light green), remainder grey. Values are percentages. */
export function ProgressBar({ completed = 0, inProgress = 0, height = 14, label }: { completed?: number; inProgress?: number; height?: number; label?: string }) {
  const c = Math.max(0, Math.min(100, completed));
  const p = Math.max(0, Math.min(100 - c, inProgress));
  return (
    <div className="pbar" style={{ height }} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(c)} aria-label={label ?? 'Progress'}>
      <span className="pbar-done" style={{ width: `${c}%` }} />
      <span className="pbar-prog" style={{ width: `${p}%` }} />
    </div>
  );
}
