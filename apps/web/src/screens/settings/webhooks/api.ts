import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../api';

export interface WebhookRow {
  id: number; name: string; url: string; description: string | null; enabled: boolean;
  basicAuth: { username: string; hasPassword: boolean } | null; createdAt: number; updatedAt: number;
}
export interface Condition { field: string; op: string; value?: string }
export interface ConditionGroup { logic: 'and' | 'or'; items: Condition[] }
export interface AutomationRow { id: number; name: string; trigger: string; filter: ConditionGroup | null; webhookId: number; enabled: boolean; createdAt: number }
export interface DeliveryRow {
  id: number; eventId: string; webhookId: number; webhookName: string | null; eventType: string | null; url: string;
  requestHeaders: Record<string, string>; requestBody: any; responseStatus: number | null; responseBody: string | null;
  latencyMs: number | null; ok: boolean; error: string | null; attempt: number; retryOf: number | null; sentAt: number;
}
export interface DevSettings { emitProjectPhaseEvents: boolean; webhookHttpAllowlist: string[] }
export interface Faults { latencyMs: number; latencyJitterMs: number; errorRate: number; errorStatus: 429 | 500 | 503; pathPattern?: string }

export const useWebhooks = () => useQuery({ queryKey: ['webhooks'], queryFn: () => api<{ data: WebhookRow[] }>('/app/webhooks').then((r) => r.data) });
export const useAutomations = () => useQuery({ queryKey: ['automations'], queryFn: () => api<{ data: AutomationRow[] }>('/app/automations').then((r) => r.data) });
export const useDeliveries = (limit = 100) => useQuery({ queryKey: ['deliveries', limit], queryFn: () => api<{ data: DeliveryRow[] }>(`/app/deliveries?limit=${limit}`).then((r) => r.data) });
export const useDevSettings = () => useQuery({ queryKey: ['dev-settings'], queryFn: () => api<DevSettings>('/app/dev/settings') });

export function useInvalidate() {
  const qc = useQueryClient();
  return (...keys: string[]) => Promise.all(keys.map((k) => qc.invalidateQueries({ queryKey: [k] })));
}

export const fmtTime = (ms: number | null | undefined) => (ms ? new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—');
export const fmtDate = (ms: number | null | undefined) => (ms ? new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '—');
