import { useState, type ReactNode } from 'react';
import { AlertCircle } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Navigate, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import { Banner } from '../ui/Banner';
import { Button } from '../ui/Button';
import { JiraMark } from '../ui/BrandIcons';
import { Skeleton } from '../ui/Skeleton';
import { Tabs } from '../ui/Tabs';
import { useToast } from '../ui/Toast';
import { siteHost, Tag } from '../integrations/jira/common';
import { MappingsTab } from '../integrations/jira/MappingsTab';
import { FieldMappingTab } from '../integrations/jira/FieldMappingTab';
import { ProjectSyncRules } from '../integrations/jira/SyncRulesTab';
import { JiraScopeProvider } from '../integrations/jira/scope';
import { ProjectWorkItem } from './ProjectWorkItem';
import { CONNECTION_KEY, getProjectLink, linkProject, PROJECT_LINK_KEY, useRlConnection, type RlConnectionView, type RlProjectLink } from './api';

/** Routes of the project tab (a MemoryRouter; the shared tabs' "Go to Mappings" links point here). */
export const PROJECT_BASE = '/project/jira';

/** A centred card: the Jira mark, a status tag, a title, text and actions. */
function Hero({ tag, title, children, testId }: { tag: ReactNode; title: string; children?: ReactNode; testId: string }) {
  return (
    <div className="card jr-unlinked" data-testid={testId}>
      <span className="jr-hero-logo"><JiraMark size={36} /></span>
      {tag}
      <h2>{title}</h2>
      {children}
    </div>
  );
}

/** What the project tab shows before the project's own mapping: Jira not connected, per-project setup off, or "Link to Jira". */
function Gate({ view, link, projectName, onLinked }: { view: RlConnectionView; link: RlProjectLink | undefined; projectName: string; onLinked: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const site = view.jira.site ? siteHost(view.jira.site) : null;

  if (!view.refold.configured || view.jira.status === 'not_connected') {
    return (
      <Hero testId="rl-project-no-jira" tag={<Tag tone="off">Jira not connected</Tag>} title="Jira isn’t connected for this workspace yet">
        <p>A workspace admin connects Jira on the <b>Jira</b> page in Rocketlane’s left navigation. Then you can link this project here.</p>
      </Hero>
    );
  }
  if (view.setup === 'single') {
    return (
      <div className="jr-proto" data-testid="rl-project-shared">
        <div className="jr-kv-card">
          <p className="jr-flush"><b>This workspace uses one Jira space for all projects.</b> Every project syncs with the same space and mapping, which your admin manages on the Jira page in the left navigation.</p>
        </div>
        <ProjectWorkItem projectName={projectName} />
        <ProjectSyncRules projectName={projectName} />
      </div>
    );
  }
  if (view.setup !== 'per_project') {
    return (
      <Hero testId="rl-project-shared" tag={<Tag tone="off">Set up for all projects</Tag>}
        title={view.setup === 'single' ? 'This workspace uses one Jira space for all projects' : 'Jira isn’t set up for projects yet'}>
        <p>{view.setup === 'single'
          ? 'Every project syncs with the same space and mapping, which your admin manages on the Jira page in the left navigation. There’s nothing to set up for this project.'
          : 'Your admin hasn’t chosen how projects connect to Jira yet. They do that on the Jira page in the left navigation.'}</p>
      </Hero>
    );
  }
  if (!link) return <Skeleton h={220} r={12} />;
  const doLink = async () => {
    setBusy(true);
    try {
      const next = await linkProject();
      qc.setQueryData(PROJECT_LINK_KEY, next);
      toast.show(`${projectName} is linked to Jira. Choose its space and structure.`, 'success');
      onLinked();
    } catch (e) { toast.show((e as Error).message, 'error'); }
    setBusy(false);
  };
  return (
    <Hero testId="rl-project-link" tag={<Tag tone="off">Not linked to Jira</Tag>} title={`Link ${projectName} to Jira`}>
      <p>This project gets its own Jira space and mapping. It uses your workspace’s Jira connection{site ? <> to <b>{site}</b></> : null}, so there’s nothing to log in to.</p>
      <div style={{ marginTop: 12 }}>
        <Button variant="primary" loading={busy} onClick={() => void doLink()} data-testid="rl-project-link-btn">Link to Jira</Button>
      </div>
    </Hero>
  );
}

/** Linked: the project's link, then its own Mappings and Field mapping. */
function LinkedOverview({ view, link, go }: { view: RlConnectionView; link: RlProjectLink; go: (k: string) => void }) {
  const healthy = view.jira.status === 'connected';
  return (
    <div className="jr-proto" data-testid="rl-project-linked">
      {!healthy && <Banner tone="warning" icon={<span />}>Jira is disconnected for this workspace, so syncing is paused. A workspace admin can reconnect it on the Jira page.</Banner>}
      <div className="jr-sec">
      <h2>Jira link</h2>
      <div className="jr-kv-card" data-testid="rl-project-link-card">
        <dl className="jr-kv">
          <dt>Status</dt><dd><span className={`jr-dot ${healthy ? 'is-ok' : 'is-bad'}`} />{healthy ? 'Linked' : 'Linked · Jira disconnected'}</dd>
          <dt>Jira site</dt><dd>{view.jira.site ? siteHost(view.jira.site) : <span className="jr-muted">Unknown</span>}</dd>
          <dt>Refold config ID</dt><dd><code>{link.configId}</code></dd>
          {link.linkedAt && <><dt>Linked</dt><dd>{new Date(link.linkedAt).toLocaleString()}</dd></>}
        </dl>
      </div>
      </div>
      <div className="jr-proto-actions">
        <Button variant="primary" onClick={() => go('mappings')}>Set up Mappings</Button>
        <Button variant="secondary" onClick={() => go('field-mapping')}>Field mapping</Button>
      </div>
    </div>
  );
}

function ProjectJiraScreen({ projectName }: { projectName: string }) {
  const { tab = 'link' } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const conn = useRlConnection();
  const view = conn.data;
  const perProject = !!view && view.refold.configured && view.setup === 'per_project' && view.jira.status !== 'not_connected';
  const linkQ = useQuery({ queryKey: PROJECT_LINK_KEY, queryFn: getProjectLink, enabled: perProject, retry: false });
  const link = linkQ.data;
  const go = (k: string) => nav(`${PROJECT_BASE}/${k === 'link' ? '' : k}`);

  const linked = perProject && !!link?.linked;
  const tabs = [{ key: 'link', label: 'Jira link' }, ...(linked ? [{ key: 'mappings', label: 'Mappings' }, { key: 'field-mapping', label: 'Field mapping' }, { key: 'sync-rules', label: 'Sync rules' }] : [])];
  if (conn.isSuccess && (!perProject || linkQ.isSuccess) && !tabs.some((t) => t.key === tab)) return <Navigate to={PROJECT_BASE} replace />;

  const error = conn.error ?? linkQ.error;
  let body;
  if (error) {
    body = (
      <div className="jr-proto">
        <Banner tone="danger" icon={<AlertCircle size={16} />}>Could not load this project’s Jira link. {(error as Error).message}</Banner>
        <div><Button variant="secondary" onClick={() => void qc.invalidateQueries({ queryKey: conn.error ? CONNECTION_KEY : PROJECT_LINK_KEY })}>Try again</Button></div>
      </div>
    );
  } else if (!view) body = <div className="jr-proto"><Skeleton h={220} r={12} /></div>;
  else if (!linked) body = <div className="jr-proto"><Gate view={view} link={link} projectName={projectName} onLinked={() => go('mappings')} /></div>;
  else if (tab === 'mappings') body = <MappingsTab />;
  else if (tab === 'field-mapping') body = <FieldMappingTab />;
  else if (tab === 'sync-rules') body = <div className="jr-proto"><ProjectSyncRules projectName={projectName} /></div>;
  else body = <LinkedOverview view={view} link={link!} go={go} />;

  return (
    <div className="rl-app jr-page jr-proto-page" data-testid="rl-app-project-jira">
      <header className="jr-proto-head">
        <h1>Jira</h1>
        <p>{perProject
          ? <>Link <b>{projectName}</b> to its own Jira space, and choose how its phases, tasks, subtasks and fields sync.</>
          : <>How <b>{projectName}</b> syncs with Jira.</>}</p>
      </header>
      {linked && <Tabs variant="plain" activeKey={tab} onChange={go} items={tabs} />}
      <div className="jr-body">{body}</div>
    </div>
  );
}

/** Rocketlane app, project tab: one project's own Jira link and mapping ("Each project connects to its own space"). */
export function ProjectJiraApp({ projectName }: { projectName: string }) {
  return (
    <JiraScopeProvider value={{ projectName, mappingsPath: `${PROJECT_BASE}/mappings` }}>
      <Routes>
        <Route path={`${PROJECT_BASE}/:tab?`} element={<ProjectJiraScreen projectName={projectName} />} />
        <Route path="*" element={<Navigate to={PROJECT_BASE} replace />} />
      </Routes>
    </JiraScopeProvider>
  );
}
