import { useState } from 'react';
import { CheckCheck, EyeOff, Link2, MoreVertical, Plus, Trash2, ListChecks } from 'lucide-react';
import { Accordion } from '../../ui/Accordion';
import { Banner } from '../../ui/Banner';
import { Breadcrumb } from '../../ui/Breadcrumb';
import { Button } from '../../ui/Button';
import { DateInput, formatShortDate } from '../../ui/DateInput';
import { IconButton } from '../../ui/IconButton';
import { Menu, type MenuEntry } from '../../ui/Menu';
import { Modal } from '../../ui/Modal';
import { SlideOverPane } from '../../ui/SlideOverPane';
import { StatusIcon } from '../../ui/StatusIcon';
import { Tabs } from '../../ui/Tabs';
import { useToast } from '../../ui/Toast';
import { del, patch, post, statusKind, useGet, useLookups, useRun } from '../../data/hooks';
import type { PhaseDetail } from '../../data/types';
import { JiraMenuItems, JiraPaneSection } from '../../integrations/jira/slots';
import { usePaneParam } from '../../layouts/usePaneParam';
import { StatusSelect } from '../shared/status';
import { InlineTitle } from './TaskPane';
import { RichText } from './RichText';

/** The phase pane (?phase=<id>): name, dates, status, description, its tasks, More actions. */
export function PhasePane({ id }: { id: number }) {
  const pane = usePaneParam();
  const run = useRun();
  const toast = useToast();
  const lk = useLookups();
  const q = useGet<PhaseDetail>(['phase', id], `/app/phases/${id}`);
  const [confirm, setConfirm] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const p = q.data;
  const save = (body: Record<string, unknown>, success?: string) => run(() => patch(`/app/phases/${id}`, body), { success });
  const completed = lk.data?.statuses.PHASE.find((s) => s.category === 'DONE');
  const todo = lk.data?.statuses.PHASE.find((s) => s.category === 'TODO');
  const menu = (close: () => void): MenuEntry[] => {
    if (!p) return [];
    const jiraItems = JiraMenuItems({ objectType: 'PHASE', objectId: id, projectId: p.projectId, close });
    const isDone = p.statusInfo.category === 'DONE';
    return [
      ...(jiraItems?.length ? [...jiraItems, { type: 'separator' } as MenuEntry] : []),
      { label: isDone ? 'Reopen phase' : 'Mark phase as completed', icon: <CheckCheck size={15} />, onSelect: () => { const s = isDone ? todo : completed; if (s) save({ statusValue: s.value }); } },
      { label: p.private ? 'Make phase public' : 'Mark phase as private', icon: <EyeOff size={15} />, onSelect: () => save({ private: !p.private }) },
      { label: 'Add task', icon: <Plus size={15} />, onSelect: () => setAdding('') },
      { type: 'separator' },
      { label: 'Delete', icon: <Trash2 size={15} />, danger: true, onSelect: () => setConfirm(true) },
    ];
  };
  const create = async () => {
    const n = (adding ?? '').trim(); setAdding(null);
    if (n && p) await run(() => post('/app/tasks', { projectId: p.projectId, phaseId: id, name: n }));
  };
  return (
    <>
      <SlideOverPane
        onClose={pane.close}
        breadcrumb={p ? <Breadcrumb items={[{ label: p.projectName, to: `/projects/${p.projectId}/overview` }]} trailingSlash /> : null}
        headerActions={<>
          <IconButton icon={<Link2 size={16} />} label="Copy link" onClick={() => { navigator.clipboard?.writeText(`${location.origin}${location.pathname}?phase=${id}`); toast.show('Link copied', 'success'); }} />
          <Menu header="More actions" items={menu} trigger={(pp) => <IconButton icon={<MoreVertical size={16} />} label="More actions" {...pp} />} />
        </>}
        title={p ? <InlineTitle value={p.name} onSave={(name) => save({ name })} label="Phase name" /> : 'Loading…'}
        summary={p && (
          <>
            <div className="pane-fields">
              <div><span className="pane-field-label">Dates</span><DateInput range start={p.startDate} end={p.dueDate} onChange={(d) => { if (d.start && d.end) save({ startDate: d.start, dueDate: d.end }); }} aria-label="Phase dates" /></div>
              <div><span className="pane-field-label">Phase status</span><StatusSelect type="PHASE" value={p.statusInfo.value} onChange={(v) => save({ statusValue: v })} /></div>
              <div><span className="pane-field-label">Tasks</span><div className="assign-box">{p.taskCount} task{p.taskCount === 1 ? '' : 's'}</div></div>
            </div>
            {p.private && <Banner>This phase is private to <b>refold</b></Banner>}
          </>
        )}
        tabs={<Tabs items={[{ key: 'info', label: 'Phase Info' }]} activeKey="info" />}
        rightColumn={
          <aside className="conv" aria-label="Phase tasks">
            <header className="conv-head"><ListChecks size={16} /><h2>Tasks in this phase</h2></header>
            <div className="phase-tasks">
              {p?.tasks.map((t) => (
                <button type="button" key={t.taskId} className="sub-row" onClick={() => pane.open('task', t.taskId)}>
                  <StatusIcon kind={statusKind(t.status)} milestone={t.type === 'MILESTONE'} size={16} /><span className="sub-name">{t.name}</span><span className="sub-due">{formatShortDate(t.dueDate)}</span>
                </button>
              ))}
              {p && p.tasks.length === 0 && <p className="muted">No tasks in this phase yet.</p>}
              {adding !== null
                ? <input autoFocus className="inline-add" value={adding} placeholder="Task name" onChange={(e) => setAdding(e.target.value)} onBlur={create} onKeyDown={(e) => { if (e.key === 'Enter') create(); if (e.key === 'Escape') setAdding(null); }} />
                : <Button variant="link" leading={<Plus size={14} />} onClick={() => setAdding('')}>Add task</Button>}
            </div>
          </aside>
        }
      >
        {p && (
          <>
            <Accordion title="Description" bare><RichText className="desc-box" html={p.description} placeholder="Type phase description" onSave={(html) => save({ description: html })} /></Accordion>
            <JiraPaneSection objectType="PHASE" objectId={id} projectId={p.projectId} />
          </>
        )}
      </SlideOverPane>
      <Modal open={confirm} onClose={() => setConfirm(false)} title="Delete phase?" actions={<><Button variant="secondary" onClick={() => setConfirm(false)}>Cancel</Button>
        <Button variant="danger" onClick={async () => { setConfirm(false); const ok = await run(async () => { await del(`/app/phases/${id}`); return true; }, { success: 'Phase deleted' }); if (ok) pane.close(); }}>Delete</Button></>}>
        Deleting “{p?.name}” also deletes its {p?.taskCount ?? 0} task(s).
      </Modal>
    </>
  );
}
