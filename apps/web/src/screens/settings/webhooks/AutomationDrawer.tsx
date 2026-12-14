import { useEffect, useMemo, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { Button } from '../../../ui/Button';
import { Drawer } from '../../../ui/Drawer';
import { Field } from '../../../ui/Field';
import { IconButton } from '../../../ui/IconButton';
import { Select } from '../../../ui/Select';
import { TextInput } from '../../../ui/TextInput';
import { useToast } from '../../../ui/Toast';
import { api } from '../../../api';
import { JsonView } from './JsonView';
import { useInvalidate, useWebhooks, type AutomationRow, type Condition } from './api';
import './webhooks.css';

export const TRIGGERS = [
  { value: 'TASK_CREATED', label: 'Task created', group: 'task' },
  { value: 'TASK_UPDATED', label: 'Task updated', group: 'task' },
  { value: 'TASK_DELETED', label: 'Task deleted', group: 'task' },
  { value: 'PROJECT_CREATED', label: 'Project created', group: 'extra' },
  { value: 'PROJECT_UPDATED', label: 'Project updated', group: 'extra' },
  { value: 'PROJECT_ARCHIVED', label: 'Project archived', group: 'extra' },
  { value: 'PROJECT_DELETED', label: 'Project deleted', group: 'extra' },
  { value: 'PHASE_CREATED', label: 'Phase created', group: 'extra' },
  { value: 'PHASE_UPDATED', label: 'Phase updated', group: 'extra' },
  { value: 'PHASE_DELETED', label: 'Phase deleted', group: 'extra' },
];
export const FIELDS = [
  { value: 'phase', label: 'Phase' }, { value: 'status', label: 'Status' }, { value: 'assignee', label: 'Assignee (email)' },
  { value: 'priority', label: 'Priority' }, { value: 'taskName', label: 'Task name' }, { value: 'type', label: 'Type' },
  { value: 'field:', label: 'Custom field (id)' },
];
const OPS = ['is', 'is not', 'contains', 'does not contain', 'is empty', 'is not empty'].map((o) => ({ value: o, label: o }));

const ME = { emailId: 'bobo@rocketlane.com', userId: 1, firstName: 'Bob', lastName: 'Odenkrik' };
function samplePayload(trigger: string, hook?: { id: number; name: string }) {
  const kind = trigger.split('_')[0];
  const objects: Record<string, any> = {
    TASK: { task: { taskId: 318, taskName: 'Hire Chief Operating Officer', archived: false, progress: 0, type: 'TASK', project: { projectId: 110, projectName: 'Hamlin, Hamlin & McGill' }, phase: { phaseId: 115, phaseName: 'Hire for different roles' }, status: { value: 1, label: 'To do' }, assignees: { members: [ME] }, priority: { value: 1, label: 'high' } } },
    PROJECT: { project: { projectId: 110, projectName: 'Hamlin, Hamlin & McGill', archived: false, status: { value: 1, label: 'To do' } } },
    PHASE: { phase: { phaseId: 115, phaseName: 'Hire for different roles', project: { projectId: 110, projectName: 'Hamlin, Hamlin & McGill' } } },
  };
  return {
    eventId: '3f1c2a64-…', resourceType: kind, eventType: trigger, version: '1.0', data: objects[kind],
    ...(trigger.endsWith('_UPDATED') ? { changeLog: { changedFields: [kind === 'TASK' ? 'taskName' : kind === 'PROJECT' ? 'projectName' : 'phaseName'], from: { name: 'Old name' }, to: { name: 'New name' } } } : {}),
    source: { webhook: { webhookId: hook?.id ?? 1, webhookName: hook?.name ?? 'Your webhook' }, actor: ME },
    eventOccurredAt: 1704199907693, eventTriggeredAt: 1704199908692,
  };
}

interface Row extends Condition { custom?: string }

export function AutomationDrawer({ open, automation, extraEnabled, onClose }: { open: boolean; automation: AutomationRow | null; extraEnabled: boolean; onClose: () => void }) {
  const hooks = useWebhooks();
  const [name, setName] = useState('');
  const [trigger, setTrigger] = useState('TASK_CREATED');
  const [logic, setLogic] = useState<'and' | 'or'>('and');
  const [rows, setRows] = useState<Row[]>([]);
  const [webhookId, setWebhookId] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const invalidate = useInvalidate();
  const toast = useToast();

  useEffect(() => {
    if (!open) return;
    setName(automation?.name ?? ''); setTrigger(automation?.trigger ?? 'TASK_CREATED'); setLogic(automation?.filter?.logic ?? 'and');
    setRows((automation?.filter?.items ?? []).map((c) => ({ ...c, value: c.value == null ? '' : String(c.value) })));
    setWebhookId(automation ? String(automation.webhookId) : null); setErr(null);
  }, [open, automation]);

  const hook = hooks.data?.find((h) => String(h.id) === webhookId);
  const preview = useMemo(() => samplePayload(trigger, hook), [trigger, hook]);
  const patch = (i: number, p: Partial<Row>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...p } : x)));

  const save = async () => {
    setErr(null);
    if (!name.trim()) return setErr('Name is required');
    if (!webhookId) return setErr('Choose a webhook to send to');
    setSaving(true);
    try {
      const items = rows.filter((r) => r.field).map((r) => ({ field: r.field, op: r.op, ...(r.op.includes('empty') ? {} : { value: r.value ?? '' }) }));
      const json = { name, trigger, webhookId: Number(webhookId), filter: items.length ? { logic, items } : null };
      if (automation) await api(`/app/automations/${automation.id}`, { method: 'PUT', json });
      else await api('/app/automations', { method: 'POST', json });
      await invalidate('automations');
      toast.show('Automation saved', 'success');
      onClose();
    } catch (e: any) { setErr(e.message); } finally { setSaving(false); }
  };

  return (
    <Drawer open={open} onClose={onClose} title={automation ? 'Edit automation' : 'New automation'} subtitle="When something happens, send a webhook." width={720} onSave={save} saving={saving}>
      <div className="wh-stack">
        <Field label="Name" required>{(f) => <TextInput id={f.id} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Notify CRM on task changes" />}</Field>
        <div className="ab-flow">
          <div className="ab-step">
            <span className="ab-tag">When</span>
            <div className="ab-content">
              <Field label="Trigger" required help={!extraEnabled ? 'Turn on project and phase events in the dev panel to use the greyed-out triggers.' : undefined}>
                {(f) => <Select id={f.id} value={trigger} onChange={setTrigger}
                  options={TRIGGERS.map((t) => ({ value: t.value, label: t.label, disabled: t.group === 'extra' && !extraEnabled && t.value !== automation?.trigger, disabledReason: 'Turn on project and phase events in the dev panel' }))} />}
              </Field>
            </div>
          </div>
          <div className="ab-step">
            <span className="ab-tag">And</span>
            <div className="ab-content">
              <div className="wh-row" style={{ justifyContent: 'space-between' }}>
                <h4 style={{ margin: 0, fontSize: 13 }}>Filters <span className="wh-muted">(optional)</span></h4>
                {rows.length > 1 && <Select<'and' | 'or'> value={logic} onChange={setLogic} options={[{ value: 'and', label: 'Match all (And)' }, { value: 'or', label: 'Match any (Or)' }]} aria-label="Combine filters with" />}
              </div>
              {rows.length === 0 && <div className="wh-muted">Runs for every matching event. Add a filter to narrow it down.</div>}
              {rows.map((r, i) => {
                const custom = r.field.startsWith('field:');
                return (
                  <div key={i} className="ab-filter">
                    <span className="lg">{i === 0 ? 'Where' : logic === 'and' ? 'And' : 'Or'}</span>
                    <div>
                      <Select value={custom ? 'field:' : r.field} onChange={(v) => patch(i, { field: v })} options={FIELDS} aria-label="Field" />
                      {custom && <TextInput style={{ marginTop: 6 }} placeholder="Field id" value={r.field.slice(6)} onChange={(e) => patch(i, { field: `field:${e.target.value}` })} aria-label="Custom field id" />}
                    </div>
                    <Select value={r.op} onChange={(v) => patch(i, { op: v })} options={OPS} aria-label="Operator" />
                    <TextInput value={r.op.includes('empty') ? '' : r.value ?? ''} disabled={r.op.includes('empty')} onChange={(e) => patch(i, { value: e.target.value })} placeholder="Value" aria-label="Value" />
                    <IconButton icon={<X size={14} />} label="Remove filter" size="sm" onClick={() => setRows((l) => l.filter((_, j) => j !== i))} />
                  </div>
                );
              })}
              <div><Button variant="secondary" size="sm" leading={<Plus size={14} />} onClick={() => setRows((l) => [...l, { field: 'phase', op: 'is', value: '' }])}>Add filter</Button></div>
            </div>
          </div>
          <div className="ab-step">
            <span className="ab-tag is-then">Then</span>
            <div className="ab-content">
              <div className="wh-row">
                <span style={{ minWidth: 100, fontWeight: 500 }}>Send webhook</span>
                <div style={{ flex: 1 }}><Select value={webhookId} onChange={setWebhookId} placeholder={hooks.data?.length ? 'Select a webhook' : 'No webhooks yet; add one first'} options={(hooks.data ?? []).map((h) => ({ value: String(h.id), label: h.name, description: h.url }))} aria-label="Webhook" /></div>
              </div>
            </div>
          </div>
        </div>
        <div className="wh-sec"><h4>Payload preview</h4><JsonView value={preview} label="payload" /></div>
        {err && <div className="wh-err">{err}</div>}
      </div>
    </Drawer>
  );
}
