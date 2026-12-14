import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Activity, Database, KeyRound, RotateCw, Send, SlidersHorizontal, Zap, Gauge } from 'lucide-react';
import { Button } from '../../ui/Button';
import { Field } from '../../ui/Field';
import { Modal } from '../../ui/Modal';
import { PageHeader } from '../../ui/PageHeader';
import { Select } from '../../ui/Select';
import { TextInput } from '../../ui/TextInput';
import { Toggle } from '../../ui/Toggle';
import { useToast } from '../../ui/Toast';
import { api } from '../../api';
import { DevJiraSection } from '../../integrations/jira/DevJiraSection';
import { DeliveryDrawer, DeliveryTable } from '../settings/webhooks/DeliveryLog';
import { fmtDate, useDeliveries, useDevSettings, useInvalidate, type DeliveryRow, type Faults } from '../settings/webhooks/api';
import '../settings/webhooks/webhooks.css';

const EVENT_TYPES = ['TASK_CREATED', 'TASK_UPDATED', 'TASK_DELETED', 'PROJECT_CREATED', 'PROJECT_UPDATED', 'PROJECT_ARCHIVED', 'PROJECT_DELETED', 'PHASE_CREATED', 'PHASE_UPDATED', 'PHASE_DELETED'];

function Section({ title, icon, children, note, wide }: { title: string; icon: React.ReactNode; children?: React.ReactNode; note?: string; wide?: boolean }) {
  return (
    <section className={wide ? 'card span-2' : 'card'}>
      <div className="dev-card-head"><span className="dev-card-ico">{icon}</span><h2>{title}</h2></div>
      {note && <div className="dev-card-note">{note}</div>}
      <div className="dev-card-body">{children}</div>
    </section>
  );
}

function DataSection() {
  const [confirm, setConfirm] = useState(false);
  const toast = useToast();
  const invalidate = useInvalidate();
  return (
    <Section title="Data" icon={<Database size={15} />} note="Wipe the database and load the seed data again. Webhooks, automations, settings and the delivery log are reset too.">
      <div><Button variant="danger" leading={<RotateCw size={14} />} onClick={() => setConfirm(true)}>Reset &amp; reseed</Button></div>
      <Modal open={confirm} onClose={() => setConfirm(false)} title="Reset and reseed?"
        actions={<><Button variant="secondary" onClick={() => setConfirm(false)}>Cancel</Button>
          <Button variant="danger" onClick={async () => {
            try { await api('/app/dev/reset', { method: 'POST' }); await invalidate('webhooks', 'automations', 'deliveries', 'dev-settings', 'faults', 'api-keys', 'dev-api-keys', 'dev-objects'); toast.show('Database reset', 'success'); }
            catch (e: any) { toast.show(e.message, 'error'); }
            setConfirm(false);
          }}>Reset</Button></>}>
        <p style={{ margin: 0 }}>This deletes all data you created and restores the seed data.</p>
      </Modal>
    </Section>
  );
}

function KeysSection() {
  const q = useQuery({ queryKey: ['dev-api-keys'], queryFn: () => api<{ data: Array<{ id: number; name: string; prefix: string; user: { firstName: string; lastName: string } | null; createdAt: number }> }>('/app/dev/api-keys').then((r) => r.data) });
  return (
    <Section title="API keys" icon={<KeyRound size={15} />} note="Send a key in the api-key header of /api/1.0 requests. The admin API (/__admin/*) takes the x-admin-token header; the default token is dev-admin-token (ADMIN_TOKEN overrides it).">
      <div className="wh-row"><span className="wh-muted">Default dev key</span><span className="dev-kbd">rl-mock-dev-key</span></div>
      <table className="dev-tbl">
        <thead><tr><th>Name</th><th>Prefix</th><th>User</th><th>Created</th></tr></thead>
        <tbody>{(q.data ?? []).map((k) => <tr key={k.id}><td>{k.name}</td><td className="wh-mono">{k.prefix}…</td><td>{k.user ? `${k.user.firstName} ${k.user.lastName}` : '—'}</td><td>{fmtDate(k.createdAt)}</td></tr>)}</tbody>
      </table>
    </Section>
  );
}

function DeliveriesSection() {
  const q = useDeliveries(10);
  const nav = useNavigate();
  const [open, setOpen] = useState<DeliveryRow | null>(null);
  return (
    <Section title="Recent deliveries" icon={<Send size={15} />} wide>
      <DeliveryTable rows={q.data ?? []} onOpen={setOpen} footer="Latest 10 deliveries. The full log lives under Settings, Webhooks." onEmptyAction={() => nav('/settings/webhooks')} />
      <DeliveryDrawer delivery={open} onClose={() => setOpen(null)} />
    </Section>
  );
}

function FireSection() {
  const objs = useQuery({ queryKey: ['dev-objects'], queryFn: () => api<{ tasks: any[]; projects: any[]; phases: any[] }>('/app/dev/objects') });
  const [type, setType] = useState('TASK_UPDATED');
  const [target, setTarget] = useState<string | null>(null);
  const [changed, setChanged] = useState('');
  const toast = useToast();
  const invalidate = useInvalidate();
  const kind = type.split('_')[0];
  const list = (kind === 'TASK' ? objs.data?.tasks : kind === 'PROJECT' ? objs.data?.projects : objs.data?.phases) ?? [];
  useEffect(() => setTarget(null), [kind]);
  const fire = async () => {
    if (!target) return toast.show('Pick an object first', 'error');
    const idKey = { TASK: 'taskId', PROJECT: 'projectId', PHASE: 'phaseId' }[kind]!;
    try {
      await api('/app/dev/events/fire', { method: 'POST', json: { eventType: type, [idKey]: Number(target), ...(type.endsWith('_UPDATED') && changed.trim() ? { changedFields: changed.split(',').map((s) => s.trim()).filter(Boolean) } : {}) } });
      await invalidate('deliveries');
      toast.show(`${type} fired`, 'success');
    } catch (e: any) { toast.show(e.message, 'error'); }
  };
  return (
    <Section title="Fire event" icon={<Zap size={15} />} note="Builds the event from the object's current state and sends it through the matching automations.">
      <div className="dev-form">
        <Field label="Event type">{(f) => <Select id={f.id} value={type} onChange={setType} options={EVENT_TYPES.map((t) => ({ value: t, label: t }))} />}</Field>
        <Field label={kind === 'TASK' ? 'Task' : kind === 'PROJECT' ? 'Project' : 'Phase'}>
          {(f) => <Select id={f.id} searchable value={target} onChange={setTarget} placeholder="Select…" options={list.map((o: any) => ({ value: String(o.id), label: `#${o.id} ${o.name}` }))} />}
        </Field>
        {type.endsWith('_UPDATED') && <Field label="Changed fields (optional, comma separated)">{(f) => <TextInput id={f.id} value={changed} onChange={(e) => setChanged(e.target.value)} placeholder="taskName" />}</Field>}
      </div>
      <div><Button onClick={fire}>Fire event</Button></div>
    </Section>
  );
}

function FaultsSection() {
  const q = useQuery({ queryKey: ['faults'], queryFn: () => api<Faults>('/app/dev/faults') });
  const [f, setF] = useState<Faults | null>(null);
  const toast = useToast();
  useEffect(() => { if (q.data) setF(q.data); }, [q.data]);
  if (!f) return <Section title="Fault injection" icon={<Gauge size={15} />} />;
  const num = (k: keyof Faults) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: Number(e.target.value) });
  const save = async (next: Faults) => {
    try { setF(await api<Faults>('/app/dev/faults', { method: 'PUT', json: next })); toast.show('Fault settings saved', 'success'); } catch (e: any) { toast.show(e.message, 'error'); }
  };
  return (
    <Section title="Fault injection" icon={<Gauge size={15} />} note="Applies to /api/1.0/* requests only.">
      <div className="dev-form">
        <Field label="Latency (ms)">{(x) => <TextInput id={x.id} type="number" min={0} value={f.latencyMs} onChange={num('latencyMs')} />}</Field>
        <Field label="Latency jitter (ms)">{(x) => <TextInput id={x.id} type="number" min={0} value={f.latencyJitterMs} onChange={num('latencyJitterMs')} />}</Field>
        <Field label="Error rate (0 to 1)">{(x) => <TextInput id={x.id} type="number" min={0} max={1} step={0.1} value={f.errorRate} onChange={num('errorRate')} />}</Field>
        <Field label="Error status">{(x) => <Select id={x.id} value={String(f.errorStatus)} onChange={(v) => setF({ ...f, errorStatus: Number(v) as Faults['errorStatus'] })} options={['429', '500', '503'].map((v) => ({ value: v, label: v }))} />}</Field>
        <Field label="Path pattern (regex, optional)">{(x) => <TextInput id={x.id} value={f.pathPattern ?? ''} placeholder="/tasks" onChange={(e) => setF({ ...f, pathPattern: e.target.value || undefined })} />}</Field>
      </div>
      <div className="wh-row"><Button onClick={() => save(f)}>Save</Button><Button variant="secondary" onClick={() => save({ latencyMs: 0, latencyJitterMs: 0, errorRate: 0, errorStatus: 500 })}>Clear faults</Button></div>
    </Section>
  );
}

function SettingsSection() {
  const q = useDevSettings();
  const [allow, setAllow] = useState('');
  const toast = useToast();
  const invalidate = useInvalidate();
  useEffect(() => { if (q.data) setAllow(q.data.webhookHttpAllowlist.join(', ')); }, [q.data]);
  const put = async (json: object) => {
    try { await api('/app/dev/settings', { method: 'PUT', json }); await invalidate('dev-settings'); toast.show('Settings saved', 'success'); } catch (e: any) { toast.show(e.message, 'error'); }
  };
  if (!q.data) return <Section title="Settings" icon={<SlidersHorizontal size={15} />} />;
  return (
    <Section title="Settings" icon={<SlidersHorizontal size={15} />}>
      <div className="wh-row" style={{ justifyContent: 'space-between' }}>
        <div><strong>Emit project and phase events</strong><div className="wh-muted">Off by default, as in Rocketlane: only task events are documented as reachable.</div></div>
        <Toggle checked={q.data.emitProjectPhaseEvents} label="Emit project and phase events" onChange={(v) => put({ emitProjectPhaseEvents: v })} />
      </div>
      <Field label="Hosts allowed over plain http (comma separated)" help="localhost and 127.0.0.1 are always allowed.">{(f) => <TextInput id={f.id} value={allow} onChange={(e) => setAllow(e.target.value)} placeholder="hooks.internal, host.docker.internal" />}</Field>
      <div><Button onClick={() => put({ webhookHttpAllowlist: allow.split(',').map((s) => s.trim()).filter(Boolean) })}>Save allowlist</Button></div>
    </Section>
  );
}

/** /__dev: reset, keys, deliveries, fire event, faults, settings.  */
export function DevScreen() {
  return (
    <div style={{ overflow: 'auto', flex: 1 }}>
      <PageHeader icon={<Activity size={18} />} title="Dev panel" subtitle="Drive and inspect the mock: reset data, fire events, inject faults, simulate Jira." />
      <div className="dev-grid">
        <FireSection />
        <DataSection />
        <FaultsSection />
        <SettingsSection />
        <KeysSection />
        <DeliveriesSection />
        <div className="span-2"><DevJiraSection /></div>
      </div>
    </div>
  );
}
