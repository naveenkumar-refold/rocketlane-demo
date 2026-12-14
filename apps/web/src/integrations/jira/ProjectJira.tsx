import { useEffect, useState, type ReactNode } from 'react';
import { ExternalLink, Unlink } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { Mapping, ProjectLink, ProjectLinkPreview } from '@rl/shared';
import { Banner } from '../../ui/Banner';
import { Button } from '../../ui/Button';
import { Modal } from '../../ui/Modal';
import { Radio } from '../../ui/Radio';
import { useToast } from '../../ui/Toast';
import { JiraMark } from '../../ui/BrandIcons';
import { Skeleton } from '../../ui/Skeleton';
import { Ago, JiraChip, jiraUrl, siteHost, Tag } from './common';
import { LogsView } from './LogsView';
import { MappingEditor, useMappingValidation } from './MappingEditor';
import { jira, useJira, useJiraRefresh } from './rpc';
import { WorkItemPicker } from './WorkItemPicker';

const pretty = (line: string): ReactNode => {
  const text = line.replace(/'([^']+)'/g, '“$1”');
  const m = /^Links to (\S+?)([,. ])(.*)$/s.exec(text);
  return m ? <>Links to <b>{m[1]}</b>{m[2]}{m[3]}</> : text;
};

/** Friendly card for a project that isn't linked (yet). */
function UnlinkedCard({ title, text, children }: { title: string; text?: ReactNode; children?: ReactNode }) {
  return (
    <div className="card jr-unlinked" data-testid="jira-unlinked">
      <span className="jr-hero-logo"><JiraMark size={36} /></span>
      <Tag tone="off">Not linked to Jira</Tag>
      <h2>{title}</h2>
      {text && <p>{text}</p>}
      {children}
    </div>
  );
}

/** Project settings → Jira: link / unlink the project and (setup 2) edit its own mapping. */
export function ProjectJira({ projectId, projectName }: { projectId: number; projectName: string }) {
  const toast = useToast();
  const refresh = useJiraRefresh();
  const conn = useJira('getConnection', []);
  const link = useJira('getProjectLink', [projectId]);
  const preview = useJira('previewProjectLink', [projectId], { enabled: link.isSuccess && !link.data });
  const setup = conn.data?.setup ?? null;
  const [unlinking, setUnlinking] = useState(false);
  const site = siteHost(conn.data?.site ?? '');

  if (!conn.isSuccess || !link.isSuccess) return <><Skeleton h={150} r={12} /><Skeleton h={90} r={12} /></>;
  const desc = link.data ? 'How this project is linked to Jira.'
    : setup === 'per_project' ? 'Set up how this project syncs with Jira.' : 'Link this project to Jira using the mapping your workspace admin set up.';
  const doUnlink = async () => {
    try { await jira('unlinkProject', projectId); await refresh(); toast.show('Unlinked. Nothing was deleted in Jira.', 'success'); } catch (e) { toast.show((e as Error).message, 'error'); }
    setUnlinking(false);
  };
  return (
    <div className="jr-body" style={{ padding: 0 }}>
      <p className="jr-pdesc">{desc}</p>
      {link.data
        ? <Linked link={link.data} setup={setup} site={site} projectId={projectId} projectName={projectName} onUnlink={() => setUnlinking(true)} />
        : <Unlinked setup={setup} preview={preview.data} projectId={projectId} projectName={projectName} site={site} />}
      <LogsView projectId={projectId} compact />
      <Modal open={unlinking} onClose={() => setUnlinking(false)} title="Unlink this project from Jira?"
        actions={<><Button variant="secondary" onClick={() => setUnlinking(false)}>Cancel</Button><Button variant="danger" onClick={doUnlink}>Unlink</Button></>}>
        <p style={{ margin: 0 }}>Syncing stops for this project. <b>Nothing is deleted in Jira.</b>{setup === 'per_project' ? ' You can link again later, with a different space or structure.' : ' You can link it again later.'}</p>
      </Modal>
    </div>
  );
}

function Linked({ link, setup, site, projectId, projectName, onUnlink }: { link: ProjectLink; setup: string | null; site: string; projectId: number; projectName: string; onUnlink: () => void }) {
  const objs = useJira('listProjectObjectLinks', [projectId]);
  const counts = Object.keys(objs.data ?? {}).reduce<Record<string, number>>((a, k) => { const t = k.split(':')[0]!; a[t] = (a[t] ?? 0) + 1; return a; }, {});
  const paused = link.status === 'paused';
  const stat = (n: number, label: string) => <div className="jr-stat" key={label}><b>{n}</b><span>{label}</span></div>;
  return (
    <>
      {paused && <div className="jr-banner"><Banner tone="warning" icon={<span />}>Syncing is paused because Jira isn’t connected. <Link to="/settings/integrations/advanced-jira">Open Jira settings</Link> to reconnect.</Banner></div>}
      <section className="card" style={{ maxWidth: 940 }} data-testid="jira-link-card">
        <div className="jr-pstatus">
          <span className="jr-pstatus-ic"><JiraMark size={26} /></span>
          <div className="jr-pstatus-t"><strong>{link.spaceLabel}</strong><span>Syncs with {site}</span></div>
          {paused ? <Tag tone="warn">Paused</Tag> : <Tag tone="ok">Linked</Tag>}
          <Button variant="secondary" className="jr-danger-btn" leading={<Unlink size={14} />} onClick={onUnlink}>Unlink</Button>
        </div>
        <div className="jr-pmeta">
          <div className="jr-meta-i"><small>Jira space</small><div>{link.spaceKey}</div></div>
          <div className="jr-meta-i"><small>Project’s Epic</small><div>{link.epicKey ? <a className="jr-keylink" href={jiraUrl(site, link.epicKey)} target="_blank" rel="noreferrer"><JiraChip>{link.epicKey}</JiraChip>{link.epicSummary}<ExternalLink size={12} /></a> : <span className="jr-muted">None</span>}</div></div>
          <div className="jr-meta-i"><small>Last synced</small><div>{link.lastSyncedAt ? <Ago ms={link.lastSyncedAt} /> : 'Not yet'}</div></div>
        </div>
      </section>
      {(counts.PHASE ?? 0) + (counts.TASK ?? 0) + (counts.SUBTASK ?? 0) === 0
        ? <div className="jr-note-grey" style={{ margin: 0 }}><b>None yet</b> · Linked phases, tasks and subtasks show up here as they sync.</div>
        : <div className="jr-stats">{stat(counts.PHASE ?? 0, 'Linked phases')}{stat(counts.TASK ?? 0, 'Linked tasks')}{stat(counts.SUBTASK ?? 0, 'Linked subtasks')}</div>}
      <div className="jr-help jr-flush">{setup === 'per_project' ? 'To change the space or structure, unlink and set up again. Field mapping and sync rules can be changed while linked.' : 'To link again later, unlink first.'} Unlinking stops syncing; nothing is deleted in Jira.</div>
      {setup === 'per_project' && <ProjectMappingEditor projectId={projectId} projectName={projectName} site={site} locked />}
    </>
  );
}

/** Setup 2 mapping draft for one project. When `onLink` is given the editor ends with the Link button. */
function ProjectMappingEditor({ projectId, projectName, site, locked, onLink, onCancel, linking }: {
  projectId: number; projectName: string; site: string; locked?: boolean; linking?: boolean;
  onLink?: (m: Mapping) => void; onCancel?: () => void;
}) {
  const toast = useToast();
  const refresh = useJiraRefresh();
  const saved = useJira('getProjectMapping', [projectId]);
  const [draft, setDraft] = useState<Mapping | null>(null);
  const [base, setBase] = useState('');
  const [saving, setSaving] = useState(false);
  const val = useMappingValidation(draft);
  useEffect(() => {
    if (!saved.isSuccess || draft) return;
    if (saved.data) { setDraft(structuredClone(saved.data)); setBase(JSON.stringify(saved.data)); }
    else jira('defaultMapping', 'project', null).then((d) => { setDraft({ ...d, projectId }); setBase(''); });
  }, [saved.isSuccess, saved.data, draft, projectId]);
  if (!draft) return <Skeleton h={160} r={12} />;
  const errors = val.data?.errors ?? [];
  const bad = errors.length > 0 || !draft.spaceKey;
  const save = async () => {
    setSaving(true);
    try {
      const r = await jira('saveProjectMapping', projectId, draft);
      setDraft(structuredClone(r.mapping)); setBase(JSON.stringify(r.mapping)); await refresh();
      toast.show('Mapping saved.', 'success');
    } catch (e) { toast.show((e as Error).message, 'error'); }
    setSaving(false);
  };
  return (
    <>
      <MappingEditor value={draft} onChange={setDraft} setup="per_project" site={site} locked={locked} projectName={projectName} />
      {errors.length > 0 && draft.spaceKey && <div className="jr-banner"><Banner tone="danger" icon={<span />}>{errors.length === 1 ? errors[0]!.message : `${errors.length} things need fixing first. Start with: ${errors[0]!.message}`}</Banner></div>}
      <div className="jr-actions">
        {onLink
          ? <><Button disabled={bad} loading={linking} onClick={() => onLink(draft)}>Link to Jira</Button><Button variant="secondary" onClick={onCancel}>Cancel</Button></>
          : <Button disabled={bad || JSON.stringify(draft) === base} loading={saving} onClick={save}>Save changes</Button>}
      </div>
    </>
  );
}

function Unlinked({ setup, preview, projectId, projectName, site }: { setup: string | null; preview: ProjectLinkPreview | undefined; projectId: number; projectName: string; site: string }) {
  const toast = useToast();
  const refresh = useJiraRefresh();
  const mapping = useJira('getProjectMapping', [projectId], { enabled: setup != null });
  const [editing, setEditing] = useState(false);
  const [showOpts, setShowOpts] = useState(false);
  const [tasks, setTasks] = useState<'create' | 'skip'>('create');
  const [epicMode, setEpicMode] = useState<'create' | 'link' | null>(null);
  const [epicKey, setEpicKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const space = mapping.data?.spaceKey ?? '';
  const choice = preview?.epicChoice ?? null;
  const mode = epicMode ?? choice?.default ?? null;
  const epicType = mapping.data?.structure.project;

  const doLink = async (m?: Mapping) => {
    setBusy(true); setError(null);
    try {
      if (m) await jira('saveProjectMapping', projectId, m);
      const l = await jira('linkProject', projectId, { existingTasks: tasks, ...(mode ? { epicMode: mode } : {}), ...(mode === 'link' && epicKey ? { existingEpicKey: epicKey } : {}) });
      await refresh();
      toast.show(`Linked to ${l.spaceKey}${l.epicKey ? `, ${l.epicKey}` : ''}. Existing tasks sync in the background; see Logs.`, 'success');
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };

  if (setup == null) {
    return (
      <>
        <UnlinkedCard title="Jira isn’t connected" text="Connect Jira in workspace settings to link this project." />
        <div className="jr-banner"><Banner tone="warning" icon={<span />}>{preview?.reason ?? 'Jira isn’t connected'}. <Link to="/settings/integrations/advanced-jira">Open Jira settings</Link></Banner></div>
      </>
    );
  }

  const taskOptions = (
    <div className="jr-opt-card">
      <div className="jr-lbl">Tasks that already exist <span className="jr-ex">· {preview?.existingTaskCount ?? 0} in this project</span></div>
      <Radio name="jr-tasks" checked={tasks === 'create'} onChange={() => setTasks('create')} label="Create work items for tasks that meet sync rules" />
      <Radio name="jr-tasks" checked={tasks === 'skip'} onChange={() => setTasks('skip')} label={<span><span className="jr-rt">Don’t sync existing tasks</span><span className="jr-rs">Only new and changed tasks sync.</span></span>} />
    </div>
  );

  if (setup === 'per_project') {
    const hasMapping = Boolean(mapping.data);
    if (!editing && !hasMapping) {
      return (
        <UnlinkedCard title="Jira isn’t set up for this project yet" text="Choose the Jira space for this project, how its work maps to Jira, which fields sync and which tasks sync. Nothing is sent to Jira until you link.">
          <div className="jr-actions"><Button onClick={() => setEditing(true)}>Set up Jira</Button></div>
        </UnlinkedCard>
      );
    }
    return (
      <>
        {hasMapping && !editing && <div className="jr-banner"><Banner tone="info" icon={<span />}>Unlinked. You can change the space or structure and link again. Nothing was deleted in Jira.</Banner></div>}
        <ProjectMappingEditor projectId={projectId} projectName={projectName} site={site} linking={busy} onCancel={() => setEditing(false)}
          onLink={(m) => doLink(m)} />
        {error && <div className="jr-err jr-mt8">{error}</div>}
        {mapping.data && <div className="jr-mt20">{taskOptions}</div>}
      </>
    );
  }

  // Setup 1: nothing to choose unless the mapping asks for the Epic
  const needsEpic = mode === 'link';
  const blocked = !preview?.canLink || (needsEpic && !epicKey);
  return (
    <UnlinkedCard title="Link this project to Jira" text={space ? `All projects in this workspace link to ${space}.` : undefined}>
      {preview && !preview.canLink && <div className="jr-banner" style={{ textAlign: 'left' }}><Banner tone="warning" icon={<span />}>{preview.reason}</Banner></div>}
      {preview?.canLink && (
        <>
          {needsEpic && epicType && (
            <div className="jr-field" style={{ textAlign: 'left', width: '100%' }}>
              <div className="jr-lbl">{epicType}</div>
              {epicKey && <div className="jr-chosen">Chosen: <b>{epicKey}</b></div>}
              <WorkItemPicker spaceKey={space} types={[epicType]} value={epicKey} onChange={setEpicKey} placeholder={`Search ${space} for an existing ${epicType}`} />
            </div>
          )}
          {!(needsEpic && !epicKey) && (
            <div className="jr-previewline">{pretty(preview.summaryLine)} <button type="button" className="jr-link" onClick={() => setShowOpts((v) => !v)}>{showOpts ? 'Hide options' : 'Change'}</button></div>
          )}
          {showOpts && (
            <div className="jr-opt-card" style={{ textAlign: 'left', width: '100%', maxWidth: 560, marginTop: 8 }}>
              {choice && choice.allowed.length > 1 && (
                <div className="jr-optgrp">
                  <div className="jr-lbl">Project’s {epicType}</div>
                  <Radio name="jr-epic" checked={mode === 'create'} onChange={() => setEpicMode('create')} label={<span><span className="jr-rt">Create a new {epicType}</span><span className="jr-rs">Named “{projectName}”.</span></span>} />
                  <Radio name="jr-epic" checked={mode === 'link'} onChange={() => setEpicMode('link')} label={<span><span className="jr-rt">Link an existing {epicType}</span><span className="jr-rs">Use this if one already exists for this customer, to avoid a duplicate.</span></span>} />
                </div>
              )}
              <div className="jr-lbl">Tasks that already exist <span className="jr-ex">· {preview.existingTaskCount} in this project</span></div>
              <Radio name="jr-tasks" checked={tasks === 'create'} onChange={() => setTasks('create')} label="Create work items for tasks that meet sync rules" />
              <Radio name="jr-tasks" checked={tasks === 'skip'} onChange={() => setTasks('skip')} label={<span><span className="jr-rt">Don’t sync existing tasks</span><span className="jr-rs">Only new and changed tasks sync.</span></span>} />
            </div>
          )}
        </>
      )}
      {error && <div className="jr-err jr-mb8">{error}</div>}
      <div className="jr-actions"><Button disabled={blocked} loading={busy} onClick={() => doLink()}>Link to Jira</Button></div>
    </UnlinkedCard>
  );
}
