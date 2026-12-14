import type { ReactNode } from 'react';
import { ArrowDown, ArrowUp, Plus } from 'lucide-react';
import { cx } from './cx';
import './table.css';

export interface Column<T> {
  key: string;
  header: ReactNode;
  width?: number;
  render: (row: T) => ReactNode;
  sortable?: boolean;
  align?: 'left' | 'right';
}

export interface SortState { key: string; dir: 'asc' | 'desc' }

export interface TableProps<T> {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string | number;
  onRowClick?: (row: T) => void;
  /** Pale-yellow row (e.g. private tasks). */
  highlight?: (row: T) => boolean;
  selectedKey?: string | number | null;
  sort?: SortState | null;
  onSortChange?: (next: SortState) => void;
  /** Inline "+ Add new task" row at the top of the body. */
  addRow?: { label: string; onClick: () => void; cells?: Record<string, ReactNode>; /** Replaces the button (e.g. an inline name input). */ editor?: ReactNode };
  /** Pinned footer, e.g. "16 tasks". */
  footer?: ReactNode;
  empty?: ReactNode;
  /** Left gutter width before the first column (checkbox / drag handle area). */
  gutter?: number;
  rowHeight?: number;
  /** Cell for the gutter column in each row. */
  gutterCell?: (row: T) => ReactNode;
  className?: string;
  'aria-label'?: string;
}

export function Table<T>({ columns, rows, rowKey, onRowClick, highlight, selectedKey, sort, onSortChange, addRow, footer, empty, gutter = 0, rowHeight = 44, gutterCell, className, ...aria }: TableProps<T>) {
  const total = columns.reduce((s, c) => s + (c.width ?? 160), 0) + gutter;
  const colSpan = columns.length + (gutter ? 1 : 0);
  return (
    <div className={cx('tbl', className)}>
      <div className="tbl-scroll">
        <table style={{ minWidth: total }} {...aria}>
          <colgroup>
            {gutter ? <col style={{ width: gutter }} /> : null}
            {columns.map((c) => <col key={c.key} style={c.width ? { width: c.width } : undefined} />)}
          </colgroup>
          <thead>
            <tr>
              {gutter ? <th className="tbl-gutter" /> : null}
              {columns.map((c) => {
                const dir = sort?.key === c.key ? sort.dir : null;
                return (
                  <th key={c.key} aria-sort={dir ? (dir === 'asc' ? 'ascending' : 'descending') : undefined} className={cx(c.align === 'right' && 'is-right')}>
                    {c.sortable && onSortChange ? (
                      <button type="button" className="tbl-sort" onClick={() => onSortChange({ key: c.key, dir: dir === 'asc' ? 'desc' : 'asc' })}>
                        {c.header}
                        {dir === 'asc' && <ArrowUp size={12} />}
                        {dir === 'desc' && <ArrowDown size={12} />}
                      </button>
                    ) : c.header}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {addRow && (
              <tr className="tbl-add" style={{ height: rowHeight }}>
                {gutter ? <td /> : null}
                {columns.map((c, i) => (
                  <td key={c.key}>
                    {i === 0 ? (addRow.editor ?? (
                      <button type="button" className="tbl-add-btn" onClick={addRow.onClick}><Plus size={15} /><span>{addRow.label}</span></button>
                    )) : addRow.cells?.[c.key] ?? (i === 1 ? <span className="tbl-dash">—</span> : null)}
                  </td>
                ))}
              </tr>
            )}
            {rows.map((r) => {
              const k = rowKey(r);
              return (
                <tr
                  key={k}
                  style={{ height: rowHeight }}
                  className={cx(highlight?.(r) && 'is-highlight', onRowClick && 'is-clickable', selectedKey === k && 'is-selected')}
                  onClick={onRowClick ? () => onRowClick(r) : undefined}
                >
                  {gutter ? <td className="tbl-gutter">{gutterCell?.(r)}</td> : null}
                  {columns.map((c) => <td key={c.key} className={cx(c.align === 'right' && 'is-right')}>{c.render(r)}</td>)}
                </tr>
              );
            })}
            {rows.length === 0 && !addRow && (
              <tr className="tbl-empty"><td colSpan={colSpan}>{empty ?? 'No data'}</td></tr>
            )}
          </tbody>
        </table>
      </div>
      {footer && <div className="tbl-footer">{footer}</div>}
    </div>
  );
}

export const Dash = () => <span className="tbl-dash">—</span>;
