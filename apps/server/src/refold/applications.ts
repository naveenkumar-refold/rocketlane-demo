import { badRequest, RlError } from '../lib/errors.js';
import { needClient, type RefoldEnv } from './env.js';
import type { ApplicationItem, ConnectForm, ConnectResult } from './types.js';

/**
 * The Refold applications of the linked account (list, one, connect form, connect, delete), shared by the Fastify routes
 * (/app/refold/applications*) and the Rocketlane app's jiraApi action. `onJiraChanged` runs after the Jira connection changed.
 */
export const SLUG = /^[A-Za-z0-9._-]{1,80}$/;

export function checkSlug(slug: unknown): string {
  if (typeof slug !== 'string' || !SLUG.test(slug)) throw badRequest('invalid application slug', 'slug');
  return slug;
}

const fieldError = (message: string, field: string) => new RlError(400, 'BAD_REQUEST', message, field);

/** Checks a connect request against the app's own form. Messages name fields, never their values (they can be secrets). */
export function checkConnect(form: ConnectForm, body: Record<string, unknown> | undefined) {
  const raw = body?.fields ?? {};
  if (typeof raw !== 'object' || Array.isArray(raw) || raw === null) throw badRequest('fields must be an object', 'fields');
  const values: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!form.fields.some((f) => f.name === k)) throw fieldError(`Unknown field "${k}"`, `fields.${k}`);
    if (typeof v !== 'string') throw fieldError(`${k} must be text`, `fields.${k}`);
    if (v.trim()) values[k] = v.trim();
  }
  for (const f of form.fields) {
    if (f.required && !values[f.name]) throw fieldError(`${f.label} is required`, `fields.${f.name}`);
    if (f.type === 'select' && values[f.name] && !f.options?.some((o) => o.value === values[f.name])) throw fieldError(`${f.label} has an unknown option`, `fields.${f.name}`);
  }
  const optional = (k: string) => { const v = body?.[k]; if (v == null || v === '') return undefined; if (typeof v !== 'string') throw badRequest(`${k} must be text`, k); return v.trim() || undefined; };
  const authProfileId = optional('authProfileId');
  if (authProfileId && !form.profiles.some((p) => p.id === authProfileId)) throw badRequest('authProfileId is not available for this application', 'authProfileId');
  return { fields: values, authProfileId, connectionId: optional('connectionId') };
}

export async function listApplicationsView(env: RefoldEnv): Promise<{ mode: 'mock' | 'live'; linkedAccountId: string; data: ApplicationItem[] }> {
  const s = env.settings;
  const apps = await needClient(env).listApplications(s.linkedAccountId);
  return { mode: s.mode, linkedAccountId: s.linkedAccountId, data: apps };
}

export async function getApplicationView(env: RefoldEnv, slug: unknown): Promise<ApplicationItem> {
  return needClient(env).getApplication(env.settings.linkedAccountId, checkSlug(slug));
}

export async function getConnectFormView(env: RefoldEnv, slug: unknown, authType?: string): Promise<ConnectForm> {
  return needClient(env).getConnectForm(env.settings.linkedAccountId, checkSlug(slug), authType || undefined);
}

/** Starts a connection: `{authUrl}` to open in a popup, or `{connected}` when Refold saved it directly. */
export async function connectApplication(env: RefoldEnv, slugParam: unknown, body: Record<string, unknown> | undefined, onJiraChanged?: () => Promise<void>): Promise<ConnectResult> {
  const slug = checkSlug(slugParam);
  const authType = typeof body?.authType === 'string' && body.authType ? body.authType : undefined;
  const backend = needClient(env);
  const acct = env.settings.linkedAccountId;
  const form = await backend.getConnectForm(acct, slug, authType);
  const result = await backend.connect(acct, form, checkConnect(form, body));
  if (slug === 'jira' && 'connected' in result) await onJiraChanged?.();
  return result;
}

export async function deleteConnection(env: RefoldEnv, slugParam: unknown, connectionId: string | undefined, onJiraChanged?: () => Promise<void>): Promise<{ ok: true }> {
  const slug = checkSlug(slugParam);
  await needClient(env).deleteIntegration(env.settings.linkedAccountId, slug, { connectionId });
  if (slug === 'jira') await onJiraChanged?.();
  return { ok: true };
}
