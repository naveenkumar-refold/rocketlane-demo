import type { ReactNode } from 'react';
import type { Connection } from '@rl/shared';
import { JiraMark } from '../../ui/BrandIcons';
import { Tooltip } from '../../ui/Tooltip';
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
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d < 30 ? `${d} d ago` : fmtTime(ms);
};

/** Relative time with the exact time in a tooltip. */
export function Ago({ ms, className }: { ms: number | null | undefined; className?: string }) {
  if (!ms) return <span className={className}>Never</span>;
  return <Tooltip label={new Date(ms).toLocaleString()} side="top"><time className={className} dateTime={new Date(ms).toISOString()}>{fmtAgo(ms)}</time></Tooltip>;
}

export const siteHost = (site: string) => (site.includes('.') ? site : `${site}.atlassian.net`);
export const jiraUrl = (site: string | undefined, key: string) => `https://${siteHost(site ?? 'safwaan-rl-jira')}/browse/${key}`;

export type Tone = 'ok' | 'warn' | 'bad' | 'off' | 'info';

export const Dot = ({ tone = 'ok' }: { tone?: Tone }) => <span className={`jr-dot jr-dot-${tone}`} />;

/** Soft tinted pill: Synced / Skipped / Failed, Connected, Linked ... */
export function Tag({ tone = 'off', children, dot = true, className }: { tone?: Tone; children: ReactNode; dot?: boolean; className?: string }) {
  return <span className={cx('jr-tag', `is-${tone}`, className)}>{dot && <span className="jr-tag-dot" />}{children}</span>;
}

export function connTag(conn: Connection | null) {
  if (!conn) return <Tag tone="off">Not connected</Tag>;
  if (conn.status === 'connected') return <Tag tone="ok">Connected</Tag>;
  if (conn.status === 'token_error') return <Tag tone="bad">Token error</Tag>;
  return <Tag tone="warn">Disconnected</Tag>;
}

/** Jira key chip (blue diamond + key), used in lists, board cards, the pane, logs and settings. */
export function JiraChip({ children, className, dot }: { children: ReactNode; className?: string; dot?: Tone }) {
  return <span className={cx('jr-chip', className)}><JiraMark size={12} />{children}{dot && <Dot tone={dot} />}</span>;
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

export function ErrorList({ errors }: { errors: Array<{ path: string; message: string }> }) {
  if (!errors.length) return null;
  return <ul className="jr-errors">{errors.map((e, i) => <li key={i}>{e.message}</li>)}</ul>;
}

/** Guess a status pill kind from a Jira status name. */
export function jiraStatusKind(name: string): 'todo' | 'progress' | 'done' | 'blocked' {
  if (/done|closed|resolved|complete/i.test(name)) return 'done';
  if (/block|impediment/i.test(name)) return 'blocked';
  if (/progress|review|test|doing/i.test(name)) return 'progress';
  return 'todo';
}
