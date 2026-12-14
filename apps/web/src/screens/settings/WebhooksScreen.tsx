import { useState } from 'react';
import { MoreVertical, Pencil, Plus, Trash2, Webhook } from 'lucide-react';
import { Button } from '../../ui/Button';
import { EmptyState } from '../../ui/EmptyState';
import { IconButton } from '../../ui/IconButton';
import { Menu } from '../../ui/Menu';
import { Modal } from '../../ui/Modal';
import { PageHeader } from '../../ui/PageHeader';
import { Table, type Column } from '../../ui/Table';
import { Tabs } from '../../ui/Tabs';
import { useToast } from '../../ui/Toast';
import { api } from '../../api';
import { DeliveryLog } from './webhooks/DeliveryLog';
import { WebhookDrawer } from './webhooks/WebhookDrawer';
import { fmtDate, useInvalidate, useWebhooks, type WebhookRow } from './webhooks/api';
import './webhooks/webhooks.css';

/** Settings → Webhooks (screenshots 34, 35) plus the delivery log. */
export function WebhooksScreen() {
  const q = useWebhooks();
  const [tab, setTab] = useState('webhooks');
  const [drawer, setDrawer] = useState<{ webhook: WebhookRow | null } | null>(null);
  const [del, setDel] = useState<WebhookRow | null>(null);
  const invalidate = useInvalidate();
  const toast = useToast();
  const rows = q.data ?? [];
  const empty = q.isSuccess && rows.length === 0;

  const cols: Column<WebhookRow>[] = [
    { key: 'name', header: 'Name', width: 220, render: (w) => <strong style={{ fontWeight: 500 }}>{w.name}</strong> },
    { key: 'url', header: 'URL', render: (w) => <span className="wh-mono">{w.url}</span> },
    { key: 'desc', header: 'Description', render: (w) => w.description ?? '—' },
    { key: 'auth', header: 'Basic auth', width: 110, render: (w) => (w.basicAuth ? <span className="wh-badge ok">On</span> : <span className="wh-badge muted">Off</span>) },
    { key: 'created', header: 'Created', width: 130, render: (w) => fmtDate(w.createdAt) },
    {
      key: 'menu', header: '', width: 64,
      render: (w) => (
        <Menu align="right" items={[
          { label: 'Edit', icon: <Pencil size={14} />, onSelect: () => setDrawer({ webhook: w }) },
          { label: 'Delete', icon: <Trash2 size={14} />, danger: true, onSelect: () => setDel(w) },
        ]} trigger={(p) => <IconButton icon={<MoreVertical size={16} />} label="More actions" {...p} />} />
      ),
    },
  ];

  return (
    <>
      <PageHeader title="Send webhooks" subtitle="Configure webhooks to send event notifications securely at a URL of your choice."
        actions={!empty && q.isSuccess ? <Button trailing={<Plus size={15} />} onClick={() => setDrawer({ webhook: null })}>Add webhook</Button> : undefined} />
      {empty ? (
        <div style={{ margin: 'auto', paddingBottom: 90, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 1 }}>
          <div style={{ marginLeft: -386 }}>
            <EmptyState align="left" icon={<Webhook size={56} strokeWidth={1.2} />} title="Webhooks" text="Use Rocketlane webhooks to notify your app or web application when events occur in Rocketlane."
              action={<Button trailing={<Plus size={15} />} onClick={() => setDrawer({ webhook: null })}>Add webhook</Button>} />
          </div>
        </div>
      ) : q.isSuccess ? (
        <div className="wh-body">
          <Tabs variant="plain" activeKey={tab} onChange={setTab} items={[{ key: 'webhooks', label: 'Webhooks' }, { key: 'log', label: 'Delivery log' }]} />
          {tab === 'webhooks' ? <Table columns={cols} rows={rows} rowKey={(w) => w.id} aria-label="Webhooks" /> : <DeliveryLog />}
        </div>
      ) : null}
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
