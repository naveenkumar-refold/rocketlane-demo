import { useQuery } from '@tanstack/react-query';
import type { SetupMode } from '@rl/shared';
import { api } from '../api';

/** GET /app/rl/connection (and PUT /app/rl/setup): the app installation's Refold + Jira state, from the app's server actions. */
export interface RlConnectionView {
  linkedAccountId: string;
  refold: { configured: boolean; error: string | null };
  jira: { status: 'connected' | 'disconnected' | 'not_connected'; site: string | null; account: string | null; connectionId: string | null };
  setup: SetupMode | null;
}

export const CONNECTION_KEY = ['rl-app', 'connection'];
export const getConnection = () => api<RlConnectionView>('/app/rl/connection');
export const useRlConnection = () => useQuery({ queryKey: CONNECTION_KEY, queryFn: getConnection, retry: false });
export const saveSetup = (setup: SetupMode) => api<RlConnectionView>('/app/rl/setup', { method: 'PUT', json: { setup } });
