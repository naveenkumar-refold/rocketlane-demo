import { useState } from 'react';
import { MoreVertical, Pencil, Plus, Trash2, Zap } from 'lucide-react';
import { Button } from '../../ui/Button';
import { EmptyState } from '../../ui/EmptyState';
import { IconButton } from '../../ui/IconButton';
import { Menu } from '../../ui/Menu';
import { PageHeader } from '../../ui/PageHeader';
import { Table, type Column } from '../../ui/Table';
import { Toggle } from '../../ui/Toggle';
import { useToast } from '../../ui/Toast';
import { api } from '../../api';
import { AutomationDrawer, TRIGGERS } from './webhooks/AutomationDrawer';
import { useAutomations, useDevSettings, useInvalidate, useWebhooks, type AutomationRow } from './webhooks/api';
import './webhooks/webhooks.css';

/** Settings → Automations: trigger + optional filter + "Send webhook" action. */
export function AutomationsScreen() {
  const q = useAutomations();
  const hooks = useWebhooks();
  const settings = useDevSettings();
  const [drawer, setDrawer] = useState<{ a: AutomationRow | null } | null>(null);
  const invalidate = useInvalidate();
  const toast = useToast();
  const rows = q.data ?? [];
  const hookName = (id: number) => hooks.data?.find((h) => h.id === id)?.name ?? `#${id}`;

  const cols: Column<AutomationRow>[] = [
    { key: 'name', header: 'Name', width: 240, render: (a) => <strong style={{ fontWeight: 500 }}>{a.name}</strong> },
    { key: 'trigger', header: 'Trigger', width: 170, render: (a) => TRIGGERS.find((t) => t.value === a.trigger)?.label ?? a.trigger },
    { key: 'filter', header: 'Filter', render: (a) => (a.filter?.items.length ? `${a.filter.items.length} condition${a.filter.items.length > 1 ? 's' : ''} (${a.filter.logic})` : '—') },
    { key: 'action', header: 'Action', width: 220, render: (a) => `Send webhook: ${hookName(a.webhookId)}` },
    {
      key: 'on', header: 'Enabled', width: 90,
      render: (a) => <Toggle checked={a.enabled} label={`Enable ${a.name}`} onChange={async (v) => { await api(`/app/automations/${a.id}`, { method: 'PUT', json: { enabled: v } }); await invalidate('automations'); }} />,
    },
    {
      key: 'menu', header: '', width: 64,
      render: (a) => (
        <Menu align="right" items={[
          { label: 'Edit', icon: <Pencil size={14} />, onSelect: () => setDrawer({ a }) },
          { label: 'Delete', icon: <Trash2 size={14} />, danger: true, onSelect: async () => { try { await api(`/app/automations/${a.id}`, { method: 'DELETE' }); await invalidate('automations'); } catch (e: any) { toast.show(e.message, 'error'); } } },
        ]} trigger={(p) => <IconButton icon={<MoreVertical size={16} />} label="More actions" {...p} />} />
      ),
    },
  ];

  const empty = q.isSuccess && rows.length === 0;
  return (
    <>
      <PageHeader title="Automations" subtitle="Run actions, such as sending a webhook, when events happen in Rocketlane."
        actions={q.isSuccess && !empty ? <Button trailing={<Plus size={15} />} onClick={() => setDrawer({ a: null })}>New automation</Button> : undefined} />
      {empty ? (
        <div style={{ margin: 'auto', paddingBottom: 90, flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <EmptyState icon={<Zap size={56} strokeWidth={1.2} />} title="Automations" text="Send a webhook when a task is created, updated or deleted."
            action={<Button trailing={<Plus size={15} />} onClick={() => setDrawer({ a: null })}>New automation</Button>} />
        </div>
      ) : q.isSuccess ? (
        <div className="wh-body"><Table columns={cols} rows={rows} rowKey={(a) => a.id} aria-label="Automations" /></div>
      ) : null}
      <AutomationDrawer open={!!drawer} automation={drawer?.a ?? null} extraEnabled={!!settings.data?.emitProjectPhaseEvents} onClose={() => setDrawer(null)} />
    </>
  );
}
