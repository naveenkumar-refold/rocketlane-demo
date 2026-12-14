import { useMemo, useState } from 'react';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { Lightbulb, RotateCw, ScrollText, Search } from 'lucide-react';
import type { SyncLog } from '@rl/shared';
import { Button } from '../../ui/Button';
import { EmptyState } from '../../ui/EmptyState';
import { Select } from '../../ui/Select';
import { SegmentedControl } from '../../ui/SegmentedControl';
import { TextInput } from '../../ui/TextInput';
import { useToast } from '../../ui/Toast';
import { SkeletonLines } from '../../ui/Skeleton';
import { Ago, JiraChip, Tag } from './common';
import { jira } from './rpc';

type Filter = 'all' | 'errors';

function ResultCell({ log, onRetry, busy }: { log: SyncLog; onRetry: () => void; busy: boolean }) {
  if (log.result === 'ok') return <Tag tone="ok">Synced</Tag>;
  if (log.result === 'skipped') return <Tag tone="warn">Skipped</Tag>;
  return (
    <span className="jr-nowrap jr-retry"><Tag tone="bad">Failed</Tag>
      {log.retryable && !log.retriedAt && <Button size="sm" variant="secondary" leading={<RotateCw size={12} />} loading={busy} onClick={onRetry}>Retry</Button>}
      {log.retriedAt && <span className="jr-ex">Retried</span>}
    </span>
  );
}

/** Jira keys mentioned in an event sentence, shown as chips after it. */
const keysIn = (event: string) => [...new Set(event.match(/\b[A-Z][A-Z0-9]+-\d+\b/g) ?? [])];

/** Workspace Logs tab (and, compact, a project's recent activity). Columns follow the functional reference: when, project, event, result. */
export function LogsView({ projectId, compact }: { projectId?: number; compact?: boolean }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [filter, setFilter] = useState<Filter>('all');
  const [status, setStatus] = useState<'any' | 'ok' | 'skipped' | 'failed'>('any');
  const [project, setProject] = useState('all');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState<number | null>(null);
  const logs = useInfiniteQuery({
    queryKey: ['jira', 'logs', filter],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => jira('listLogs', { filter, cursor: pageParam, limit: compact ? 100 : 50 }),
    getNextPageParam: (p) => p.nextCursor,
    refetchInterval: 5000,
  });
  const all = useMemo(() => logs.data?.pages.flatMap((p) => p.items) ?? [], [logs.data]);
  const errorCount = logs.data?.pages[0]?.errorCount ?? 0;
  const projects = useMemo(() => [...new Set(all.map((l) => l.projectName).filter(Boolean) as string[])].sort(), [all]);
  const rows = all.filter((l) =>
    (projectId == null || l.projectId === projectId) &&
    (status === 'any' || l.result === status) &&
    (project === 'all' || l.projectName === project) &&
    (!q.trim() || `${l.event} ${l.guidance ?? ''} ${l.projectName ?? ''}`.toLowerCase().includes(q.trim().toLowerCase())));
  const shown = compact ? rows.slice(0, 8) : rows;

  const retry = async (l: SyncLog) => {
    setBusy(l.id);
    try {
      const r = await jira('retryLog', l.id);
      toast.show(r.result === 'ok' ? `Retried: ${r.event}` : `Retry ${r.result}: ${r.event}`, r.result === 'ok' ? 'success' : 'error');
    } catch (e) { toast.show((e as Error).message, 'error'); }
    setBusy(null);
    await qc.invalidateQueries({ queryKey: ['jira'] });
  };

  const table = (
    <table className="jr-tbl jr-logs">
      <thead><tr><th>Result</th><th>Event</th>{!projectId && <th>Project</th>}<th>When</th></tr></thead>
      <tbody>
        {shown.map((l) => (
          <tr key={l.id} className={l.result === 'failed' ? 'is-failed' : undefined}>
            <td className="jr-res"><ResultCell log={l} busy={busy === l.id} onRetry={() => retry(l)} /></td>
            <td>
              <div className="jr-evt"><span>{l.event}</span>{keysIn(l.event).map((k) => <JiraChip key={k}>{k}</JiraChip>)}</div>
              {l.guidance && <div className={l.result === 'failed' ? 'jr-guid' : 'jr-ex'}>{l.result === 'failed' && <Lightbulb size={12} />}<span>{l.guidance}</span></div>}
            </td>
            {!projectId && <td className="jr-fn">{l.projectName ?? '—'}</td>}
            <td className="jr-when"><Ago ms={l.at} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
  const empty = <EmptyState icon={<ScrollText />} title={filter === 'errors' ? 'No errors' : 'No sync activity yet'} text="Events show up here as projects are linked and work items sync." />;
  if (compact) {
    return (
      <section className="card" style={{ maxWidth: 940 }}>
        <div className="jr-card-h"><h2>Recent activity</h2><span className="jr-ex">The latest sync events for this project. The full list is in workspace settings.</span></div>
        {logs.isSuccess && shown.length === 0 ? <div style={{ padding: 24 }}>{empty}</div> : logs.isSuccess ? table : <div className="jr-card-b"><SkeletonLines lines={3} /></div>}
      </section>
    );
  }
  return (
    <section className="card" style={{ maxWidth: 1060 }}>
      <div className="jr-logbar">
        <SegmentedControl<Filter> aria-label="Filter logs" value={filter} onChange={setFilter}
          options={[{ value: 'all', label: 'All' }, { value: 'errors', label: <>Errors{errorCount > 0 && <span className="jr-count">{errorCount}</span>}</> }]} />
        <Select className="jr-logsel" value={status} onChange={(v) => setStatus(v as typeof status)} aria-label="Result"
          options={[{ value: 'any', label: 'Any result' }, { value: 'ok', label: 'Synced' }, { value: 'skipped', label: 'Skipped' }, { value: 'failed', label: 'Failed' }]} />
        <Select className="jr-logsel" value={project} onChange={setProject} aria-label="Project" options={[{ value: 'all', label: 'All projects' }, ...projects.map((p) => ({ value: p, label: p }))]} />
        <span className="jr-grow" />
        <TextInput className="jr-logsearch" value={q} onChange={(e) => setQ(e.target.value)} leading={<Search size={14} />} placeholder="Search events" aria-label="Search logs" />
      </div>
      {logs.isSuccess && shown.length === 0 ? <div style={{ padding: 32 }}>{empty}</div> : logs.isSuccess ? table : <div className="jr-card-b"><SkeletonLines lines={5} /></div>}
      <div className="jr-logs-foot">
        {logs.hasNextPage && <Button size="sm" variant="secondary" loading={logs.isFetchingNextPage} onClick={() => logs.fetchNextPage()}>Load more</Button>}
        <span>Sync activity across all linked projects, newest first. Logs are kept for 30 days.</span>
      </div>
    </section>
  );
}
