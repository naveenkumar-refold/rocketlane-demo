import { useState } from 'react';
import { RotateCw, Send } from 'lucide-react';
import { Button } from '../../../ui/Button';
import { Drawer } from '../../../ui/Drawer';
import { EmptyState } from '../../../ui/EmptyState';
import { Skeleton } from '../../../ui/Skeleton';
import { StatusPill } from '../../../ui/StatusPill';
import { Table, type Column } from '../../../ui/Table';
import { useToast } from '../../../ui/Toast';
import { api } from '../../../api';
import { JsonView } from './JsonView';
import { fmtTime, relTime, useDeliveries, useInvalidate, type DeliveryRow } from './api';
import './webhooks.css';

/** Colour-coded result: 2xx green, 4xx amber, 5xx / no response red. */
export const StatusBadge = ({ d }: { d: DeliveryRow }) => {
  const kind = d.ok ? 'done' : d.responseStatus != null && d.responseStatus < 500 ? 'blocked' : 'overdue';
  return <StatusPill kind={kind} dot label={d.responseStatus != null ? `${d.responseStatus} ${d.ok ? 'OK' : 'Failed'}` : 'No response'} />;
};

export function useRetry() {
  const invalidate = useInvalidate();
  const toast = useToast();
  return async (d: DeliveryRow) => {
    try {
      const r = await api<DeliveryRow>(`/app/deliveries/${d.id}/retry`, { method: 'POST' });
      toast.show(r.ok ? 'Retry delivered' : `Retry failed${r.responseStatus ? ` (${r.responseStatus})` : ''}`, r.ok ? 'success' : 'error');
    } catch (e: any) { toast.show(e.message, 'error'); }
    await invalidate('deliveries');
  };
}

export function DeliveryTable({ rows, onOpen, footer, onEmptyAction }: { rows: DeliveryRow[]; onOpen: (d: DeliveryRow) => void; footer?: string; onEmptyAction?: () => void }) {
  const retry = useRetry();
  const cols: Column<DeliveryRow>[] = [
    { key: 'status', header: 'Result', width: 150, render: (d) => <StatusBadge d={d} /> },
    { key: 'event', header: 'Event', width: 160, render: (d) => <span className="wh-evt">{d.eventType ?? '—'}</span> },
    { key: 'hook', header: 'Webhook', width: 140, render: (d) => d.webhookName ?? `#${d.webhookId}` },
    { key: 'time', header: 'Sent', width: 110, render: (d) => <span title={fmtTime(d.sentAt)}>{relTime(d.sentAt)}</span> },
    { key: 'latency', header: 'Latency', width: 90, render: (d) => (d.latencyMs != null ? `${d.latencyMs} ms` : '—') },
    { key: 'attempt', header: 'Attempt', width: 80, render: (d) => d.attempt },
    { key: 'retry', header: '', width: 110, render: (d) => <Button size="sm" variant="secondary" leading={<RotateCw size={13} />} onClick={(e) => { e.stopPropagation(); void retry(d); }}>Retry</Button> },
  ];
  return (
    <Table columns={cols} rows={rows} rowKey={(d) => d.id} onRowClick={onOpen} footer={footer} aria-label="Webhook deliveries"
      empty={<EmptyState icon={<Send />} title="No deliveries yet" text="Deliveries appear here when an automation sends a webhook. Fire a test event from the dev panel."
        action={onEmptyAction ? <Button onClick={onEmptyAction}>Open dev panel</Button> : undefined} />} />
  );
}

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => <div className="wh-sec"><h4>{title}</h4>{children}</div>;

export function DeliveryDrawer({ delivery, onClose }: { delivery: DeliveryRow | null; onClose: () => void }) {
  const retry = useRetry();
  return (
    <Drawer open={!!delivery} onClose={onClose} width={720} title="Delivery details" subtitle={delivery ? `${delivery.eventType ?? ''} · ${fmtTime(delivery.sentAt)}` : undefined}
      footer={<><Button variant="secondary" onClick={onClose}>Close</Button><Button leading={<RotateCw size={14} />} onClick={() => { if (delivery) void retry(delivery).then(onClose); }}>Retry</Button></>}>
      {delivery && (
        <div className="wh-stack">
          <div className="dl-summary">
            <StatusBadge d={delivery} />
            <span><span className="k">Latency</span>{delivery.latencyMs != null ? `${delivery.latencyMs} ms` : '—'}</span>
            <span><span className="k">Attempt</span>{delivery.attempt}{delivery.retryOf ? ` (retry of #${delivery.retryOf})` : ''}</span>
            <span><span className="k">Webhook</span>{delivery.webhookName ?? `#${delivery.webhookId}`}</span>
          </div>
          <Section title="Request"><div className="wh-mono">POST {delivery.url}</div><JsonView value={Object.entries(delivery.requestHeaders).map(([k, v]) => `${k}: ${v}`).join('\n')} copy={false} /></Section>
          <Section title="Request body"><JsonView value={delivery.requestBody} label="request body" /></Section>
          <Section title="Response">
            {delivery.error && <div className="wh-err">{delivery.error}</div>}
            {delivery.responseStatus != null ? <div className="wh-mono">HTTP {delivery.responseStatus}</div> : null}
            <JsonView value={delivery.responseStatus != null ? (delivery.responseBody || '(empty body)') : '(no response)'} label="response" />
          </Section>
        </div>
      )}
    </Drawer>
  );
}

export function DeliveryLog({ onEmptyAction }: { onEmptyAction?: () => void }) {
  const q = useDeliveries(100);
  const [open, setOpen] = useState<DeliveryRow | null>(null);
  if (q.isLoading) return <div className="wh-skel">{[0, 1, 2, 3].map((i) => <Skeleton key={i} h={40} r={8} />)}</div>;
  return (
    <>
      <DeliveryTable rows={q.data ?? []} onOpen={setOpen} onEmptyAction={onEmptyAction} />
      <DeliveryDrawer delivery={open} onClose={() => setOpen(null)} />
    </>
  );
}
