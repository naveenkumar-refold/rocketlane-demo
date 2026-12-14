import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { JiraMark } from '../../ui/BrandIcons';
import { PageHeader } from '../../ui/PageHeader';
import { Tabs } from '../../ui/Tabs';
import { ConnectionTab } from '../../integrations/jira/ConnectionTab';
import { LogsView } from '../../integrations/jira/LogsView';
import { useJira } from '../../integrations/jira/rpc';
import { WorkspaceMapping } from '../../integrations/jira/WorkspaceMapping';
import { siteHost } from '../../integrations/jira/common';

/** Settings → Integrations → Advanced Jira: Connection · Mapping (setup 1 only) · Logs. */
export function AdvancedJiraScreen() {
  const { tab = 'connection' } = useParams();
  const nav = useNavigate();
  const q = useJira('getConnection', []);
  const conn = q.data ?? null;
  const tabs = [{ key: 'connection', label: 'Connection' }, ...(conn?.setup === 'single' ? [{ key: 'mapping', label: 'Mapping' }] : []), { key: 'logs', label: 'Logs' }];
  const go = (k: string) => nav(`/settings/integrations/advanced-jira/${k === 'connection' ? '' : k}`);
  if (q.isSuccess && !tabs.some((t) => t.key === tab)) return <Navigate to="/settings/integrations/advanced-jira" replace />;
  return (
    <div className="stack">
      <PageHeader back={<Link to="/settings/integrations">Integrations</Link>} icon={<JiraMark size={20} />} title="Advanced Jira"
        subtitle="Link Rocketlane projects to Jira spaces, sync tasks and fields both ways, and keep everything set up in one place." />
      <div className="scroll jr-page">
        <Tabs variant="plain" activeKey={tab} onChange={go} items={tabs} />
        <div className="jr-body">
          {!q.isSuccess ? <div className="jr-skel" />
            : tab === 'connection' ? <ConnectionTab conn={conn} goTab={go} />
            : tab === 'mapping' ? <WorkspaceMapping site={siteHost(conn?.site ?? '')} />
            : <LogsView />}
        </div>
      </div>
    </div>
  );
}
