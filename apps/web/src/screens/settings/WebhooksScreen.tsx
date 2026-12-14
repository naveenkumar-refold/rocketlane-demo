import { useMemo, useState } from 'react';
import { Lock, MoreVertical, Pencil, Plus, Trash2, Webhook } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../ui/Button';
import { EmptyState } from '../../ui/EmptyState';
import { IconButton } from '../../ui/IconButton';
import { Menu } from '../../ui/Menu';
import { Modal } from '../../ui/Modal';
import { PageHeader } from '../../ui/PageHeader';
import { Skeleton } from '../../ui/Skeleton';
import { Table, type Column } from '../../ui/Table';
import { Tabs } from '../../ui/Tabs';
import { Toggle } from '../../ui/Toggle';
import { useToast } from '../../ui/Toast';
import { api } from '../../api';
import { DeliveryLog } from './webhooks/DeliveryLog';
import { WebhookDrawer } from './webhooks/WebhookDrawer';
import { fmtTime, relTime, useDeliveries, useInvalidate, useWebhooks, type DeliveryRow, type WebhookRow } from './webhooks/api';
import './webhooks/webhooks.css';

/** Settings → Webhooks: endpoints with a working enabled switch, plus the delivery log. */
export function WebhooksScreen() {
  const q = useWebhooks();
  const deliveries = useDeliveries(100);
  const nav = useNavigate();
  const [tab, setTab] = useState('webhooks');
  const [drawer, setDrawer] = useState<{ webhook: WebhookRow | null } | null>(null);
  const [del, setDel] = useState<WebhookRow | null>(null);
  const invalidate = useInvalidate();
  const toast = useToast();
  const rows = q.data ?? [];
  const last = useMemo(() => {
    const m = new Map<number, DeliveryRow>();
    for (const d of [...(deliveries.data ?? [])].sort((a, b) => a.sentAt - b.sentAt)) m.set(d.webhookId, d);
    return m;
  }, [deliveries.data]);

  const setEnabled = async (w: WebhookRow, enabled: boolean) => {
    try { await api(`/app/webhooks/${w.id}`, { method: 'PUT', json: { enabled } }); await invalidate('webhooks'); toast.show(`${w.name} ${enabled ? 'enabled' : 'disabled'}`, 'success'); }
    catch (e: any) { toast.show(e.message, 'error'); }
  };

  const cols: Column<WebhookRow>[] = [
    { key: 'name', header: 'Webhook', width: 230, render: (w) => <div className="wh-name"><strong>{w.name}{w.basicAuth && <Lock size={12} style={{ marginLeft: 6, color: 'var(--text-muted)' }} aria-label="Basic auth on" />}</strong>{w.description && <span>{w.description}</span>}</div> },
    { key: 'url', header: 'URL', width: 250, render: (w) => <span className="wh-mono wh-url" title={w.url}>{w.url}</span> },
    { key: 'enabled', header: 'Status', width: 125, render: (w) => <span className="wh-switch"><Toggle size="sm" checked={w.enabled} label={`Enable ${w.name}`} onChange={(v) => void setEnabled(w, v)} />{w.enabled ? 'Enabled' : 'Paused'}</span> },
    {
      key: 'last', header: 'Last delivery', width: 190,
      render: (w) => {
        const d = last.get(w.id);
        if (!d) return <span className="wh-muted">No deliveries</span>;
        return <span title={fmtTime(d.sentAt)}><span className={`wh-dot ${d.ok ? 'ok' : 'fail'}`} />{d.responseStatus ?? 'Failed'} · {relTime(d.sentAt)}</span>;
      },
    },
    {
      key: 'menu', header: '', width: 64,
      render: (w) => (
        <Menu align="right" items={[
          { label: 'Edit', icon: <Pencil size={14} />, onSelect: () => setDrawer({ webhook: w }) },
          { label: 'Delete', icon: <Trash2 size={14} />, danger: true, onSelect: () => setDel(w) },
        ]} trigger={(p) => <IconButton icon={<MoreVertical size={16} />} label={`Actions for ${w.name}`} {...p} />} />
      ),
    },
  ];

  const add = <Button leading={<Plus size={15} />} onClick={() => setDrawer({ webhook: null })}>Add webhook</Button>;
  return (
    <>
      <PageHeader icon={<Webhook size={18} />} title="Webhooks" subtitle="Send event notifications to a URL of your choice, then watch every delivery."
        actions={q.isSuccess && rows.length > 0 ? add : undefined} />
      {q.isLoading ? (
        <div className="wh-skel">{[0, 1, 2].map((i) => <Skeleton key={i} h={52} r={10} />)}</div>
      ) : (
        <div className="wh-body">
          <Tabs className="wh-tabs" variant="plain" activeKey={tab} onChange={setTab} items={[{ key: 'webhooks', label: 'Webhooks' }, { key: 'log', label: 'Delivery log' }]} />
          {tab === 'webhooks' ? (
            <Table columns={cols} rows={rows} rowKey={(w) => w.id} aria-label="Webhooks"
              empty={<EmptyState icon={<Webhook />} title="No webhooks yet" text="Add an endpoint, then create an automation to send events to it." action={add} />} />
          ) : <DeliveryLog onEmptyAction={() => nav('/__dev')} />}
        </div>
      )}
      <WebhookDrawer open={!!drawer} webhook={drawer?.webhook ?? null} onClose={() => setDrawer(null)} />
      <Modal open={!!del} onClose={() => setDel(null)} title="Delete webhook?"
        actions={<>
          <Button variant="secondary" onClick={() => setDel(null)}>Cancel</Button>
          <Button variant="danger" onClick={async () => {
            if (!del) return;
            try { await api(`/app/webhooks/${del.id}`, { method: 'DELETE' }); await invalidate('webhooks', 'automations'); toast.show('Webhook deleted', 'success'); }
            catch (e: any) { toast.show(e.message, 'error'); }
            setDel(null);
          }}>Delete</Button>
        </>}>
        {del && <p style={{ margin: 0 }}>“{del.name}” and any automations that send to it will be removed.</p>}
      </Modal>
    </>
  );
}
