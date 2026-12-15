import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { schema } from '../db/client.js';
import type { RefoldSettings, RefoldSettingsView } from './types.js';

export const SETTINGS_KEY = 'refold';
export const DEFAULT_BASE_URL = 'https://rocketlane.refold.ai';

export const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

export async function workspaceCompanyName(app: FastifyInstance): Promise<string> {
  const row = await app.db.query.companies.findFirst({ where: eq(schema.companies.isAccountCompany, true) });
  return row?.name ?? 'Rocketlane';
}

async function stored(app: FastifyInstance): Promise<Partial<RefoldSettings>> {
  const row = await app.db.query.settings.findFirst({ where: eq(schema.settings.key, SETTINGS_KEY) });
  return (row?.value as Partial<RefoldSettings> | undefined) ?? {};
}

/** Defaults < stored < REFOLD_* env overrides. Includes the API key: server side only. */
export async function loadSettings(app: FastifyInstance): Promise<RefoldSettings> {
  const s = await stored(app);
  const company = await workspaceCompanyName(app);
  const merged: RefoldSettings = {
    mode: s.mode ?? 'mock',
    baseUrl: s.baseUrl || DEFAULT_BASE_URL,
    apiKey: s.apiKey ?? '',
    environment: s.environment ?? 'test',
    linkedAccountId: s.linkedAccountId || `rocketlane-${slugify(company) || 'workspace'}`,
    linkedAccountName: s.linkedAccountName || company,
  };
  return withEnv(merged);
}

export function withEnv(s: RefoldSettings): RefoldSettings {
  const env = process.env;
  return {
    ...s,
    ...(env.REFOLD_BASE_URL ? { baseUrl: env.REFOLD_BASE_URL } : {}),
    ...(env.REFOLD_API_KEY ? { apiKey: env.REFOLD_API_KEY } : {}),
    ...(env.REFOLD_LINKED_ACCOUNT_ID ? { linkedAccountId: env.REFOLD_LINKED_ACCOUNT_ID } : {}),
  };
}

export async function saveSettings(app: FastifyInstance, value: RefoldSettings) {
  await app.db.insert(schema.settings).values({ key: SETTINGS_KEY, value }).onConflictDoUpdate({ target: schema.settings.key, set: { value } });
}

/** Raw stored settings (without env overrides), used when merging a PUT so env values never get written back. */
export async function loadStoredSettings(app: FastifyInstance): Promise<RefoldSettings> {
  const s = await stored(app);
  const full = await loadSettings(app);
  const env = process.env;
  return {
    ...full,
    baseUrl: env.REFOLD_BASE_URL ? (s.baseUrl || DEFAULT_BASE_URL) : full.baseUrl,
    apiKey: env.REFOLD_API_KEY ? (s.apiKey ?? '') : full.apiKey,
    linkedAccountId: env.REFOLD_LINKED_ACCOUNT_ID ? (s.linkedAccountId || full.linkedAccountId) : full.linkedAccountId,
  };
}

export function toView(s: RefoldSettings): RefoldSettingsView {
  const { apiKey, ...rest } = s;
  const overrides: RefoldSettingsView['envOverrides'] = [];
  if (process.env.REFOLD_BASE_URL) overrides.push('baseUrl');
  if (process.env.REFOLD_API_KEY) overrides.push('apiKey');
  if (process.env.REFOLD_LINKED_ACCOUNT_ID) overrides.push('linkedAccountId');
  return { ...rest, apiKeySet: apiKey.length > 0, apiKeyLast4: apiKey ? apiKey.slice(-4) : null, envOverrides: overrides };
}
