import { useQuery } from '@tanstack/react-query';
import { api } from '../../../api';
import { del, post } from '../../../data/hooks';

export interface ConnectedAccount { connection_id?: string; identifier?: string; auth_type?: string; connectedAt?: string; status?: string }
export interface RefoldApp {
  slug: string; name: string; icon?: string; auth_type?: string; connected: boolean;
  has_multi_auth_enabled?: boolean; connected_accounts: ConnectedAccount[];
}
export interface RefoldSettings {
  mode: 'mock' | 'live'; baseUrl: string; environment: 'test' | 'production';
  linkedAccountId: string; linkedAccountName: string; apiKeySet: boolean; apiKeyLast4: string | null;
  envOverrides: Array<'baseUrl' | 'apiKey' | 'linkedAccountId'>;
}
export interface RefoldDraft { mode: 'mock' | 'live'; baseUrl: string; apiKey: string; environment: 'test' | 'production'; linkedAccountId: string; linkedAccountName: string }
export interface TestResult { ok: boolean; mode: 'mock' | 'live'; applicationCount?: number; connectedCount?: number; error?: { errorCode: string; errorMessage: string } }

export const useRefoldSettings = () => useQuery({ queryKey: ['refold', 'settings'], queryFn: () => api<RefoldSettings>('/app/refold/settings') });
export const useRefoldApps = () => useQuery({
  queryKey: ['refold', 'apps'], retry: false,
  queryFn: () => api<{ mode: 'mock' | 'live'; data: RefoldApp[] }>('/app/refold/applications').then((r) => r.data),
});

export const saveRefoldSettings = (d: RefoldDraft) => api<{ settings: RefoldSettings }>('/app/refold/settings', { method: 'PUT', json: d });
export const testRefold = (d: RefoldDraft) => post<TestResult>('/app/refold/test', d);
export const startConnect = (slug: string) =>
  post<{ hostedUrl: string }>(`/app/refold/applications/${encodeURIComponent(slug)}/connect`, { returnUrl: `${window.location.origin}/settings/integrations` });
export const disconnectApp = (slug: string, connectionId?: string) =>
  del<{ ok: true }>(`/app/refold/applications/${encodeURIComponent(slug)}/connections${connectionId ? `/${encodeURIComponent(connectionId)}` : ''}`);

export const AUTH_LABELS: Record<string, string> = { oauth2: 'OAuth 2.0', oauth: 'OAuth', api_key: 'API key', token_based: 'Token', basic: 'Basic auth' };
export const authLabel = (t?: string) => (t ? AUTH_LABELS[t] ?? t.replace(/_/g, ' ') : 'Custom');
