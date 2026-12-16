import { useEffect, useState } from 'react';
import { ArrowRight, Check } from 'lucide-react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import type { Connection, SetupMode } from '@rl/shared';
import { JiraMark } from '../../ui/BrandIcons';
import { Banner } from '../../ui/Banner';
import { Button } from '../../ui/Button';
import { Skeleton } from '../../ui/Skeleton';
import { Tabs } from '../../ui/Tabs';
import { useToast } from '../../ui/Toast';
import { useJiraRefold, type JiraRefold } from '../../integrations/jira/RefoldConnection';
import { LogsView } from '../../integrations/jira/LogsView';
import { MappingsTab } from '../../integrations/jira/MappingsTab';
import { FieldMappingTab } from '../../integrations/jira/FieldMappingTab';
import { jira, useJira, useJiraRefresh } from '../../integrations/jira/rpc';
import { siteHost } from '../../integrations/jira/common';

const BASE = '/settings/integrations/jira';
const OLD_TABS: Record<string, string> = { mapping: 'mappings', project: 'mappings', refold: 'mappings' };

/** Not connected (prototype slide 1): one connection for the workspace; "Log in to Jira" opens Refold's connect (Site Name, then Atlassian). */
function ConnectSection({ rf }: { rf: JiraRefold }) {
  return (
    <div className="jr-proto" data-testid="jira-connect-panel">
      <div className="jr-sec">
        <h2>Connect to Jira</h2>
        <p className="jr-lead">One Jira connection is used by every project in this workspace. You’ll choose the Jira site on the next screen.</p>
        <button type="button" className="jr-btn-black" onClick={() => rf.connect()}>Log in to Jira <ArrowRight size={15} /></button>
      </div>
      <div className="jr-divider" role="separator" />
      <div className="jr-skel-stack" aria-hidden><Skeleton h={40} r={8} /><Skeleton h={40} r={8} /><div className="jr-skel-row"><Skeleton h={40} r={8} /><Skeleton h={40} r={8} /></div></div>
      {rf.modals}
    </div>
  );
}

/** Connected (prototype slide 3): connection details, Reconnect · Disconnect, and "How projects connect to Jira" with Save changes. */
function ConnectedSection({ conn, rf, onSaved }: { conn: Connection; rf: JiraRefold; onSaved: (mode: SetupMode) => void }) {
  const toast = useToast();
  const refresh = useJiraRefresh();
  const [setup, setSetup] = useState<SetupMode | null>(conn.setup ?? null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setSetup(conn.setup ?? null); }, [conn.setup]);
  const account = rf.accounts[0];
  const healthy = conn.status === 'connected';
  const reconnect = () => rf.connect(account, true);
  const disconnect = () => (rf.hasRefold ? rf.disconnect(account) : rf.disconnect(undefined, false));

  const save = async () => {
    if (!setup) return;
    setBusy(true);
    try {
      await jira('setSetup', setup);
      await refresh();
      if (setup === 'per_project') toast.show('Saved. Project owners can now set up Jira on their project’s Jira page.', 'success');
      else toast.show('Saved. Set up the mapping for every project.', 'success');
      onSaved(setup);
    } catch (e) { toast.show((e as Error).message, 'error'); }
    setBusy(false);
  };
  const opt = (v: SetupMode, title: string, desc: string) => (
    <label className="jr-radio-row" key={v}>
      <input type="radio" name="jr-setup" checked={setup === v} onChange={() => setSetup(v)} />
      <span><span className="jr-radio-t">{title}</span><span className="jr-radio-s">{desc}</span></span>
    </label>
  );

  return (
    <div className="jr-proto" data-testid="jira-connected">
      {conn.status === 'token_error' && <div className="jr-banner"><Banner tone="danger" icon={<span />}>Jira access has expired or was revoked, so syncing is paused for every project. <button type="button" className="jr-link" onClick={reconnect}>Reconnect</button> to resume.</Banner></div>}
      {conn.status === 'disconnected' && <div className="jr-banner"><Banner tone="warning" icon={<span />}>Jira is disconnected, so syncing is paused for every project. <button type="button" className="jr-link" onClick={reconnect}>Reconnect</button> to resume.</Banner></div>}
      <div className="jr-sec">
        <h2>Connection</h2>
        <div className="jr-kv-card" data-testid="jira-connection-card">
          <dl className="jr-kv">
            <dt>Status</dt><dd><span className={`jr-dot ${healthy ? 'is-ok' : 'is-bad'}`} />{healthy ? 'Connected' : conn.status === 'token_error' ? 'Needs reconnect' : 'Disconnected'}</dd>
            <dt>Jira account</dt><dd>{account?.identifier ?? conn.accountEmail}</dd>
            <dt>Jira site</dt><dd>{siteHost(conn.site)}</dd>
            <dt>Permissions</dt><dd>{conn.permissionsOk ? <><Check size={14} className="jr-ok" />Can create and edit work items in linked spaces</> : <span className="jr-muted">Unavailable until you reconnect</span>}</dd>
          </dl>
        </div>
        <div className="jr-conn-links">
          <button type="button" className="jr-link" onClick={reconnect}>Reconnect</button>
          <span className="jr-muted">·</span>
          <button type="button" className="jr-link is-danger" onClick={disconnect}>Disconnect</button>
        </div>
      </div>
      <div className="jr-divider" role="separator" />
      <div className="jr-sec" id="jr-setup">
        <h2>How projects connect to Jira</h2>
        <p className="jr-lead">Choose one. You can change it later; projects already linked keep their link.</p>
        <div className="jr-radios">
          {opt('single', 'One space for all projects', 'Every project links to the same Jira space, using one mapping you set up here. Each project usually becomes an Epic.')}
          {opt('per_project', 'Each project connects to its own space', 'Project owners choose a space and map phases, tasks and subtasks on their project’s Jira page.')}
        </div>
      </div>
      <div className="jr-divider" role="separator" />
      <div className="jr-proto-actions">
        <Button variant="primary" disabled={!setup || setup === conn.setup} loading={busy} onClick={() => void save()} data-testid="jira-setup-save">Save changes</Button>
      </div>
      {rf.modals}
    </div>
  );
}

/** Settings → Integrations → Jira, as in the prototype: Connection · Mappings · Field mapping (after "One space for all projects" is saved) · Logs. */
export function AdvancedJiraScreen() {
  const { tab = 'connection' } = useParams();
  const nav = useNavigate();
  const q = useJira('getConnection', []);
  const conn = q.data ?? null;
  const rf = useJiraRefold();
  const go = (k: string) => nav(`${BASE}/${k === 'connection' ? '' : k}`);
  if (OLD_TABS[tab]) return <Navigate to={`${BASE}/${OLD_TABS[tab]}`} replace />;

  const single = conn?.setup === 'single';
  const tabs = [{ key: 'connection', label: 'Connection' }, ...(conn && single ? [{ key: 'mappings', label: 'Mappings' }, { key: 'field-mapping', label: 'Field mapping' }] : []), { key: 'logs', label: 'Logs' }];
  if (q.isSuccess && !tabs.some((t) => t.key === tab)) return <Navigate to={BASE} replace />;

  let body;
  if (!q.isSuccess) body = <div className="jr-proto"><Skeleton h={120} r={10} /><Skeleton h={180} r={10} /></div>;
  else if (tab === 'logs') body = <LogsView />;
  else if (tab === 'mappings') body = <MappingsTab />;
  else if (tab === 'field-mapping') body = <FieldMappingTab />;
  else if (!conn) {
    body = rf.activeRefold
      ? <div className="jr-proto"><Banner tone="info" icon={<span />}>Jira is connected in Refold. Rocketlane is picking the connection up; this page refreshes by itself.</Banner></div>
      : <ConnectSection rf={rf} />;
  } else body = <ConnectedSection conn={conn} rf={rf} onSaved={(m) => { if (m === 'single') go('mappings'); }} />;

  return (
    <div className="stack">
      <div className="scroll jr-page jr-proto-page">
        <header className="jr-proto-head">
          <Link to="/settings/integrations" className="jr-crumb">Integrations</Link>
          <h1><JiraMark size={22} /> Jira</h1>
          <p>Link Rocketlane projects to Jira spaces, sync tasks and fields both ways, and keep everything set up in one place.</p>
        </header>
        <Tabs variant="plain" activeKey={tab} onChange={go} items={tabs} />
        <div className="jr-body">{body}</div>
      </div>
    </div>
  );
}
