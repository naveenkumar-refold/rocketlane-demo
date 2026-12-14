import { useState } from 'react';
import { RotateCw } from 'lucide-react';
import { Button } from '../../../ui/Button';
import { Drawer } from '../../../ui/Drawer';
import { Table, type Column } from '../../../ui/Table';
import { useToast } from '../../../ui/Toast';
import { api } from '../../../api';
import { fmtTime, useDeliveries, useInvalidate, type DeliveryRow } from './api';
import './webhooks.css';

export const StatusBadge = ({ d }: { d: DeliveryRow }) => (
  <span className={`wh-badge ${d.ok ? 'ok' : 'fail'}`}>{d.responseStatus ?? 'No response'} {d.ok ? 'OK' : 'Failed'}</span>
);

export function useRetry() {
  const invalidate = useInvalidate();
  const toast = useToast();
  return async (d: DeliveryRow) => {
    try {
      const r = await api<DeliveryRow>(`/app/deliveries/${d.id}/retry`, { method: 'POST' });
      toast.show(r.ok ? 'Retry delivered' : 'Retry failed', r.ok ? 'success' : 'error');
    } catch (e: any) { toast.show(e.message, 'error'); }
    await invalidate('deliveries');
  };
}

export function DeliveryTable({ rows, onOpen, limitHint }: { rows: DeliveryRow[]; onOpen: (d: DeliveryRow) => void; limitHint?: string }) {
  const retry = useRetry();
  const cols: Column<DeliveryRow>[] = [
    { key: 'time', header: 'Time', width: 170, render: (d) => fmtTime(d.sentAt) },
    { key: 'event', header: 'Event type', width: 150, render: (d) => <span className="wh-mono">{d.eventType ?? '—'}</span> },
    { key: 'hook', header: 'Webhook', render: (d) => d.webhookName ?? `#${d.webhookId}` },
    { key: 'status', header: 'Status', width: 190, render: (d) => <StatusBadge d={d} /> },
    { key: 'latency', header: 'Latency', width: 90, render: (d) => (d.latencyMs != null ? `${d.latencyMs} ms` : '—') },
    { key: 'attempt', header: 'Attempt', width: 80, render: (d) => d.attempt },
    { key: 'retry', header: '', width: 120, render: (d) => <Button size="sm" variant="secondary" leading={<RotateCw size={13} />} onClick={(e) => { e.stopPropagation(); void retry(d); }}>Retry</Button> },
  ];
  return <Table columns={cols} rows={rows} rowKey={(d) => d.id} onRowClick={onOpen} empty="No deliveries yet. Trigger an event to see it here." footer={limitHint} aria-label="Webhook deliveries" />;
}

const pretty = (v: unknown) => { if (typeof v === 'string') { try { return JSON.stringify(JSON.parse(v), null, 2); } catch { return v; } } return JSON.stringify(v, null, 2); };

export function DeliveryDrawer({ delivery, onClose }: { delivery: DeliveryRow | null; onClose: () => void }) {
  const retry = useRetry();
  return (
    <Drawer open={!!delivery} onClose={onClose} width={720} title="Delivery details" subtitle={delivery ? `${delivery.eventType ?? ''} · ${fmtTime(delivery.sentAt)}` : undefined}
      footer={<><Button variant="secondary" onClick={onClose}>Close</Button><Button leading={<RotateCw size={14} />} onClick={() => { if (delivery) void retry(delivery).then(onClose); }}>Retry</Button></>}>
      {delivery && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
          <div className="wh-row"><StatusBadge d={delivery} /><span className="wh-muted">{delivery.latencyMs} ms · attempt {delivery.attempt}{delivery.retryOf ? ` (retry of #${delivery.retryOf})` : ''}</span></div>
          <div className="wh-sec"><h4>Request</h4><div className="wh-mono">POST {delivery.url}</div><pre className="wh-pre">{Object.entries(delivery.requestHeaders).map(([k, v]) => `${k}: ${v}`).join('\n')}</pre></div>
          <div className="wh-sec"><h4>Request body</h4><pre className="wh-pre">{pretty(delivery.requestBody)}</pre></div>
          <div className="wh-sec"><h4>Response</h4>
            {delivery.error && <div className="wh-err">{delivery.error}</div>}
            <pre className="wh-pre">{delivery.responseStatus != null ? `HTTP ${delivery.responseStatus}\n\n${delivery.responseBody ? pretty(delivery.responseBody) : '(empty body)'}` : '(no response)'}</pre>
          </div>
        </div>
      )}
    </Drawer>
  );
}

export function DeliveryLog() {
  const q = useDeliveries(100);
  const [open, setOpen] = useState<DeliveryRow | null>(null);
  return (
    <>
      <DeliveryTable rows={q.data ?? []} onOpen={setOpen} />
      <DeliveryDrawer delivery={open} onClose={() => setOpen(null)} />
    </>
  );
}
