import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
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
import { SyncRulesTab } from '../../integrations/jira/SyncRulesTab';
import { jira, useJira, useJiraRefresh } from '../../integrations/jira/rpc';
import { siteHost } from '../../integrations/jira/common';
import { ConnectJiraSection, JiraConnectionCard, SetupChoice, setupSavedMessage } from '../../integrations/jira/ConnectionParts';

const BASE = '/settings/integrations/jira';
const OLD_TABS: Record<string, string> = { mapping: 'mappings', project: 'mappings', refold: 'mappings' };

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
      toast.show(setupSavedMessage(setup), 'success');
      onSaved(setup);
    } catch (e) { toast.show((e as Error).message, 'error'); }
    setBusy(false);
  };

  return (
    <div className="jr-proto" data-testid="jira-connected">
      {conn.status === 'token_error' && <div className="jr-banner"><Banner tone="danger" icon={<span />}>Jira access has expired or was revoked, so syncing is paused for every project. <button type="button" className="jr-link" onClick={reconnect}>Reconnect</button> to resume.</Banner></div>}
      {conn.status === 'disconnected' && <div className="jr-banner"><Banner tone="warning" icon={<span />}>Jira is disconnected, so syncing is paused for every project. <button type="button" className="jr-link" onClick={reconnect}>Reconnect</button> to resume.</Banner></div>}
      <JiraConnectionCard
        healthy={healthy}
        statusLabel={healthy ? 'Connected' : conn.status === 'token_error' ? 'Needs reconnect' : 'Disconnected'}
        account={account?.identifier ?? conn.accountEmail}
        site={siteHost(conn.site)}
        permissions={conn.permissionsOk ? <><Check size={14} className="jr-ok" />Can create and edit work items in linked spaces</> : <span className="jr-muted">Unavailable until you reconnect</span>}
        onReconnect={reconnect}
        onDisconnect={disconnect}
      />
      <div className="jr-divider" role="separator" />
      <SetupChoice value={setup} onChange={setSetup} />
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
  const tabs = [{ key: 'connection', label: 'Connection' }, ...(conn && single ? [{ key: 'mappings', label: 'Mappings' }, { key: 'field-mapping', label: 'Field mapping' }, { key: 'sync-rules', label: 'Sync rules' }] : []), { key: 'logs', label: 'Logs' }];
  if (q.isSuccess && !tabs.some((t) => t.key === tab)) return <Navigate to={BASE} replace />;

  let body;
  if (!q.isSuccess) body = <div className="jr-proto"><Skeleton h={120} r={10} /><Skeleton h={180} r={10} /></div>;
  else if (tab === 'logs') body = <LogsView />;
  else if (tab === 'mappings') body = <MappingsTab />;
  else if (tab === 'field-mapping') body = <FieldMappingTab />;
  else if (tab === 'sync-rules') body = <SyncRulesTab />;
  else if (!conn) {
    body = rf.activeRefold
      ? <div className="jr-proto"><Banner tone="info" icon={<span />}>Jira is connected in Refold. Rocketlane is picking the connection up; this page refreshes by itself.</Banner></div>
      : <ConnectJiraSection onConnect={() => rf.connect()}>{rf.modals}</ConnectJiraSection>;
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
