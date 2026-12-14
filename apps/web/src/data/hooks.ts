import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { useToast } from '../ui/Toast';
import type { StatusKind } from '../ui/StatusIcon';
import type { Lookups, Me, StatusInfo } from './types';

export const useMe = () => useQuery({ queryKey: ['me'], queryFn: () => api<Me>('/app/me'), staleTime: 60_000 });
export const useLookups = () => useQuery({ queryKey: ['lookups'], queryFn: () => api<Lookups>('/app/lookups'), staleTime: 30_000 });

export function useGet<T>(key: unknown[], path: string | null, opts: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: key, queryFn: () => api<T>(path!), enabled: path != null && opts.enabled !== false });
}

/** Run a write: shows the server error as a toast and refetches everything on success. Returns undefined on failure. */
export function useRun() {
  const qc = useQueryClient();
  const toast = useToast();
  return useCallback(async <T,>(fn: () => Promise<T>, opts: { silent?: boolean; success?: string } = {}): Promise<T | undefined> => {
    try {
      const r = await fn();
      await qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'lookups' && q.queryKey[0] !== 'me' });
      if (opts.success) toast.show(opts.success, 'success');
      return r;
    } catch (e) {
      if (!opts.silent) toast.show((e as Error).message, 'error');
      return undefined;
    }
  }, [qc, toast]);
}

export function statusKind(s: Pick<StatusInfo, 'category' | 'label'>, project = false): StatusKind {
  if (s.label === 'Blocked') return 'blocked';
  if (s.category === 'DONE') return 'done';
  if (s.category === 'IN_PROGRESS') return 'progress';
  return project ? 'neutral' : 'todo';
}

export const post = <T,>(path: string, json?: unknown) => api<T>(path, { method: 'POST', json: json ?? {} });
export const patch = <T,>(path: string, json: unknown) => api<T>(path, { method: 'PATCH', json });
export const del = <T,>(path: string) => api<T>(path, { method: 'DELETE' });

export const todayIso = () => new Date().toISOString().slice(0, 10);
export const isOverdue = (due: string | null | undefined, status: StatusInfo) => Boolean(due && due < todayIso() && status.category !== 'DONE');
export const minutesLabel = (m: number) => (m <= 0 ? '0m' : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`);
