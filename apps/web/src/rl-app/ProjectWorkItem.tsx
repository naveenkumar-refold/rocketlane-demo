import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle } from 'lucide-react';
import type { JiraWorkItemSearch } from '@rl/shared';
import { api } from '../api';
import { Banner } from '../ui/Banner';
import { Button } from '../ui/Button';
import { RadioCard } from '../ui/Radio';
import { Skeleton } from '../ui/Skeleton';
import { useToast } from '../ui/Toast';
import { useWorkTypes } from '../integrations/jira/MappingsTab';
import { SharedWorkItemPicker } from '../integrations/jira/SharedWorkItemPicker';
import { getProjectWorkItem, PROJECT_WORK_ITEM_KEY, setProjectWorkItem, type RlProjectWorkItem } from './api';

/**
 * The project tab, one space for all projects: which Jira work item of the Project Work Type ({T}) this project syncs under. The admin's
 * "Project Work Item Mode" decides: create_per_project and one_for_all need nothing here; link_existing and owner_decides let the project
 * owner link an existing {T}, saved as its id in the project field "Jira Work Item ID" (clearing it unlinks).
 */
export function ProjectWorkItem({ projectName }: { projectName: string }) {
  const q = useQuery({ queryKey: PROJECT_WORK_ITEM_KEY, queryFn: getProjectWorkItem, retry: false });
  const w = q.data;
  const typesQ = useWorkTypes(w?.applies ? w.spaceId : null);
  const T = typesQ.data?.find((t) => t.id === w?.workTypeId)?.name ?? (typesQ.isLoading ? '…' : 'work item');

  if (q.isLoading) return <Skeleton h={160} r={12} />;
  if (q.isError || !w) {
    return <Banner tone="danger" icon={<AlertCircle size={16} />}>Could not load this project’s Jira work item. {(q.error as Error | null)?.message}</Banner>;
  }
  if (!w.applies) return null;
  if (!w.ownerPicks) {
    return (
      <div className="jr-kv-card" data-testid="rl-project-work-item-info">
        <p className="jr-flush">
          {w.mode === 'one_for_all'
            ? <>All projects sync under one shared {T}, chosen by your admin. There’s nothing to choose for {projectName}.</>
            : <>A new {T} is created for {projectName} when it syncs, named after the project.</>}
        </p>
      </div>
    );
  }
  return <OwnerPick w={w} T={T} projectName={projectName} />;
}

function OwnerPick({ w, T, projectName }: { w: RlProjectWorkItem; T: string; projectName: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [choice, setChoice] = useState<'create' | 'link'>(w.linkedId ? 'link' : 'create');
  const [picked, setPicked] = useState(w.linkedId ?? '');
  const [busy, setBusy] = useState(false);
  useEffect(() => { setPicked(w.linkedId ?? ''); setChoice(w.linkedId || w.mode === 'link_existing' ? 'link' : 'create'); }, [w.linkedId, w.mode]);

  // The linked item's label: the picker's first page (no query) usually has it; else its id.
  const first = useQuery({
    queryKey: ['refold', 'jira-work-items', w.workTypeId, ''], enabled: !!w.linkedId, retry: false, staleTime: 30_000,
    queryFn: () => api<JiraWorkItemSearch>(`/app/refold/jira/work-items?${new URLSearchParams({ work_type_id: w.workTypeId })}`),
  });
  const label = (id: string) => first.data?.items.find((i) => i.id === id)?.label ?? `Work item ${id}`;
  const mustLink = w.mode === 'link_existing';
  const open = editing || (mustLink && !w.linkedId);

  const save = async (id: string | null, done: string) => {
    setBusy(true);
    try {
      qc.setQueryData(PROJECT_WORK_ITEM_KEY, await setProjectWorkItem(id));
      setEditing(false);
      toast.show(done, 'success');
    } catch (e) { toast.show((e as Error).message, 'error'); }
    setBusy(false);
  };
  const target = !mustLink && choice === 'create' ? null : picked || null;
  const canSave = !busy && !w.fieldError && (mustLink || choice === 'link' ? !!picked && picked !== w.linkedId : w.linkedId !== null);

  return (
    <div className="jr-sec" data-testid="rl-project-work-item">
      <h2>Jira {T}</h2>
      <p className="jr-lead">
        {mustLink
          ? <>Your admin set up Jira so that each project links an existing {T}. {projectName} doesn’t sync until it’s linked.</>
          : <>Link an existing {T}, or let a new one be created for {projectName} when it syncs.</>}
      </p>
      {w.fieldError && <Banner tone="danger" icon={<AlertCircle size={16} />}><span data-testid="rl-project-work-item-error">{w.fieldError}</span></Banner>}

      <div className="jr-kv-card" data-testid="rl-project-work-item-status">
        <dl className="jr-kv">
          <dt>{T}</dt>
          <dd>{w.linkedId
            ? <><span className="jr-dot is-ok" />Linked to <b>{label(w.linkedId)}</b></>
            : mustLink
              ? <><span className="jr-dot is-bad" />Not linked · not syncing</>
              : <><span className="jr-dot" />A new {T} is created when {projectName} syncs</>}</dd>
        </dl>
      </div>
      {!open && (
        <div className="jr-proto-actions">
          <Button variant="secondary" size="sm" disabled={!!w.fieldError} onClick={() => setEditing(true)} data-testid="rl-project-work-item-change">Change</Button>
          {w.linkedId && <Button variant="secondary" size="sm" loading={busy} onClick={() => void save(null, `${projectName} is no longer linked to a ${T}.`)} data-testid="rl-project-work-item-unlink">Unlink</Button>}
        </div>
      )}

      {open && (
        <div className="jr-work-item-edit" data-testid="rl-project-work-item-edit">
          {!mustLink && (
            <div className="jr-work-item-choice">
              <RadioCard name="wi" checked={choice === 'create'} onChange={() => setChoice('create')} title={`Create a new ${T}`} description="Named after the project, when it syncs" />
              <RadioCard name="wi" checked={choice === 'link'} onChange={() => setChoice('link')} title={`Link an existing ${T}`} description="Nothing is created in Jira" />
            </div>
          )}
          {(mustLink || choice === 'link') && (
            <SharedWorkItemPicker workTypeId={w.workTypeId} typeName={T} value={picked} onChange={setPicked} disabled={busy || !!w.fieldError}
              emptyText={`Choose the ${T} ${projectName} syncs under.`} />
          )}
          <div className="jr-proto-actions">
            <Button variant="primary" disabled={!canSave} loading={busy} data-testid="rl-project-work-item-save"
              onClick={() => void save(target, target ? `${projectName} is linked to ${label(target)}.` : `A new ${T} will be created for ${projectName}.`)}>Save</Button>
            {editing && <Button variant="secondary" disabled={busy} onClick={() => { setEditing(false); setPicked(w.linkedId ?? ''); }}>Cancel</Button>}
          </div>
        </div>
      )}
    </div>
  );
}
