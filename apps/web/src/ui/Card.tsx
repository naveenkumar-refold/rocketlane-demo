import type { ReactNode } from 'react';
import { cx } from './cx';
import './content.css';

export function Card({ children, className, tint, title, titleSub, actions }: { children?: ReactNode; className?: string; tint?: boolean; title?: ReactNode; titleSub?: ReactNode; actions?: ReactNode }) {
  return (
    <section className={cx('card', className)}>
      {title && (
        <header className={cx('card-head', tint && 'is-tint')}>
          <div><div className="card-title">{title}</div>{titleSub && <div className="card-sub">{titleSub}</div>}</div>
          {actions}
        </header>
      )}
      <div className="card-body">{children}</div>
    </section>
  );
}

export function KpiCard({ label, value, tone = 'default', extra, info }: { label: ReactNode; value: ReactNode; tone?: 'default' | 'good' | 'bad' | 'muted'; extra?: ReactNode; info?: ReactNode }) {
  return (
    <div className="card kpi">
      <div className="kpi-label">{label}{info}{extra && <span className="kpi-extra">{extra}</span>}</div>
      <div className={`kpi-value tone-${tone}`}>{value}</div>
    </div>
  );
}
