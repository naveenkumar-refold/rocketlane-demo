import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import type { IntegrationProvider } from '@rl/shared';
import { api } from '../../api';

type Methods = Exclude<keyof IntegrationProvider, 'kind' | 'onRocketlaneEvent'>;
type Args<M extends Methods> = IntegrationProvider[M] extends (...a: infer A) => unknown ? A : never;
type Ret<M extends Methods> = IntegrationProvider[M] extends (...a: any[]) => Promise<infer R> ? R : never;

/** Call a provider method through POST /app/jira/rpc/:method. Rejects with the server's error message. */
export async function jira<M extends Methods>(method: M, ...args: Args<M>): Promise<Ret<M>> {
  const r = await api<{ result: Ret<M> }>(`/app/jira/rpc/${method}`, { method: 'POST', json: { args } });
  return r.result;
}

/** Query a provider method. Keys start with 'jira' so one invalidation refreshes every Jira screen. */
export function useJira<M extends Methods>(method: M, args: Args<M>, opts: { enabled?: boolean; staleTime?: number } = {}) {
  return useQuery({
    queryKey: ['jira', method, ...args],
    queryFn: () => jira(method, ...args),
    enabled: opts.enabled !== false,
    staleTime: opts.staleTime,
  });
}

export function useJiraRefresh() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ['jira'] });
}

/** Admin simulation endpoints (dev panel only). */
export const ADMIN_HEADERS = { 'x-admin-token': 'dev-admin-token' };

/** Linked projects (workspace-wide). There is no list RPC, so this reads each project's link; the result is shared with the project chip's cache. */
export function useLinkedProjects(enabled = true) {
  const projects = useQuery({ queryKey: ['projects'], queryFn: () => api<{ data: Array<{ projectId: number; name: string }> }>('/app/projects'), enabled });
  const links = useQueries({
    queries: (projects.data?.data ?? []).map((p) => ({
      queryKey: ['jira', 'getProjectLink', p.projectId],
      queryFn: () => jira('getProjectLink', p.projectId),
      staleTime: 10_000,
    })),
  });
  const ready = projects.isSuccess && links.every((l) => l.isSuccess);
  const linked = (projects.data?.data ?? []).flatMap((p, i) => (links[i]?.data ? [{ project: p, link: links[i]!.data! }] : []));
  return { ready, linked };
}
