import { AlertCircle } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { Navigate, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import { Banner } from '../ui/Banner';
import { Button } from '../ui/Button';
import { Skeleton } from '../ui/Skeleton';
import { Tabs } from '../ui/Tabs';
import { useJiraRefold } from '../integrations/jira/RefoldConnection';
import { MappingsTab } from '../integrations/jira/MappingsTab';
import { FieldMappingTab } from '../integrations/jira/FieldMappingTab';
import { SyncRulesTab } from '../integrations/jira/SyncRulesTab';
import { CONNECTION_KEY, getConnection, useRlConnection } from './api';
import { ConnectionTab } from './ConnectionTab';

/** Same paths as the web app's Jira page, so links inside the shared tabs (e.g. "Go to Mappings") keep working in the MemoryRouter. */
export const BASE = '/settings/integrations/jira';

/** Rocketlane app: Jira settings. Connection · Mappings · Field mapping · Sync rules (the last three once "One space for all projects" is saved). */
function JiraSettingsScreen() {
  const { tab = 'connection' } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const q = useRlConnection();
  const view = q.data;
  const rf = useJiraRefold({
    isConnected: async () => (await getConnection()).jira.status === 'connected',
    refreshKeys: [CONNECTION_KEY, ['refold']],
  });
  const go = (k: string) => nav(`${BASE}/${k === 'connection' ? '' : k}`);

  const single = view?.setup === 'single' && view.jira.status !== 'not_connected';
  const tabs = [{ key: 'connection', label: 'Connection' }, ...(single ? [{ key: 'mappings', label: 'Mappings' }, { key: 'field-mapping', label: 'Field mapping' }, { key: 'sync-rules', label: 'Sync rules' }] : [])];
  if (q.isSuccess && !tabs.some((t) => t.key === tab)) return <Navigate to={BASE} replace />;

  let body;
  if (q.isError) {
    body = (
      <div className="jr-proto">
        <Banner tone="danger" icon={<AlertCircle size={16} />}>Could not load the Jira connection. {(q.error as Error).message}</Banner>
        <div><Button variant="secondary" onClick={() => void qc.invalidateQueries({ queryKey: CONNECTION_KEY })}>Try again</Button></div>
      </div>
    );
  } else if (!view) body = <div className="jr-proto"><Skeleton h={120} r={10} /><Skeleton h={180} r={10} /></div>;
  else if (tab === 'mappings') body = <MappingsTab />;
  else if (tab === 'field-mapping') body = <FieldMappingTab />;
  else if (tab === 'sync-rules') body = <SyncRulesTab />;
  else body = <ConnectionTab view={view} rf={rf} onSaved={(m) => { if (m === 'single') go('mappings'); }} />;

  return (
    <div className="rl-app jr-page jr-proto-page" data-testid="rl-app-jira">
      <header className="jr-proto-head">
        <h1>Jira</h1>
        <p>Link Rocketlane projects to Jira spaces, sync tasks and fields both ways, and keep everything set up in one place.</p>
      </header>
      <Tabs variant="plain" activeKey={tab} onChange={go} items={tabs} />
      <div className="jr-body">{body}</div>
    </div>
  );
}

export function JiraSettingsApp() {
  return (
    <Routes>
      <Route path={`${BASE}/:tab?`} element={<JiraSettingsScreen />} />
      <Route path="*" element={<Navigate to={BASE} replace />} />
    </Routes>
  );
}
