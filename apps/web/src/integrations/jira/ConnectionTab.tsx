import { useState } from 'react';
import { Check, RefreshCw, Unplug } from 'lucide-react';
import type { Connection, SetupMode } from '@rl/shared';
import { Banner } from '../../ui/Banner';
import { Button } from '../../ui/Button';
import { useToast } from '../../ui/Toast';
import { Ago, fmtTime, JrSection } from './common';
import { SetupDiagram } from './parts';
import { jira, useJiraRefresh } from './rpc';
import { useJiraOverview } from './refold';
import { ConnectJiraPanel, RefoldConnections, type JiraRefold } from './RefoldConnection';

export function ConnectionTab({ conn, goTab, rf }: { conn: Connection | null; goTab: (tab: string) => void; rf: JiraRefold }) {
  const toast = useToast();
  const refresh = useJiraRefresh();
  const [setup, setSetup] = useState<SetupMode | null>(conn?.setup ?? null);
  const [busy, setBusy] = useState(false);
  const ov = useJiraOverview();
  const project = ov.data?.mode === 'live' ? ov.data.project : null;

  if (!conn) {
    if (!rf.activeRefold) return <ConnectJiraPanel rf={rf} />;
    return (
      <>
        <div className="jr-banner"><Banner tone="info" icon={<span />}>Jira is connected in Refold. Rocketlane is still picking the connection up; this page refreshes by itself.</Banner></div>
        <section className="card" style={{ maxWidth: 940 }}><div className="jr-card-h"><h2>Refold connection</h2></div><RefoldConnections rf={rf} /></section>
        {rf.modals}
      </>
    );
  }

  const reconnect = () => rf.connect(rf.accounts[0], true);
  const commit = async () => {
    if (!setup) return;
    setBusy(true);
    try {
      await jira('setSetup', setup);
      await refresh();
      if (setup === 'single') goTab('mapping');
      else toast.show('Saved. Project owners can now set up Jira on their project’s Jira page.', 'success');
    } catch (e) { toast.show((e as Error).message, 'error'); }
    setBusy(false);
  };
  const choice = (v: SetupMode, title: string, desc: string, badge?: string) => (
    <label key={v} className={`jr-choice${setup === v ? ' is-on' : ''}`}>
      <input type="radio" name="jr-setup" checked={setup === v} onChange={() => setSetup(v)} />
      <span className="jr-choice-h"><span className="jr-choice-t">{title}</span>{badge && <span className="jr-badge">{badge}</span>}<span className={`jr-radio${setup === v ? ' is-on' : ''}`} /></span>
      <SetupDiagram kind={v} />
      <span className="jr-choice-s">{desc}</span>
    </label>
  );

  return (
    <>
      {conn.status === 'token_error' && (
        <div className="jr-banner"><Banner tone="danger" icon={<span />}>Jira access has expired or was revoked, so syncing is paused for every project. <button type="button" className="jr-link" onClick={reconnect}>Reconnect</button> to resume. Nothing is lost: mappings and links are kept.</Banner></div>
      )}
      {conn.status === 'disconnected' && (
        <div className="jr-banner"><Banner tone="warning" icon={<span />}>Jira is disconnected, so syncing is paused for every project. <button type="button" className="jr-link" onClick={reconnect}>Reconnect</button> to resume.</Banner></div>
      )}
      {project && <p className="jr-pj-cap" data-testid="refold-project-caption">Refold project: <b>{project.name}</b></p>}
      <section className="card" style={{ maxWidth: 940 }} data-testid="jira-connection-card">
        <div className="jr-card-h"><h2>{rf.hasRefold ? 'Connection via Refold' : 'Connection'}</h2><span className="jr-grow" />
          {!rf.hasRefold && <>
            <Button size="sm" variant="warning" leading={<RefreshCw size={13} />} onClick={reconnect}>Reconnect</Button>
            <Button size="sm" variant="danger-outline" leading={<Unplug size={13} />} disabled={conn.status === 'disconnected'} onClick={() => rf.disconnect(undefined, false)}>Disconnect</Button>
          </>}
        </div>
        {rf.hasRefold && <RefoldConnections rf={rf} />}
        <div className="jr-card-b">
          <dl className="jr-kv">
            <dt>Connected by</dt><dd>{conn.accountEmail}</dd>
            <dt>Connected since</dt><dd>{fmtTime(conn.connectedAt)}</dd>
            <dt>Permissions</dt><dd>{conn.permissionsOk ? <><Check size={14} className="jr-ok" />Can create and edit work items in linked spaces</> : <span className="jr-muted">Unavailable until you reconnect</span>}</dd>
            <dt>Last successful sync</dt><dd>{conn.lastSuccessAt ? <Ago ms={conn.lastSuccessAt} /> : 'Not yet'}</dd>
          </dl>
        </div>
      </section>
      <JrSection title="How projects connect to Jira" lead="Choose one. You can change it later; projects already linked keep their link." id="jr-setup">
        <div className="jr-choices" style={{ marginTop: 12 }}>
          {choice('single', 'One space for all projects', 'Every project links to the same Jira space, using one mapping you set up here. Each project usually becomes an Epic.', 'Recommended')}
          {choice('per_project', 'Each project connects to its own space', 'Project owners choose a space and map phases, tasks and subtasks on their project’s Jira page.')}
        </div>
      </JrSection>
      {setup === 'per_project' && <div className="jr-info">Project owners set up Jira on each project’s Jira page: the space, the mapping, field mapping and sync rules. Sync activity for every project shows in Logs.</div>}
      <div className="jr-actions">
        <Button variant="primary" disabled={!setup} loading={busy} onClick={commit}>{setup === 'single' ? 'Continue to Mapping' : 'Save changes'}</Button>
      </div>
      {rf.modals}
    </>
  );
}
