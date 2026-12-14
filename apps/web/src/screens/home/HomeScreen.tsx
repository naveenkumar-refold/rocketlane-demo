import { useMemo, useState } from 'react';
import { ClipboardCheck, Coffee, NotebookText, Plus, Sun, Moon, Sunrise } from 'lucide-react';
import { Button } from '../../ui/Button';
import { EmptyState } from '../../ui/EmptyState';
import { Menu } from '../../ui/Menu';
import { StatusIcon } from '../../ui/StatusIcon';
import { formatShortDate } from '../../ui/DateInput';
import { isOverdue, statusKind, useGet, useMe } from '../../data/hooks';
import type { TaskRow } from '../../data/types';
import { usePaneParam } from '../../layouts/usePaneParam';
import { NewTaskModal } from '../shared/NewTaskModal';

type View = 'incomplete' | 'all';
type GroupBy = 'default' | 'project' | 'due';

/** Screen 01: greeting, "My tasks" list with View / Group by, Personal tasks card. */
export function HomeScreen() {
  const me = useMe();
  const [view, setView] = useState<View>('incomplete');
  const [group, setGroup] = useState<GroupBy>('default');
  const [newOpen, setNewOpen] = useState(false);
  const [personal, setPersonal] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('rl-personal-tasks') ?? '[]'); } catch { return []; } });
  const [draft, setDraft] = useState<string | null>(null);
  const tasks = useGet<{ data: TaskRow[] }>(['tasks', 'home', view], `/app/tasks?view=mine&${view === 'incomplete' ? 'incomplete=1' : ''}`);
  const pane = usePaneParam();
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const GIcon = hour < 12 ? Sunrise : hour < 17 ? Sun : Moon;
  const rows = tasks.data?.data ?? [];

  const groups = useMemo(() => {
    const m = new Map<string, TaskRow[]>();
    for (const t of rows) {
      const k = group === 'project' ? t.project.name : group === 'due' ? (t.dueDate ? formatShortDate(t.dueDate, true) : 'No due date') : 'All tasks';
      (m.get(k) ?? m.set(k, []).get(k)!).push(t);
    }
    return [...m.entries()];
  }, [rows, group]);

  const savePersonal = (list: string[]) => { setPersonal(list); localStorage.setItem('rl-personal-tasks', JSON.stringify(list)); };
  const label = (o: Record<string, string>, k: string) => o[k];

  return (
    <div className="home-page">
      <header className="home-head"><GIcon size={26} strokeWidth={1.5} /><h1>{greeting}, {me.data ? `${me.data.firstName} ${me.data.lastName}` : ''}!</h1></header>
      <div className="home-filter">
        <Menu header="View" align="left" items={[{ label: 'Incomplete tasks', onSelect: () => setView('incomplete') }, { label: 'All tasks', onSelect: () => setView('all') }]}
          trigger={(p) => <button type="button" className="home-pick" {...p}>View: <b>{label({ incomplete: 'Incomplete tasks', all: 'All tasks' }, view)}</b></button>} />
        <Menu header="Group by" align="left" items={[{ label: 'Default', onSelect: () => setGroup('default') }, { label: 'Project', onSelect: () => setGroup('project') }, { label: 'Due date', onSelect: () => setGroup('due') }]}
          trigger={(p) => <button type="button" className="home-pick" {...p}>Group by: <b>{label({ default: 'Default', project: 'Project', due: 'Due date' }, group)}</b></button>} />
        <Button className="home-new" trailing={<Plus size={15} />} onClick={() => setNewOpen(true)}>New task</Button>
      </div>
      <div className="home-body">
        <section className="home-card home-tasks">
          {rows.length === 0 ? (
            <div className="home-empty"><EmptyState align="left" icon={<ClipboardCheck size={56} strokeWidth={1.3} />} title="Tasks assigned to you and your team will appear here."
              text="You can use above filter options to see tasks assigned to you or your team, group tasks based on project and due date." /></div>
          ) : (
            <div className="home-list">
              {groups.map(([k, list]) => (
                <div key={k}>
                  {group !== 'default' && <h3 className="home-group">{k}</h3>}
                  {list.map((t) => (
                    <button key={t.taskId} type="button" className="home-row" onClick={() => pane.open('task', t.taskId)}>
                      <StatusIcon kind={statusKind(t.status)} milestone={t.type === 'MILESTONE'} />
                      <span className="home-row-name">{t.name}</span>
                      <span className="home-row-project">{t.project.name}</span>
                      <span className={isOverdue(t.dueDate, t.status) ? 'home-row-due is-overdue' : 'home-row-due'}>{formatShortDate(t.dueDate)}</span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          )}
        </section>
        <section className="home-card home-personal">
          <header><NotebookText size={18} color="#8e4ec6" /><h2>Personal tasks</h2></header>
          {personal.length === 0 && draft === null ? (
            <div className="home-personal-empty">
              <Coffee size={64} strokeWidth={1.2} color="#9aa0a8" />
              <EmptyState align="left" title="List your personal tasks" text="You can quickly add your personal tasks here, whether it be catching up with a colleague or a reminder to send an email to a customer"
                action={<Button variant="link" onClick={() => setDraft('')}>New Personal Task</Button>} />
            </div>
          ) : (
            <ul className="personal-list">
              {personal.map((t, i) => <li key={i}><StatusIcon kind="todo" size={16} /> <span>{t}</span><button type="button" className="link-btn" onClick={() => savePersonal(personal.filter((_, j) => j !== i))}>Remove</button></li>)}
              {draft !== null ? (
                <li><input autoFocus className="personal-input" value={draft} placeholder="Type a task and press Enter" onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && draft.trim()) { savePersonal([...personal, draft.trim()]); setDraft(''); } if (e.key === 'Escape') setDraft(null); }} /></li>
              ) : <li><Button variant="link" onClick={() => setDraft('')}>New Personal Task</Button></li>}
            </ul>
          )}
        </section>
      </div>
      <NewTaskModal open={newOpen} onClose={() => setNewOpen(false)} assignToId={me.data?.userId} />
    </div>
  );
}
