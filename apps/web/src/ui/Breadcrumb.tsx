import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import './content.css';

export interface Crumb { label: ReactNode; to?: string; onClick?: () => void }

/** Blue link crumbs separated by a thin slash, e.g. "[Sample] Acme 2 week onbo… /". */
export function Breadcrumb({ items, trailingSlash }: { items: Crumb[]; trailingSlash?: boolean }) {
  return (
    <nav aria-label="Breadcrumb" className="crumbs">
      {items.map((c, i) => (
        <Fragment key={i}>
          {c.to ? <Link to={c.to}>{c.label}</Link> : c.onClick ? <button type="button" className="crumb-btn" onClick={c.onClick}>{c.label}</button> : <span>{c.label}</span>}
          {(i < items.length - 1 || trailingSlash) && <span className="crumb-sep" aria-hidden>/</span>}
        </Fragment>
      ))}
    </nav>
  );
}
