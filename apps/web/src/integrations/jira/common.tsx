import type { ReactNode } from 'react';
import { JiraMark } from '../../ui/BrandIcons';
import { cx } from '../../ui/cx';
import './jira.css';

export const fmtTime = (ms: number | null | undefined): string => {
  if (!ms) return '—';
  const d = new Date(ms), now = new Date();
  const hm = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  const day = (x: Date) => x.toDateString();
  if (day(d) === day(now)) return `Today ${hm}`;
  const y = new Date(now); y.setDate(y.getDate() - 1);
  if (day(d) === day(y)) return `Yesterday ${hm}`;
  return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${hm}`;
};

export const fmtAgo = (ms: number | null | undefined): string => {
  if (!ms) return 'Never';
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} h ago` : fmtTime(ms);
};

export const siteHost = (site: string) => (site.includes('.') ? site : `${site}.atlassian.net`);
export const jiraUrl = (site: string | undefined, key: string) => `https://${siteHost(site ?? 'safwaan-rl-jira')}/browse/${key}`;

/** Small Jira key chip (SCRUM-58) used in lists, board cards and the pane. */
export function JiraChip({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cx('jr-chip', className)}><JiraMark size={11} />{children}</span>;
}

export function JrSection({ title, lead, children, id }: { title?: ReactNode; lead?: ReactNode; children?: ReactNode; id?: string }) {
  return (
    <section className="jr-sec" id={id}>
      {title && <h2>{title}</h2>}
      {lead && <p className="jr-lead">{lead}</p>}
      {children}
    </section>
  );
}

export const Dot = ({ tone = 'ok' }: { tone?: 'ok' | 'warn' | 'bad' | 'off' }) => <span className={`jr-dot jr-dot-${tone}`} />;

export function ErrorList({ errors }: { errors: Array<{ path: string; message: string }> }) {
  if (!errors.length) return null;
  return <ul className="jr-errors">{errors.map((e, i) => <li key={i}>{e.message}</li>)}</ul>;
}
