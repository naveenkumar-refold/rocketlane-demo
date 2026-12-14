import { useState } from 'react';
import { ArrowRight, MoreVertical, Pencil, Plus, Trash2, Webhook, Zap } from 'lucide-react';
import { Button } from '../../ui/Button';
import { EmptyState } from '../../ui/EmptyState';
import { IconButton } from '../../ui/IconButton';
import { Menu } from '../../ui/Menu';
import { Modal } from '../../ui/Modal';
import { PageHeader } from '../../ui/PageHeader';
import { Skeleton } from '../../ui/Skeleton';
import { Table, type Column } from '../../ui/Table';
import { Toggle } from '../../ui/Toggle';
import { useToast } from '../../ui/Toast';
import { api } from '../../api';
import { AutomationDrawer, FIELDS } from './webhooks/AutomationDrawer';
import { TRIGGER_LABELS, useAutomations, useDevSettings, useInvalidate, useWebhooks, type AutomationRow } from './webhooks/api';
import './webhooks/webhooks.css';

const fieldLabel = (f: string) => FIELDS.find((x) => x.value === f)?.label.replace(/ \(.*\)$/, '') ?? (f.startsWith('field:') ? `Field ${f.slice(6)}` : f);

function filterSummary(a: AutomationRow): string {
  const items = a.filter?.items ?? [];
  if (!items.length) return 'Every event';
  return items.map((c: any) => c.field ? `${fieldLabel(c.field)} ${c.op}${c.op.includes('empty') ? '' : ` ${c.value ?? ''}`}` : 'Group').join(a.filter?.logic === 'or' ? ' or ' : ' and ');
}

/** Settings → Automations: "When [trigger] and [filters] then [send webhook]". */
export function AutomationsScreen() {
  const q = useAutomations();
  const hooks = useWebhooks();
  const settings = useDevSettings();
  const [drawer, setDrawer] = useState<{ a: AutomationRow | null } | null>(null);
  const [del, setDel] = useState<AutomationRow | null>(null);
  const invalidate = useInvalidate();
  const toast = useToast();
  const rows = q.data ?? [];
  const hookName = (id: number) => hooks.data?.find((h) => h.id === id)?.name ?? `#${id}`;

  const setEnabled = async (a: AutomationRow, enabled: boolean) => {
    try { await api(`/app/automations/${a.id}`, { method: 'PUT', json: { enabled } }); await invalidate('automations'); toast.show(`${a.name} ${enabled ? 'enabled' : 'disabled'}`, 'success'); }
    catch (e: any) { toast.show(e.message, 'error'); }
  };

  const cols: Column<AutomationRow>[] = [
    { key: 'name', header: 'Automation', width: 170, render: (a) => <strong style={{ fontWeight: 500 }}>{a.name}</strong> },
    { key: 'trigger', header: 'When', width: 125, render: (a) => <span className="wh-chip">{TRIGGER_LABELS[a.trigger] ?? a.trigger}</span> },
    { key: 'filter', header: 'Filter', width: 200, render: (a) => <span className="wh-muted" title={filterSummary(a)}>{filterSummary(a)}</span> },
    { key: 'action', header: 'Then', width: 215, render: (a) => <span className="wh-row" style={{ gap: 6 }}><ArrowRight size={13} color="var(--text-faint)" /><span className="wh-chip is-plain"><Webhook size={12} />{hookName(a.webhookId)}</span></span> },
    { key: 'on', header: 'On', width: 70, render: (a) => <Toggle size="sm" checked={a.enabled} label={`Enable ${a.name}`} onChange={(v) => void setEnabled(a, v)} /> },
    {
      key: 'menu', header: '', width: 64,
      render: (a) => (
        <Menu align="right" items={[
          { label: 'Edit', icon: <Pencil size={14} />, onSelect: () => setDrawer({ a }) },
          { label: 'Delete', icon: <Trash2 size={14} />, danger: true, onSelect: () => setDel(a) },
        ]} trigger={(p) => <IconButton icon={<MoreVertical size={16} />} label={`Actions for ${a.name}`} {...p} />} />
      ),
    },
  ];

  const add = <Button leading={<Plus size={15} />} onClick={() => setDrawer({ a: null })}>New automation</Button>;
  return (
    <>
      <PageHeader icon={<Zap size={18} />} title="Automations" subtitle="Send a webhook when something happens in Rocketlane."
        actions={q.isSuccess && rows.length > 0 ? add : undefined} />
      {q.isLoading ? <div className="wh-skel">{[0, 1, 2].map((i) => <Skeleton key={i} h={52} r={10} />)}</div> : (
        <div className="wh-body">
          <Table columns={cols} rows={rows} rowKey={(a) => a.id} aria-label="Automations"
            empty={<EmptyState icon={<Zap />} title="No automations yet" text="Pick a trigger, optionally filter it, and choose the webhook to send." action={add} />} />
        </div>
      )}
      <AutomationDrawer open={!!drawer} automation={drawer?.a ?? null} extraEnabled={!!settings.data?.emitProjectPhaseEvents} onClose={() => setDrawer(null)} />
      <Modal open={!!del} onClose={() => setDel(null)} title="Delete automation?" actions={<>
        <Button variant="secondary" onClick={() => setDel(null)}>Cancel</Button>
        <Button variant="danger" onClick={async () => {
          const a = del!; setDel(null);
          try { await api(`/app/automations/${a.id}`, { method: 'DELETE' }); await invalidate('automations'); toast.show('Automation deleted', 'success'); } catch (e: any) { toast.show(e.message, 'error'); }
        }}>Delete</Button></>}>
        “{del?.name}” will stop sending webhooks.
      </Modal>
    </>
  );
}
