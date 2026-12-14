import { useState } from 'react';
import { Button } from '../../ui/Button';
import { Field } from '../../ui/Field';
import { Modal } from '../../ui/Modal';
import { Select } from '../../ui/Select';
import { TextInput } from '../../ui/TextInput';
import { del, post, useGet, useRun } from '../../data/hooks';
import type { TaskDetail } from '../../data/types';
import { usePaneParam } from '../../layouts/usePaneParam';
void del;

/** "New task" dialog used on Home and All tasks: pick a project and a name, then open the new task. */
export function NewTaskModal({ open, onClose, assignToId }: { open: boolean; onClose: () => void; assignToId?: number }) {
  const projects = useGet<{ data: Array<{ projectId: number; name: string }> }>(['projects'], '/app/projects');
  const [projectId, setProjectId] = useState<string>('');
  const [name, setName] = useState('');
  const run = useRun();
  const pane = usePaneParam();
  const create = async () => {
    const t = await run(() => post<TaskDetail>('/app/tasks', { projectId: Number(projectId), name, assigneeIds: assignToId ? [assignToId] : undefined }), { success: 'Task created' });
    if (t) { setName(''); onClose(); pane.open('task', t.taskId); }
  };
  return (
    <Modal open={open} onClose={onClose} title="New task" actions={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={create} disabled={!projectId || !name.trim()}>Create task</Button></>}>
      <div className="form-stack">
        <Field label="Project" required>{(f) => <Select id={f.id} value={projectId} onChange={setProjectId} searchable placeholder="Select a project" options={(projects.data?.data ?? []).map((p) => ({ value: String(p.projectId), label: p.name }))} />}</Field>
        <Field label="Task name" required>{(f) => <TextInput id={f.id} value={name} onChange={(e) => setName(e.target.value)} placeholder="What needs to be done?" autoFocus />}</Field>
      </div>
    </Modal>
  );
}
