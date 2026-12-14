import type { CSSProperties } from 'react';
import { cx } from './cx';
import './badges.css';

/** A single shimmering block. `w` / `h` accept px numbers or CSS lengths. */
export function Skeleton({ w = '100%', h = 14, r, className, style }: { w?: number | string; h?: number | string; r?: number | string; className?: string; style?: CSSProperties }) {
  return <span className={cx('skel', className)} style={{ width: w, height: h, borderRadius: r, ...style }} aria-hidden />;
}

/** n text lines, the last one shorter. */
export function SkeletonLines({ lines = 3, gap = 10 }: { lines?: number; gap?: number }) {
  return (
    <div className="skel-lines" style={{ gap }} role="status" aria-label="Loading">
      {Array.from({ length: lines }, (_, i) => <Skeleton key={i} w={i === lines - 1 && lines > 1 ? '60%' : '100%'} />)}
    </div>
  );
}

/** A card-shaped placeholder block. */
export function SkeletonBlock({ h = 120 }: { h?: number }) {
  return <Skeleton h={h} r={12} />;
}
