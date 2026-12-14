import { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { ExternalLink, Link2, PlusCircle, Unlink } from 'lucide-react';
import type { ObjectLinkState } from '@rl/shared';
import type { MenuEntry } from '../../ui/Menu';
import { Button } from '../../ui/Button';
import { JiraMark } from '../../ui/BrandIcons';
import { ToastProvider } from '../../ui/Toast';
import { StatusPill } from '../../ui/StatusPill';
import { Ago, JiraChip, jiraUrl, jiraStatusKind } from './common';
import { JiraDialogHost, openJiraDialog } from './dialogs';
import { jira, useJira } from './rpc';

export type JiraObjectType = 'PHASE' | 'TASK' | 'SUBTASK';

export interface JiraSlotProps {
  objectType: JiraObjectType;
  objectId: number;
  projectId: number;
}

const linkKey = (t: string, id: number) => ['jira', 'getObjectLink', t, id];
let client: QueryClient | null = null;
let siteCache = '';
let hostMounted = false;

/** The dialogs live in their own React root (menu items are plain callbacks), sharing the app's query cache. */
function ensureHost(qc: QueryClient) {
  client = qc;
  if (hostMounted) return;
  hostMounted = true;
  const el = document.createElement('div');
  el.id = 'jira-dialog-host';
  document.body.appendChild(el);
  createRoot(el).render(<QueryClientProvider client={qc}><ToastProvider><JiraDialogHost /></ToastProvider></QueryClientProvider>);
}

const noun = (t: JiraObjectType, type: string | null) => (t === 'PHASE' ? type ?? 'work item' : type ?? 'work item');
const unlinkWord = (t: JiraObjectType, type: string | null) => (t === 'PHASE' ? `Jira ${type ?? 'work item'}` : (type ?? '').toLowerCase() === 'sub-task' ? 'Jira sub-task' : 'Jira issue');

/**
 * Extension slot: menu items inserted at the top of the pane's "More actions" menu.
 * Reads the link state the pane section has already loaded; with nothing cached yet it fetches it and shows nothing this time.
 */
export function JiraMenuItems({ objectType, objectId, projectId, close }: JiraSlotProps & { close: () => void }): MenuEntry[] | null {
  if (!client) return null;
  const st = client.getQueryData<ObjectLinkState>(linkKey(objectType, objectId));
  if (!st) { void client.prefetchQuery({ queryKey: linkKey(objectType, objectId), queryFn: () => jira('getObjectLink', objectType, objectId) }); return null; }
  if (st.link) {
    const l = st.link;
    return [
      { label: 'Open in Jira', icon: <ExternalLink size={15} />, onSelect: () => { close(); window.open(l.url || jiraUrl(siteCache, l.key), '_blank', 'noopener'); } },
      { label: `Unlink ${unlinkWord(objectType, st.mappedType)}`, icon: <Unlink size={15} />, description: 'Stops syncing. Nothing is deleted in Jira.', danger: true, onSelect: () => { close(); openJiraDialog({ kind: 'unlink', type: objectType, id: objectId, projectId, mappedType: st.mappedType ?? '', key: l.key }); } },
    ];
  }
  if (!st.levelMapped || !st.projectLinked || !st.mappedType) return null;
  const t = st.mappedType;
  return [
    { label: `Create Jira ${t}`, icon: <PlusCircle size={15} />, description: 'Filled in from your mapping', onSelect: () => { close(); openJiraDialog({ kind: 'create', type: objectType, id: objectId, projectId, mappedType: t }); } },
    { label: `Link existing Jira ${t}`, icon: <Link2 size={15} />, description: 'Search the mapped space', onSelect: () => { close(); openJiraDialog({ kind: 'link', type: objectType, id: objectId, projectId, mappedType: t }); } },
  ];
}

/** Extension slot: the Jira section in the pane's Task Info tab, below the description. */
export function JiraPaneSection({ objectType, objectId, projectId }: JiraSlotProps): JSX.Element | null {
  const qc = useQueryClient();
  useEffect(() => ensureHost(qc), [qc]);
  const q = useJira('getObjectLink', [objectType, objectId]);
  const conn = useJira('getConnection', []);
  siteCache = conn.data?.site ?? siteCache;
  const st = q.data;
  if (!st || !st.levelMapped || !st.projectLinked) return null;
  const type = st.mappedType;
  const title = objectType === 'PHASE' ? `Jira ${type}` : 'Jira issue';
  const l = st.link;
  const open = () => l && window.open(l.url || jiraUrl(siteCache, l.key), '_blank', 'noopener');
  return (
    <div className="jr-acc" data-testid="jira-pane-section">
      <div className="jr-acc-h"><JiraMark size={15} />{title}<span className="jr-grow" />{l && <span className="jr-ex">Synced <Ago ms={l.lastSyncedAt} /></span>}</div>
      <div className="jr-acc-b">
        {l ? (
          <>
            <div className="jr-acc-sum">{l.summary}</div>
            <dl className="jr-kv jr-kv-s">
              <dt>Work item</dt><dd><a className="jr-keylink" href={l.url || jiraUrl(siteCache, l.key)} target="_blank" rel="noreferrer"><JiraChip dot="ok">{l.key}</JiraChip></a> · {l.type}</dd>
              <dt>Status</dt><dd><StatusPill kind={jiraStatusKind(l.status)} label={l.status} dot /></dd>
              {objectType !== 'PHASE' && <><dt>Assignee</dt><dd>{l.assigneeName ?? l.assigneeEmail ?? 'Unassigned'}</dd></>}
              {l.parentKey && <><dt>Parent</dt><dd><JiraChip>{l.parentKey}</JiraChip> · {l.parentSummary}</dd></>}
              <dt>Space</dt><dd>{l.spaceKey}</dd>
            </dl>
            <div className="jr-acc-act">
              <Button size="sm" variant="secondary" leading={<ExternalLink size={13} />} onClick={open}>Open in Jira</Button>
              <Button size="sm" variant="secondary" className="jr-danger-btn" leading={<Unlink size={13} />} onClick={() => openJiraDialog({ kind: 'unlink', type: objectType, id: objectId, projectId, mappedType: type ?? '', key: l.key })}>Unlink</Button>
            </div>
          </>
        ) : (
          <>
            <div className="jr-help jr-flush">Not linked. Tasks that meet your sync rules are created in Jira automatically. To do it now, create a {noun(objectType, type)} or link an existing one.</div>
            <div className="jr-acc-act">
              <Button size="sm" variant="secondary" leading={<PlusCircle size={13} />} onClick={() => openJiraDialog({ kind: 'create', type: objectType, id: objectId, projectId, mappedType: type ?? '' })}>Create work item</Button>
              <Button size="sm" variant="secondary" leading={<Link2 size={13} />} onClick={() => openJiraDialog({ kind: 'link', type: objectType, id: objectId, projectId, mappedType: type ?? '' })}>Link existing</Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
