import { useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { JiraMark } from '../../ui/BrandIcons';
import { PageHeader } from '../../ui/PageHeader';
import { Skeleton } from '../../ui/Skeleton';
import { Tabs } from '../../ui/Tabs';
import { RefoldProjectTab } from '../../integrations/jira/RefoldProjectTab';
import { useJiraRefold } from '../../integrations/jira/RefoldConnection';
import { ConnectionTab } from '../../integrations/jira/ConnectionTab';
import { LogsView } from '../../integrations/jira/LogsView';
import { SetupStepper, type Step } from '../../integrations/jira/parts';
import { useJira, useLinkedProjects } from '../../integrations/jira/rpc';
import { WorkspaceMapping } from '../../integrations/jira/WorkspaceMapping';
import { connTag, siteHost } from '../../integrations/jira/common';

/** Settings → Integrations → Jira (Advanced sync, connected through Refold): setup stepper, then Connection · Mapping (setup 1 only) · Logs. */
export function AdvancedJiraScreen() {
  const { tab = 'connection' } = useParams();
  const nav = useNavigate();
  const q = useJira('getConnection', []);
  const conn = q.data ?? null;
  const rf = useJiraRefold();
  const wm = useJira('getWorkspaceMapping', [], { enabled: conn?.setup === 'single' });
  const { ready, linked } = useLinkedProjects(Boolean(conn));
  const [editing, setEditing] = useState(false);
  const tabs = [{ key: 'connection', label: 'Connection' }, ...(conn?.setup === 'single' ? [{ key: 'mapping', label: 'Mapping' }] : []), { key: 'logs', label: 'Logs' }, { key: 'refold', label: 'Refold mapping' }];
  const go = (k: string) => nav(`/settings/integrations/jira/${k === 'connection' ? '' : k}`);
  if (tab === 'project') return <Navigate to="/settings/integrations/jira/refold" replace />;   // the project itself is on Settings → Integrations
  if (q.isSuccess && !tabs.some((t) => t.key === tab)) return <Navigate to="/settings/integrations/jira" replace />;

  const single = conn?.setup === 'single';
  const mapped = single ? Boolean(wm.data) : linked.length > 0;
  const steps: Step[] = [
    { key: 'connect', title: 'Connect', sub: conn ? 'Jira connected through Refold' : 'Connect Jira through Refold', done: Boolean(conn), onClick: () => go('connection') },
    { key: 'setup', title: 'Choose setup', sub: conn?.setup ? (single ? 'One space for all projects' : 'A space per project') : 'Shared space or one per project', done: Boolean(conn?.setup), onClick: conn ? () => go('connection') : undefined },
    { key: 'map', title: 'Map', sub: single ? 'Structure, fields and rules' : 'Project owners map on their project', done: mapped, onClick: single ? () => go('mapping') : undefined },
    { key: 'link', title: 'Link a project', sub: linked.length ? `${linked.length} linked` : 'Project settings → Jira', done: linked.length > 0 },
  ];
  const complete = Boolean(conn) && steps.every((s) => s.done);
  const settled = q.isSuccess && (!conn || ready) && (single ? wm.isSuccess : true);
  const showStepper = settled && (!complete || editing);

  return (
    <div className="stack">
      <PageHeader back={<Link to="/settings/integrations">Integrations</Link>} icon={<JiraMark size={22} />} title="Jira"
        subtitle={<span className="jr-head-meta">{q.isSuccess ? connTag(conn) : <Skeleton w={90} h={22} r={11} />}{conn && <>· <span className="jr-site">{siteHost(conn.site)}</span></>}</span>} />
      <div className="scroll jr-page">
        <div className="jr-body" style={{ paddingBottom: 12 }}>
          {settled && complete && !editing && (
            <div className="card jr-done-bar" data-testid="jira-setup-complete">
              <span className="jr-done-ic"><CheckCircle2 size={16} /></span>
              <span><b>Setup complete</b> · {single ? 'One space for all projects' : 'A space for each project'} · {linked.length} {linked.length === 1 ? 'project' : 'projects'} linked</span>
              <span style={{ flex: 1 }} />
              <button type="button" className="jr-link" onClick={() => setEditing(true)}>Edit</button>
            </div>
          )}
          {showStepper && <SetupStepper steps={steps} />}
        </div>
        <Tabs variant="plain" activeKey={tab} onChange={go} items={tabs} />
        <div className="jr-body">
          {!q.isSuccess ? <><Skeleton h={120} r={12} /><Skeleton h={180} r={12} /></>
            : tab === 'connection' ? <ConnectionTab conn={conn} goTab={go} rf={rf} />
            : tab === 'mapping' ? <WorkspaceMapping site={siteHost(conn?.site ?? '')} />
            : tab === 'refold' ? <RefoldProjectTab part="mapping" />
            : <LogsView />}
        </div>
      </div>
    </div>
  );
}
