import { useState } from 'react';
import { AlertCircle, CloudOff, UploadCloud } from 'lucide-react';
import { Button } from '../../ui/Button';
import { EmptyState } from '../../ui/EmptyState';
import { Skeleton } from '../../ui/Skeleton';
import { Tooltip } from '../../ui/Tooltip';
import { useToast } from '../../ui/Toast';
import { relTime } from '../../screens/settings/webhooks/api';
import { overviewUnavailable, pushJiraConfigs, useJiraOverview, type JiraOverviewConfig } from './refold';

const PILL = { synced: 'Synced', 'local-only': 'Local only', error: 'Error' } as const;

function ConfigRow({ c }: { c: JiraOverviewConfig }) {
  const name = c.scope === 'workspace' ? 'Workspace default' : c.projectName ?? `Project ${c.projectId}`;
  const neverPushed = c.pushStatus === 'local-only' && !c.lastPushedAt;
  const pill = neverPushed
    ? <span className="jr-rf-pill is-local-only" data-testid="rf-cfg-status-not-pushed">Not pushed yet</span>
    : <span className={`jr-rf-pill is-${c.pushStatus}`} data-testid={`rf-cfg-status-${c.pushStatus}`}>{PILL[c.pushStatus]}</span>;
  return (
    <li data-testid="rf-config-row" data-status={c.pushStatus}>
      <div className="jr-rf-info">
        <strong>{name}</strong>
        <span>{c.scope === 'workspace' ? 'Applies to projects without their own config' : 'Project config'} · <span className="rf-mono">{c.configId}</span>{c.lastPushedAt && ` · Pushed ${relTime(Date.parse(c.lastPushedAt))}`}</span>
      </div>
      {c.pushStatus === 'local-only' && c.missingFields.length > 0
        ? <Tooltip side="top" label={`Missing in Refold: ${c.missingFields.join(', ')}`}>{pill}</Tooltip>
        : c.pushStatus === 'error' && c.error ? <Tooltip side="top" label={c.error}>{pill}</Tooltip> : pill}
      {neverPushed && <p className="jr-rf-hint">Saved here only. Use Push to Refold to send it to Refold now.</p>}
      {c.pushStatus === 'local-only' && c.missingFields.length > 0 && (
        <p className="jr-rf-hint">Declare these fields in the Jira app’s config template in Refold: {c.missingFields.map((f, i) => <span key={f}>{i > 0 && ', '}<code>{f}</code></span>)}</p>
      )}
      {c.pushStatus === 'error' && c.error && <p className="jr-rf-hint" style={{ color: 'var(--st-overdue-ink)' }}><AlertCircle size={12} style={{ verticalAlign: -2 }} /> {c.error}</p>}
    </li>
  );
}

/** Tab "Refold mapping": which Refold concept each part of the prototype maps to, and the state of the configs in Refold. */
export function RefoldMappingTab() {
  const q = useJiraOverview();
  const toast = useToast();
  const [pushing, setPushing] = useState(false);

  if (q.isLoading) return <><Skeleton h={80} r={12} /><Skeleton h={260} r={12} /></>;
  if (q.isError || !q.data) {
    return (
      <div className="card" style={{ maxWidth: 940, padding: '32px 20px' }} data-testid="refold-mapping-empty">
        <EmptyState icon={<CloudOff />} title={overviewUnavailable(q.error) ? 'Refold mapping isn’t available on this server yet' : 'Could not load the Refold mapping'}
          text={overviewUnavailable(q.error) ? 'This server doesn’t expose the Jira overview from Refold yet.' : (q.error as Error | null)?.message}
          action={overviewUnavailable(q.error) ? undefined : <Button variant="secondary" onClick={() => void q.refetch()} loading={q.isFetching}>Retry</Button>} />
      </div>
    );
  }
  const o = q.data;
  const push = async () => {
    setPushing(true);
    try { await pushJiraConfigs(); toast.show('Pushed Jira configs to Refold', 'success'); await q.refetch(); }
    catch (e) { toast.show((e as Error).message, 'error'); }
    setPushing(false);
  };
  return (
    <div className="jr-rfmap" data-testid="refold-mapping">
      <div className="jr-rfmap-head">
        <h2>Refold mapping</h2>
        <span className={`jr-rf-backend is-${o.backend}`} data-testid="rf-backend">{o.backend === 'refold' ? 'Jira via Refold actions' : 'Fake Jira (mock)'}</span>
        <span className="jr-grow" />
        <Button variant="success" leading={<UploadCloud size={15} />} loading={pushing} onClick={() => void push()}>Push to Refold</Button>
      </div>
      <section className="card" aria-label="Concept mapping">
        <table className="jr-rf-table">
          <thead><tr><th>Prototype concept</th><th>Refold concept</th><th>Where it lives</th></tr></thead>
          <tbody>
            {o.concepts.map((c) => <tr key={c.key} data-testid="rf-concept-row"><td>{c.prototype}</td><td>{c.refold}</td><td><code>{c.location}</code></td></tr>)}
          </tbody>
        </table>
      </section>
      <section className="card" aria-label="Configs in Refold">
        <div className="jr-card-h"><h2>Configs in Refold</h2><span className="jr-ex">Workspace default plus one per linked project</span></div>
        {o.configs.length === 0
          ? <p style={{ margin: 0, padding: '16px 20px', color: 'var(--text-muted)' }}>No configs yet. Set up the mapping and link a project, then push.</p>
          : <ul className="jr-rf-cfgs">{o.configs.map((c) => <ConfigRow key={c.configId} c={c} />)}</ul>}
      </section>
    </div>
  );
}
