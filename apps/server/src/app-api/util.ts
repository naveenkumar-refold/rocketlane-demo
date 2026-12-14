import type { FastifyRequest } from 'fastify';
import { badRequest } from '../lib/errors.js';
import type { Lookups } from '../domain/lookups.js';

export const pid = (req: FastifyRequest, key = 'id'): number => {
  const n = Number((req.params as any)[key]);
  if (!Number.isInteger(n)) throw badRequest(`${key} must be an integer`, key);
  return n;
};
export const body = <T = any>(req: FastifyRequest): T => ((req.body ?? {}) as T);
export const fullName = (u?: { firstName: string; lastName: string } | null) => (u ? `${u.firstName} ${u.lastName}`.trim() : '');

export const statusInfo = (lk: Lookups, type: 'PROJECT' | 'PHASE' | 'TASK', value: number) => {
  const s = lk.statuses.get(`${type}:${value}`);
  return { value, label: s?.label ?? String(value), category: s?.category ?? 'TODO', color: s?.color ?? null };
};

const LOGO_COLORS = ['#e5253a', '#1d5de8', '#f0606d', '#8e4ec6', '#12a594', '#f76b15', '#3e63dd', '#30a46c'];
export function logoOf(companyName: string | undefined | null, color?: string | null) {
  const name = (companyName ?? '?').trim();
  const parts = name.split(/\s+/).filter(Boolean);
  const text = parts.length > 1 ? (parts[0][0] + parts[1][0]).toUpperCase() : (parts[0]?.[0] ?? '?').toUpperCase();
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return { text, color: color ?? LOGO_COLORS[h % LOGO_COLORS.length] };
}
