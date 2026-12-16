import { useMemo, useState } from 'react';
import { AlertCircle, ArrowRight, CloudOff, Plug, RefreshCw, Settings2, Unplug, UploadCloud } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Banner } from '../../ui/Banner';
import { Button } from '../../ui/Button';
import { EmptyState } from '../../ui/EmptyState';
import { Modal } from '../../ui/Modal';
import { Select } from '../../ui/Select';
import { Skeleton } from '../../ui/Skeleton';
import { StatusPill } from '../../ui/StatusPill';
import { Toggle } from '../../ui/Toggle';
import { Tooltip } from '../../ui/Tooltip';
import { useToast } from '../../ui/Toast';
import { useRun } from '../../data/hooks';
import { AppIcon } from '../../screens/settings/integrations/AppIcon';
import { ConnectAppModal } from '../../screens/settings/integrations/ConnectAppModal';
import { authLabel, disconnectApp, type ConnectedAccount, type RefoldApp } from '../../screens/settings/integrations/api';
import { relTime } from '../../screens/settings/webhooks/api';
import { overviewUnavailable, pushJiraConfigs, useJiraOverview, type JiraOverviewConfig, type ProjectBinding } from './refold';
import { ProjectFieldControl, same } from './ProjectFieldControl';
import {
  projectUnavailable, saveProjectConfig, setWorkflowEnabled, useRefoldProject, useSetProjectView,
  type ProjectApp, type ProjectConnection, type ProjectField, type ProjectWorkflow, type RefoldProjectView,
} from './refoldProject';

export const JIRA_PAGE = '/settings/integrations/jira';
const PILL = { synced: 'Synced', 'local-only': 'Local only', error: 'Error' } as const;
const ACCESS: Record<string, string> = { multi_tenant: 'Multi-tenant', single_tenant: 'Single-tenant' };
const accessLabel = (a: string) => ACCESS[a] ?? a.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const when = (iso: string | null) => (iso && !Number.isNaN(Date.parse(iso)) ? relTime(Date.parse(iso)) : '—');

/** The Refold app shape ConnectAppModal wants, built from a project app. */
const asRefoldApp = (a: ProjectApp): RefoldApp => ({
  slug: a.slug, name: a.name, icon: a.icon, auth_type: a.authType, connected: a.connected, has_multi_auth_enabled: a.connections.length > 1,
  connected_accounts: a.connections.map((c) => ({ connection_id: c.connectionId, identifier: c.identifier, auth_profile_name: c.profileName, status: c.status, connectedAt: c.connectedAt })),
});
const asAccount = (c: ProjectConnection): ConnectedAccount => ({ connection_id: c.connectionId, identifier: c.identifier, auth_profile_name: c.profileName, status: c.status, connectedAt: c.connectedAt });
const isActive = (c: ProjectConnection) => c.status == null || c.status === 'active';
const chosen = (a: ProjectApp) => a.connections.find((c) => c.connectionId === a.selectedConnectionId) ?? a.connections[0];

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
        <p className="jr-rf-hint">Add these to the project in Refold: {c.missingFields.map((f, i) => <span key={f}>{i > 0 && ', '}<code>{f}</code></span>)}</p>
      )}
      {c.pushStatus === 'error' && c.error && <p className="jr-rf-hint" style={{ color: 'var(--st-overdue-ink)' }}><AlertCircle size={12} style={{ verticalAlign: -2 }} /> {c.error}</p>}
    </li>
  );
}

/** Fields grouped by their page ("" = no page), skipping hidden ones. */
function FieldList({ fields, scope, valueOf, onChange, onValid }: {
  fields: ProjectField[]; scope: string; valueOf: (f: ProjectField) => unknown; onChange: (f: ProjectField, v: unknown) => void; onValid: (f: ProjectField, ok: boolean) => void;
}) {
  const shown = fields.filter((f) => !f.hidden);
  const pages = [...new Set(shown.map((f) => f.page ?? ''))];
  return (
    <>
      {pages.map((p) => (
        <div key={p || '_'} className="jr-pf-group">
          {p && <h3 className="jr-pf-page">{p}</h3>}
          {shown.filter((f) => (f.page ?? '') === p).map((f) => (
            <ProjectFieldControl key={f.id} field={f} scope={scope} value={valueOf(f)} onChange={(v) => onChange(f, v)} onValid={(ok) => onValid(f, ok)} />
          ))}
        </div>
      ))}
    </>
  );
}

function AppCard({ app, showSlug, onConnect, onReconnect, onDisconnect, onPick, picking }: {
  app: ProjectApp; showSlug?: boolean; onConnect: () => void; onReconnect: () => void; onDisconnect: () => void; onPick: (id: string) => void; picking: boolean;
}) {
  const cur = chosen(app);
  const stale = app.connected && app.connections.length > 0 && app.connections.every((c) => !isActive(c));
  return (
    <article className="card jr-pj-app" data-testid="rf-project-app" data-app={app.slug} data-connected={app.connected}>
      <header className="jr-pj-app-h">
        <AppIcon app={app} />
        <div className="jr-rf-info">
          <strong>{app.name}</strong>
          <span>{authLabel(app.authType)}{showSlug && <> · <code>{app.slug}</code></>}{app.slug === 'jira' && <> <span className="rf-tag">Advanced sync</span></>}</span>
        </div>
        {!app.connected ? <StatusPill kind="neutral" dot label="Not connected" /> : stale ? <StatusPill kind="blocked" dot label="Needs reconnect" /> : <StatusPill kind="done" dot label="Connected" />}
      </header>
      {app.connected && cur && (
        <p className="jr-pj-conn" data-testid="rf-project-app-conn">
          <b>{cur.identifier ?? 'Connected account'}</b>{[cur.profileName, cur.connectedAt && `Connected ${when(cur.connectedAt)}`].filter(Boolean).map((t) => <span key={t as string}> · {t}</span>)}
        </p>
      )}
      {app.connections.length > 1 && (
        <div className="jr-pj-pick">
          <span className="jr-ex" id={`pick-${app.slug}`}>Connection this project uses</span>
          <Select aria-label={`${app.name} connection`} value={app.selectedConnectionId ?? cur?.connectionId ?? null} disabled={picking} onChange={onPick}
            options={app.connections.map((c) => ({ value: c.connectionId, label: c.identifier ?? c.connectionId, description: c.profileName }))} />
        </div>
      )}
      <footer className="jr-pj-app-f">
        {!app.connected
          ? <Button size="sm" variant="primary" leading={<Plug size={13} />} onClick={onConnect}>Connect</Button>
          : <>
            <Button size="sm" variant="warning" leading={<RefreshCw size={13} />} onClick={onReconnect}>Reconnect</Button>
            <Button size="sm" variant="danger-outline" leading={<Unplug size={13} />} onClick={onDisconnect}>Disconnect</Button>
          </>}
        {app.slug === 'jira' && (
          <Link to={JIRA_PAGE} className="btn btn-secondary btn-sm jr-pj-sync" data-testid="rf-jira-open">Set up sync <ArrowRight size={13} /></Link>
        )}
      </footer>
    </article>
  );
}

type BindingRow = { key: string; prototype: string; location: string; bindings: ProjectBinding[] };

function BindingTable({ rows }: { rows: BindingRow[] }) {
  return (
    <table className="jr-rf-table">
      <thead><tr><th>Prototype concept</th><th>Lives in Refold</th><th>Status</th></tr></thead>
      <tbody>
        {rows.map(({ key, prototype, location, bindings }) => {
          const state = bindings.length === 0 ? 'n/a' : String(bindings.every((b) => b.boundId));
          return (
            <tr key={key} data-testid="rf-binding-row" data-key={key} data-bound={state}>
              <td>{prototype}</td>
              <td>{bindings.length === 0
                ? <code>{location}</code>
                : bindings.map((b) => <div key={b.key}><span className="jr-muted">{b.kind === 'workflow' ? 'Workflow' : 'Config field'}</span> <code>{b.expectedName}</code></div>)}</td>
              <td>{bindings.length === 0
                ? <span className="jr-muted">{/^actions?\b/.test(location) ? 'Refold actions' : 'Kept in Rocketlane'}</span>
                : bindings.map((b) => <div key={b.key}>{b.boundId
                  ? <span className="jr-rf-pill is-synced" data-testid="rf-binding-bound">Bound{b.boundName ? ` · ${b.boundName}` : ''}</span>
                  : <span className="jr-rf-pill is-local-only" data-testid="rf-binding-missing">Add “{b.expectedName}” to the project in Refold</span>}</div>)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/**
 * The Refold project behind the integrations. `project` (Settings → Integrations): header, apps with connect / reconnect / disconnect,
 * config fields and workflows. `mapping` (Jira page, tab "Refold mapping"): how the prototype's concepts bind to the project, the
 * configs in Refold and Push to Refold.
 */
export function RefoldProjectTab({ part = 'project' }: { part?: 'project' | 'mapping' }) {
  const showProject = part === 'project';
  const toast = useToast();
  const qc = useQueryClient();
  const run = useRun();
  const setView = useSetProjectView();
  const ov = useJiraOverview();
  const [configId, setConfigId] = useState<string | undefined>(undefined);
  const pq = useRefoldProject(configId);
  const [drafts, setDrafts] = useState<Record<string, unknown>>({});
  const [bad, setBad] = useState<Set<string>>(new Set());
  const [formKey, setFormKey] = useState(0);
  const [saving, setSaving] = useState(false);
  const [pushing, setPushing] = useState(false);
  const [busyWf, setBusyWf] = useState<string | null>(null);
  const [picking, setPicking] = useState<string | null>(null);
  const [connecting, setConnecting] = useState<{ app: ProjectApp; connection?: ProjectConnection } | null>(null);
  const [removing, setRemoving] = useState<{ app: ProjectApp; connection?: ProjectConnection } | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);

  const v: RefoldProjectView | undefined = pq.data;
  const fKey = (f: ProjectField) => `f:${f.id}`;
  const wKey = (w: ProjectWorkflow, f: ProjectField) => `w:${w.id}:${f.id}`;
  const dirtyOf = (key: string, orig: unknown) => key in drafts && !same(drafts[key], orig);
  const changed = useMemo(() => {
    if (!v) return { fields: {} as Record<string, unknown>, workflows: [] as Array<{ id: string; fields: Record<string, unknown> }>, count: 0 };
    const fields: Record<string, unknown> = {};
    for (const f of v.fields) if (!f.managedBy && dirtyOf(fKey(f), f.value)) fields[f.id] = drafts[fKey(f)];
    const workflows = v.workflows.map((w) => {
      const wf: Record<string, unknown> = {};
      for (const f of w.fields) if (!f.managedBy && dirtyOf(wKey(w, f), f.value)) wf[f.id] = drafts[wKey(w, f)];
      return { id: w.id, fields: wf };
    }).filter((w) => Object.keys(w.fields).length > 0);
    return { fields, workflows, count: Object.keys(fields).length + workflows.reduce((n, w) => n + Object.keys(w.fields).length, 0) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v, drafts]);

  const setDraft = (key: string, val: unknown) => setDrafts((d) => ({ ...d, [key]: val }));
  const setValid = (key: string, ok: boolean) => setBad((s) => { if (ok === !s.has(key)) return s; const n = new Set(s); if (ok) n.delete(key); else n.add(key); return n; });
  const discard = () => { setDrafts({}); setBad(new Set()); setFormKey((k) => k + 1); };
  const switchConfig = (id: string) => { discard(); setConfigId(id); };

  const save = async () => {
    if (!v) return;
    setSaving(true);
    try {
      const next = await saveProjectConfig({ configId: v.configId, fields: changed.fields, workflows: changed.workflows });
      setView(next, configId);
      void qc.invalidateQueries({ queryKey: ['refold', 'jira-overview'] });
      discard();
      toast.show('Saved to the Refold project', 'success');
    } catch (e) { toast.show((e as Error).message, 'error'); }
    setSaving(false);
  };
  const toggleWf = async (w: ProjectWorkflow, enabled: boolean) => {
    if (!v) return;
    setBusyWf(w.id);
    try {
      setView(await setWorkflowEnabled(w.id, enabled, v.configId), configId);
      toast.show(`${w.name} ${enabled ? 'enabled' : 'disabled'}`, 'success');
    } catch (e) { toast.show((e as Error).message, 'error'); }
    setBusyWf(null);
  };
  const pickConnection = async (app: ProjectApp, id: string) => {
    if (!v) return;
    setPicking(app.slug);
    try { setView(await saveProjectConfig({ configId: v.configId, connections: { [app.slug]: id } }), configId); toast.show(`${app.name} connection updated`, 'success'); }
    catch (e) { toast.show((e as Error).message, 'error'); }
    setPicking(null);
  };
  const confirmRemove = async () => {
    if (!removing) return;
    setRemoveBusy(true);
    const ok = await run(() => disconnectApp(removing.app.slug, removing.connection?.connectionId), { success: `${removing.app.name} disconnected` });
    setRemoveBusy(false);
    if (ok !== undefined) setRemoving(null);
  };
  const push = async () => {
    setPushing(true);
    try { await pushJiraConfigs(); toast.show('Pushed Jira configs to Refold', 'success'); await Promise.all([ov.refetch(), pq.refetch()]); }
    catch (e) { toast.show((e as Error).message, 'error'); }
    setPushing(false);
  };

  if (pq.isLoading) return <><Skeleton h={90} r={12} /><Skeleton h={160} r={12} /><Skeleton h={260} r={12} /></>;
  if (pq.isError || !v) {
    const na = projectUnavailable(pq.error);
    return (
      <div className="card" style={{ maxWidth: 940, padding: '32px 20px' }} data-testid="refold-project-empty">
        <EmptyState icon={<CloudOff />} title={na ? 'The Refold project isn’t available on this server yet' : 'Could not load the Refold project'}
          text={na ? 'This server doesn’t expose the Refold project view yet.' : (pq.error as Error | null)?.message}
          action={na ? undefined : <Button variant="secondary" onClick={() => void pq.refetch()} loading={pq.isFetching}>Retry</Button>} />
      </div>
    );
  }

  const p = v.project;
  const bindings = ov.data?.bindings ?? v.bindings;
  const concepts = ov.data?.concepts ?? bindings.map((b) => ({ key: b.key, prototype: b.label, location: '', bindingKeys: [b.key] }));
  const rows: BindingRow[] = concepts.map((c) => ({
    key: c.key, prototype: c.prototype, location: c.location,
    bindings: (c.bindingKeys ?? [c.key]).map((k) => bindings.find((b) => b.key === k)).filter((b): b is ProjectBinding => !!b),
  }));
  const appFor = (slug: string) => v.apps.find((a) => a.slug === slug) ?? { slug, name: slug, icon: undefined };
  const visibleFields = v.fields.filter((f) => !f.hidden);
  const dirty = changed.count > 0;

  return (
    <div className="jr-rfmap" data-testid={showProject ? 'refold-project' : 'refold-mapping'}>
      <div className="jr-rfmap-head">
        <h2>{showProject ? 'Refold project' : 'Refold mapping'}</h2>
        {!showProject && ov.data && <span className={`jr-rf-backend is-${ov.data.backend}`} data-testid="rf-backend">{ov.data.backend === 'refold' ? 'Jira via Refold actions' : 'Fake Jira (mock)'}</span>}
        <span className="jr-grow" />
        {!showProject && ov.data && <Button variant="success" leading={<UploadCloud size={15} />} loading={pushing} onClick={() => void push()}>Push to Refold</Button>}
      </div>

      {v.error && <Banner tone="warning" icon={<AlertCircle size={16} />}>{v.error.message}</Banner>}

      {!showProject ? (
        <p className="jr-rf-hint" data-testid="rf-project-pointer">
          {v.found && p ? <>Apps, config fields and workflows of <b>{p.name}</b> are on </> : <>The Refold project is set up on </>}
          <Link to="/settings/integrations">Settings → Integrations</Link>.
        </p>
      ) : !v.found || !p ? (
        <section className="card" style={{ padding: '28px 20px' }} data-testid="rf-project-notfound">
          <EmptyState icon={<Settings2 />} title="Refold project not found"
            text={<>Looked for {v.lookup.projectId ? <>project id <code>{v.lookup.projectId}</code></> : <>a project named <b>{v.lookup.projectName}</b></>} in {v.mode === 'live' ? 'Refold' : 'the mock Refold'}. Change the project name or pick another one in Configure Refold (Settings → Integrations).</>} />
        </section>
      ) : (
        <>
          <section className="card jr-pj-head" data-testid="rf-project-header" aria-label="Project">
            <div className="jr-pj-head-top">
              <div className="jr-rf-info">
                <strong className="jr-pj-name" data-testid="rf-project-name">{p.name}</strong>
                <span className="rf-mono">{p.slug}</span>
              </div>
              <span className="jr-rf-backend" data-testid="rf-project-env">{cap(p.environment)}</span>
              <span className="jr-rf-backend is-fake" data-testid="rf-project-access">{accessLabel(p.accessType)}</span>
              {p.isPublished ? <StatusPill kind="done" dot label="Published" /> : <StatusPill kind="neutral" dot label="Draft" />}
            </div>
            <div className="jr-pj-head-meta">
              <div className="jr-pj-cfg">
                <span className="jr-ex">Config</span>
                {v.configIds.length > 0
                  ? <Select aria-label="Config" value={v.configId} onChange={switchConfig} options={v.configIds.map((id, i) => ({ value: id, label: id, description: i === 0 ? 'Default' : undefined }))} />
                  : <span className="rf-mono">{v.configId}</span>}
                {v.configIds[0] === v.configId && <span className="jr-pj-default" data-testid="rf-config-default">Default</span>}
              </div>
              <span className="jr-ex">Last updated {when(p.updatedAt)}</span>
            </div>
            {!v.configExists && <p className="jr-rf-hint" data-testid="rf-config-missing">This config has no saved values in Refold yet. Saving creates it.</p>}
          </section>

          <section aria-label="Apps">
            <div className="jr-pj-title"><h2>Apps</h2><span className="jr-ex">{v.apps.length} in this project</span></div>
            {v.apps.length === 0
              ? <div className="card" style={{ padding: '20px' }}><p className="jr-muted" style={{ margin: 0 }}>This project has no apps.</p></div>
              : <div className="jr-pj-apps">{v.apps.map((a) => (
                <AppCard key={a.slug} app={a} showSlug={v.apps.filter((x) => x.name === a.name).length > 1} picking={picking === a.slug}
                  onConnect={() => setConnecting({ app: a })}
                  onReconnect={() => setConnecting({ app: a, connection: chosen(a) })}
                  onDisconnect={() => setRemoving({ app: a, connection: chosen(a) })}
                  onPick={(id) => void pickConnection(a, id)} />
              ))}</div>}
          </section>

          <div key={formKey} className="jr-pj-forms">
            <section className="card" aria-label="Config fields">
              <div className="jr-card-h"><h2>Config fields</h2><span className="jr-ex">{visibleFields.length} {visibleFields.length === 1 ? 'field' : 'fields'}</span></div>
              <div className="jr-card-b jr-pf-list">
                {visibleFields.length === 0
                  ? <p className="jr-muted" style={{ margin: 0 }}>This project declares no config fields.</p>
                  : <FieldList fields={v.fields} scope="project" valueOf={(f) => (fKey(f) in drafts ? drafts[fKey(f)] : f.value)}
                    onChange={(f, val) => setDraft(fKey(f), val)} onValid={(f, ok) => setValid(fKey(f), ok)} />}
              </div>
            </section>

            <section aria-label="Workflows">
              <div className="jr-pj-title"><h2>Workflows</h2><span className="jr-ex">{v.workflows.length} in this project</span></div>
              {v.workflows.length === 0
                ? <div className="card" style={{ padding: '24px 20px' }} data-testid="rf-workflows-empty"><p className="jr-muted" style={{ margin: 0 }}>This project has no workflows yet. Workflows built in Refold for this project show up here.</p></div>
                : <div className="jr-pj-wfs">{v.workflows.map((w) => (
                  <article key={w.id} className="card jr-pj-wf" data-testid="rf-project-workflow" data-workflow={w.name} data-enabled={w.enabled}>
                    <header className="jr-pj-wf-h">
                      <div className="jr-rf-info">
                        <strong>{w.name}</strong>
                        {w.description && <span>{w.description}</span>}
                      </div>
                      <span className="jr-pj-icons">{w.associatedApps.map((s) => <Tooltip key={s} side="top" label={appFor(s).name}><span><AppIcon app={appFor(s)} /></span></Tooltip>)}</span>
                      <Toggle label={`Enable ${w.name}`} checked={w.enabled} disabled={busyWf === w.id} onChange={(n) => void toggleWf(w, n)} />
                    </header>
                    {w.fields.some((f) => !f.hidden) && (
                      <div className="jr-card-b jr-pf-list">
                        <FieldList fields={w.fields} scope={`workflow:${w.name}`} valueOf={(f) => (wKey(w, f) in drafts ? drafts[wKey(w, f)] : f.value)}
                          onChange={(f, val) => setDraft(wKey(w, f), val)} onValid={(f, ok) => setValid(wKey(w, f), ok)} />
                      </div>
                    )}
                  </article>
                ))}</div>}
            </section>
          </div>

          <div className="jr-pj-savebar" data-dirty={dirty}>
            <span className="jr-ex">{dirty ? `${changed.count} unsaved ${changed.count === 1 ? 'change' : 'changes'}` : 'No unsaved changes'}</span>
            <span className="jr-grow" />
            <Button variant="secondary" disabled={!dirty || saving} onClick={discard} data-testid="rf-project-discard">Discard</Button>
            <Button variant="primary" disabled={!dirty || bad.size > 0} loading={saving} onClick={() => void save()} data-testid="rf-project-save">Save</Button>
          </div>
        </>
      )}

      {!showProject && <section className="card" aria-label="Concept mapping" data-testid="rf-bindings">
        <div className="jr-card-h"><h2>Concept mapping</h2><span className="jr-ex">Matched to the project by name</span></div>
        {rows.length === 0 ? <p className="jr-muted" style={{ margin: 0, padding: '16px 20px' }}>No concepts to map.</p> : <BindingTable rows={rows} />}
      </section>}
      {!showProject && ov.data && (
        <section className="card" aria-label="Configs in Refold">
          <div className="jr-card-h"><h2>Configs in Refold</h2><span className="jr-ex">Workspace default plus one per linked project</span></div>
          {ov.data.configs.length === 0
            ? <p style={{ margin: 0, padding: '16px 20px', color: 'var(--text-muted)' }}>No configs yet. Set up the mapping and link a project, then push.</p>
            : <ul className="jr-rf-cfgs">{ov.data.configs.map((c) => <ConfigRow key={c.configId} c={c} />)}</ul>}
        </section>
      )}
      {!showProject && ov.isError && !overviewUnavailable(ov.error) && <p className="jr-rf-hint">Could not load the Jira overview: {(ov.error as Error).message}</p>}

      {connecting && <ConnectAppModal app={asRefoldApp(connecting.app)} connection={connecting.connection ? asAccount(connecting.connection) : undefined}
        authProfileId={connecting.app.authProfileId} onClose={() => setConnecting(null)} />}
      <Modal open={!!removing} onClose={() => !removeBusy && setRemoving(null)} title={`Disconnect ${removing?.app.name ?? ''}?`}
        actions={<><Button variant="secondary" onClick={() => setRemoving(null)} disabled={removeBusy}>Cancel</Button><Button variant="danger" leading={<Unplug size={14} />} loading={removeBusy} onClick={() => void confirmRemove()}>Disconnect</Button></>}>
        <p className="rf-confirm">
          {removing?.connection?.identifier ? <><b>{removing.connection.identifier}</b> will be removed from {removing.app.name}. </> : null}
          The project loses access to {removing?.app.name} through Refold until you connect it again.
        </p>
      </Modal>
    </div>
  );
}
