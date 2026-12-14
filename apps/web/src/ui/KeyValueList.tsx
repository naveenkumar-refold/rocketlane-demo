import type { ReactNode } from 'react';
import './content.css';

export interface KeyValueItem { label: ReactNode; value: ReactNode }

/** Label / value grid used by the pane's Additional Info and the Jira section. */
export function KeyValueList({ items, labelWidth = 280 }: { items: KeyValueItem[]; labelWidth?: number }) {
  return (
    <dl className="kv" style={{ gridTemplateColumns: `${labelWidth}px 1fr` }}>
      {items.map((it, i) => (
        <div className="kv-row" key={i}>
          <dt>{it.label}</dt>
          <dd>{it.value}</dd>
        </div>
      ))}
    </dl>
  );
}
