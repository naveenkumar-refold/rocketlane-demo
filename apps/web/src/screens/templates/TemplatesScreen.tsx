import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarClock, LayoutDashboard, ListChecks, Layers, MoreVertical, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { Avatar } from '../../ui/Avatar';
import { Button } from '../../ui/Button';
import { EmptyState } from '../../ui/EmptyState';
import { Field } from '../../ui/Field';
import { IconButton } from '../../ui/IconButton';
import { Menu } from '../../ui/Menu';
import { Modal } from '../../ui/Modal';
import { PageHeader } from '../../ui/PageHeader';
import { Skeleton } from '../../ui/Skeleton';
import { TextInput } from '../../ui/TextInput';
import { phaseColor } from '../../ui/colors';
import { del, patch, post, useGet, useLookups, useRun } from '../../data/hooks';
import { relTime } from '../settings/webhooks/api';
import '../settings/webhooks/webhooks.css';
import './templates.css';

interface TRow { templateId: number; name: string; description: string | null; updatedAt: number; updatedByName: string; phaseCount: number; taskCount: number }

/** Templates: one page, a card per project template. */
export function TemplatesScreen() {
  const q = useGet<{ data: TRow[] }>(['templates'], '/app/templates');
  const lk = useLookups();
  const run = useRun();
  const nav = useNavigate();
  const [modal, setModal] = useState<'create' | 'rename' | null>(null);
  const [name, setName] = useState('');
  const [target, setTarget] = useState<TRow | null>(null);
  const [remove, setRemove] = useState<TRow | null>(null);
  const [text, setText] = useState('');
  const rows = (q.data?.data ?? []).filter((r) => !text || r.name.toLowerCase().includes(text.toLowerCase()));
  const duration = (id: number) => lk.data?.templates.find((t) => t.templateId === id)?.durationDays ?? null;
  const close = () => { setModal(null); setName(''); setTarget(null); };
  const submit = async () => {
    if (!name.trim()) return;
    if (modal === 'rename' && target) { if (await run(() => patch(`/app/templates/${target.templateId}`, { name }), { success: 'Template renamed' })) close(); return; }
    const r = await run(() => post<{ templateId: number }>('/app/templates', { name }), { success: 'Template created' });
    if (r) { close(); nav(`/templates/${r.templateId}`); }
  };
  const add = <Button leading={<Plus size={15} />} onClick={() => setModal('create')}>New template</Button>;
  const total = q.data?.data.length ?? 0;
  return (
    <div className="stack">
      <PageHeader icon={<LayoutDashboard size={18} />} title="Templates" subtitle="Reusable project plans: phases, tasks and timing. Pick one when creating a project."
        actions={<>{total > 0 && <TextInput leading={<Search size={14} />} value={text} onChange={(e) => setText(e.target.value)} placeholder="Search templates" aria-label="Search templates" />}{add}</>} />
      <div className="scroll page-pad">
        {q.isLoading ? (
          <div className="tcard-grid">{[0, 1, 2].map((i) => <Skeleton key={i} h={150} r={12} />)}</div>
        ) : total === 0 ? (
          <EmptyState icon={<Layers />} title="No templates yet" text="Create a template to reuse a plan across projects." action={add} />
        ) : rows.length === 0 ? (
          <EmptyState icon={<Search />} title="No templates match" text={`Nothing matches “${text}”.`} action={<Button variant="secondary" onClick={() => setText('')}>Clear search</Button>} />
        ) : (
          <div className="tcard-grid">
            {rows.map((r) => (
              <article key={r.templateId} className="card card-interactive tcard-card" onClick={() => nav(`/templates/${r.templateId}`)} data-testid="template-card">
                <div className="tcard-bar">{Array.from({ length: Math.max(1, Math.min(r.phaseCount, 8)) }, (_, i) => <span key={i} style={{ background: r.phaseCount ? phaseColor(i) : 'var(--card-border)' }} />)}</div>
                <div className="tcard-body">
                  <div className="tcard-top">
                    <h3>{r.name}</h3>
                    <span onClick={(e) => e.stopPropagation()}>
                      <Menu items={[
                        { label: 'Open', onSelect: () => nav(`/templates/${r.templateId}`) },
                        { label: 'Rename', icon: <Pencil size={14} />, onSelect: () => { setTarget(r); setName(r.name); setModal('rename'); } },
                        { label: 'Delete', icon: <Trash2 size={14} />, danger: true, onSelect: () => setRemove(r) },
                      ]} trigger={(p) => <IconButton icon={<MoreVertical size={16} />} label={`Actions for ${r.name}`} {...p} />} />
                    </span>
                  </div>
                  {r.description && <p className="tcard-desc">{r.description}</p>}
                  <div className="tcard-stats">
                    <span><Layers size={14} />{r.phaseCount} {r.phaseCount === 1 ? 'phase' : 'phases'}</span>
                    <span><ListChecks size={14} />{r.taskCount} {r.taskCount === 1 ? 'task' : 'tasks'}</span>
                    {duration(r.templateId) != null && <span><CalendarClock size={14} />{duration(r.templateId)} days</span>}
                  </div>
                  <div className="tcard-foot"><Avatar name={r.updatedByName} size={20} /><span>Updated {relTime(r.updatedAt)} by {r.updatedByName}</span></div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
      <Modal open={modal !== null} onClose={close} title={modal === 'rename' ? 'Rename template' : 'New template'} actions={<><Button variant="secondary" onClick={close}>Cancel</Button><Button disabled={!name.trim()} onClick={submit}>{modal === 'rename' ? 'Save' : 'Create'}</Button></>}>
        <Field label="Template name" required>{(f) => <TextInput id={f.id} value={name} onChange={(e) => setName(e.target.value)} autoFocus onKeyDown={(e) => { if (e.key === 'Enter') void submit(); }} />}</Field>
      </Modal>
      <Modal open={!!remove} onClose={() => setRemove(null)} title="Delete template?" actions={<><Button variant="secondary" onClick={() => setRemove(null)}>Cancel</Button>
        <Button variant="danger" onClick={async () => { const r = remove!; setRemove(null); await run(() => del(`/app/templates/${r.templateId}`), { success: 'Template deleted' }); }}>Delete</Button></>}>
        “{remove?.name}” and its phases and tasks will be removed. Projects already created from it are not affected.
      </Modal>
    </div>
  );
}
