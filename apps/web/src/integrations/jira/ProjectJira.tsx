import { useEffect, useState, type ReactNode } from 'react';
import { ExternalLink } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { Mapping, ProjectLink, ProjectLinkPreview } from '@rl/shared';
import { Banner } from '../../ui/Banner';
import { Button } from '../../ui/Button';
import { Modal } from '../../ui/Modal';
import { Radio } from '../../ui/Radio';
import { useToast } from '../../ui/Toast';
import { Dot, fmtTime, JiraChip, jiraUrl, JrSection, siteHost } from './common';
import { LogsView } from './LogsView';
import { MappingEditor, useMappingValidation } from './MappingEditor';
import { jira, useJira, useJiraRefresh } from './rpc';
import { WorkItemPicker } from './WorkItemPicker';

const pretty = (line: string): ReactNode => {
  const text = line.replace(/'([^']+)'/g, '“$1”');
  const m = /^Links to (\S+?)([,. ])(.*)$/s.exec(text);
  return m ? <>Links to <b>{m[1]}</b>{m[2]}{m[3]}</> : text;
};

function StatusCard({ children }: { children: ReactNode }) { return <div className="jr-card"><dl className="jr-kv">{children}</dl></div>; }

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

  if (!conn.isSuccess || !link.isSuccess) return <div className="jr-skel" />;
  const desc = link.data ? 'How this project is linked to Jira.'
    : setup === 'per_project' ? 'Set up how this project syncs with Jira.' : 'Link this project to Jira using the mapping your workspace admin set up.';
  const doUnlink = async () => {
    try { await jira('unlinkProject', projectId); await refresh(); toast.show('Unlinked. Nothing was deleted in Jira.', 'success'); } catch (e) { toast.show((e as Error).message, 'error'); }
    setUnlinking(false);
  };
  return (
    <>
      <p className="jr-pdesc">{desc}</p>
      {link.data
        ? <Linked link={link.data} setup={setup} site={site} projectId={projectId} projectName={projectName} onUnlink={() => setUnlinking(true)} />
        : <Unlinked setup={setup} preview={preview.data} projectId={projectId} projectName={projectName} site={site} />}
      <div className="jr-mt20"><LogsView projectId={projectId} compact /></div>
      <Modal open={unlinking} onClose={() => setUnlinking(false)} title="Unlink this project from Jira?"
        actions={<><Button variant="secondary" onClick={() => setUnlinking(false)}>Cancel</Button><Button variant="danger" onClick={doUnlink}>Unlink</Button></>}>
        <p style={{ margin: 0 }}>Syncing stops for this project. <b>Nothing is deleted in Jira.</b>{setup === 'per_project' ? ' You can link again later, with a different space or structure.' : ' You can link it again later.'}</p>
      </Modal>
    </>
  );
}

function Linked({ link, setup, site, projectId, projectName, onUnlink }: { link: ProjectLink; setup: string | null; site: string; projectId: number; projectName: string; onUnlink: () => void }) {
  const objs = useJira('listProjectObjectLinks', [projectId]);
  const counts = Object.keys(objs.data ?? {}).reduce<Record<string, number>>((a, k) => { const t = k.split(':')[0]!; a[t] = (a[t] ?? 0) + 1; return a; }, {});
  const countText = [['PHASE', 'phase'], ['TASK', 'task'], ['SUBTASK', 'subtask']].filter(([k]) => counts[k!]).map(([k, w]) => `${counts[k!]} ${w}${counts[k!] === 1 ? '' : 's'}`).join(', ');
  const paused = link.status === 'paused';
  return (
    <>
      {paused && <div className="jr-banner"><Banner tone="warning" icon={<span />}>Syncing is paused because Jira isn’t connected. <Link to="/settings/integrations/advanced-jira">Open Jira settings</Link> to reconnect.</Banner></div>}
      <StatusCard>
        <dt>Status</dt><dd><Dot tone={paused ? 'warn' : 'ok'} />{paused ? 'Paused' : 'Linked'}</dd>
        <dt>Jira space</dt><dd>{link.spaceLabel}</dd>
        {link.epicKey && <><dt>Project’s Epic</dt><dd><a className="jr-keylink" href={jiraUrl(site, link.epicKey)} target="_blank" rel="noreferrer"><JiraChip>{link.epicKey}</JiraChip>{link.epicSummary}<ExternalLink size={12} /></a></dd></>}
        <dt>Last synced</dt><dd>{link.lastSyncedAt ? fmtTime(link.lastSyncedAt) : 'Not yet'}</dd>
        <dt>Linked work items</dt><dd>{countText || 'None yet'}</dd>
      </StatusCard>
      <div className="jr-actions"><Button variant="secondary" className="jr-danger-btn" onClick={onUnlink}>Unlink</Button></div>
      <div className="jr-help">{setup === 'per_project' ? 'To change the space or structure, unlink and set up again. Field mapping and sync rules can be changed while linked.' : 'To link again later, unlink first.'} Unlinking stops syncing; nothing is deleted in Jira.</div>
      {setup === 'per_project' && <div className="jr-mt20"><ProjectMappingEditor projectId={projectId} projectName={projectName} site={site} locked /></div>}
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
  if (!draft) return <div className="jr-skel" />;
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
  const statusCard = <StatusCard><dt>Status</dt><dd><span className="jr-ex">Not linked to Jira</span></dd></StatusCard>;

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
    return <>{statusCard}<div className="jr-banner"><Banner tone="warning" icon={<span />}>{preview?.reason ?? 'Jira isn’t connected'}. <Link to="/settings/integrations/advanced-jira">Open Jira settings</Link></Banner></div></>;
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
        <>
          {statusCard}
          <div className="jr-card jr-empty">
            <div className="jr-empty-t">Jira isn’t set up for this project yet</div>
            <div className="jr-help">Choose the Jira space for this project, how its work maps to Jira, which fields sync and which tasks sync. Nothing is sent to Jira until you link.</div>
            <Button onClick={() => setEditing(true)}>Set up Jira</Button>
          </div>
        </>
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
    <>
      {statusCard}
      <h2 className="jr-h2">Link this project to Jira</h2>
      {space && <p className="jr-help jr-flush jr-mb14">All projects in this workspace link to {space}.</p>}
      {preview && !preview.canLink && <div className="jr-banner"><Banner tone="warning" icon={<span />}>{preview.reason}</Banner></div>}
      {preview?.canLink && (
        <>
          {needsEpic && epicType && (
            <div className="jr-field">
              <div className="jr-lbl">{epicType}</div>
              {epicKey && <div className="jr-chosen">Chosen: <b>{epicKey}</b></div>}
              <WorkItemPicker spaceKey={space} types={[epicType]} value={epicKey} onChange={setEpicKey} placeholder={`Search ${space} for an existing ${epicType}`} />
            </div>
          )}
          {!(needsEpic && !epicKey) && (
            <div className="jr-help jr-mb14">{pretty(preview.summaryLine)} <button type="button" className="jr-link" onClick={() => setShowOpts((v) => !v)}>{showOpts ? 'Hide options' : 'Change'}</button></div>
          )}
          {showOpts && (
            <div className="jr-opt-card">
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
    </>
  );
}
