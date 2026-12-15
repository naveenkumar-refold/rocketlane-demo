import { useQuery } from '@tanstack/react-query';
import { api } from '../../../api';
import { del, post } from '../../../data/hooks';

export interface ConnectedAccount { connection_id?: string; auth_profile_id?: string; auth_profile_name?: string; identifier?: string; auth_type?: string; connectedAt?: string; status?: string }
export interface RefoldApp {
  slug: string; name: string; icon?: string; auth_type?: string; connected: boolean;
  has_multi_auth_enabled?: boolean; connected_accounts: ConnectedAccount[];
}
export interface RefoldSettings {
  mode: 'mock' | 'live'; baseUrl: string; environment: 'test' | 'production';
  linkedAccountId: string; linkedAccountName: string; projectId?: string; projectName?: string; apiKeySet: boolean; apiKeyLast4: string | null;
  envOverrides: Array<'baseUrl' | 'apiKey' | 'linkedAccountId'>;
}
export interface RefoldDraft { mode: 'mock' | 'live'; baseUrl: string; apiKey: string; environment: 'test' | 'production'; linkedAccountId: string; linkedAccountName: string; projectId: string; projectName: string }
export interface TestResult { ok: boolean; mode: 'mock' | 'live'; applicationCount?: number; connectedCount?: number; error?: { errorCode: string; errorMessage: string } }

export const useRefoldSettings = () => useQuery({ queryKey: ['refold', 'settings'], queryFn: () => api<RefoldSettings>('/app/refold/settings') });
export interface RefoldProjectOption { id: string; name: string; slug: string; environment: string; accessType: string; apps: string[] }
/** GET /app/refold/projects: the Refold projects the picker in Configure Refold offers (live mode with a key set). */
export const useRefoldProjects = (enabled: boolean) => useQuery({
  queryKey: ['refold', 'projects'], enabled, retry: false, staleTime: 30_000,
  queryFn: () => api<{ data: RefoldProjectOption[] }>('/app/refold/projects').then((r) => r.data),
});
export const useRefoldApps = () => useQuery({
  queryKey: ['refold', 'apps'], retry: false,
  queryFn: () => api<{ mode: 'mock' | 'live'; data: RefoldApp[] }>('/app/refold/applications').then((r) => r.data),
});

export const saveRefoldSettings = (d: RefoldDraft) => api<{ settings: RefoldSettings }>('/app/refold/settings', { method: 'PUT', json: d });
export const testRefold = (d: RefoldDraft) => post<TestResult>('/app/refold/test', d);
export interface ConnectField { name: string; label: string; type: 'text' | 'password' | 'select'; required: boolean; placeholder?: string; options?: Array<{ value: string; label: string }> }
export interface ConnectProfile { id: string; name: string; isDefault: boolean }
export interface ConnectForm { slug: string; name: string; icon?: string; authType: string; grantType?: string; flow: 'oauth' | 'credentials'; fields: ConnectField[]; profiles: ConnectProfile[] }
export interface ConnectBody { fields: Record<string, string>; authProfileId?: string; connectionId?: string; authType?: string }

const appPath = (slug: string) => `/app/refold/applications/${encodeURIComponent(slug)}`;
export const useConnectForm = (slug: string) => useQuery({ queryKey: ['refold', 'connect-form', slug], queryFn: () => api<ConnectForm>(`${appPath(slug)}/connect-form`), staleTime: 0, gcTime: 0, retry: false });
export const fetchApp = (slug: string) => api<RefoldApp>(appPath(slug));
export const submitConnect = (slug: string, body: ConnectBody) => post<{ authUrl?: string; connected?: boolean }>(`${appPath(slug)}/connect`, body);
export const disconnectApp = (slug: string, connectionId?: string) =>
  del<{ ok: true }>(`/app/refold/applications/${encodeURIComponent(slug)}/connections${connectionId ? `/${encodeURIComponent(connectionId)}` : ''}`);

export const AUTH_LABELS: Record<string, string> = { oauth2: 'OAuth 2.0', oauth: 'OAuth', api_key: 'API key', keybased: 'API key', token_based: 'Token', basic: 'Basic auth' };
export const authLabel = (t?: string) => (t ? AUTH_LABELS[t] ?? t.replace(/_/g, ' ') : 'Custom');
