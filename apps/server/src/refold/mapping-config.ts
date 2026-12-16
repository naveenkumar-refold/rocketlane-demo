import { eq } from 'drizzle-orm';
import { schema, type DB } from '../db/client.js';
import { RefoldError } from './errors.js';
import { refoldClient } from './jira-connection.js';
import { buildProjectView, getConfigOrNull, lookupProject, type RefoldProjectView } from './project.js';
import type { RefoldSettings } from './types.js';

/**
 * The Refold config behind the Jira page's Mappings tab ("One space for all projects").
 *
 * Resolution, first match wins:
 *  1. the config id stored here earlier for this Refold org / linked account / project, if Refold still has it;
 *  2. an existing config of the project for the linked account (the default one, config_id = linked account id, if present);
 *  3. none: create one (POST /api/v2/public/config with project_id; config_id defaults to the linked account id).
 * The id is then stored, so the same config is used from then on, and its fields are returned.
 */
export const MAPPING_CONFIG_KEY = 'refold-jira-mapping-config';

interface Stored { baseUrl: string; linkedAccountId: string; projectId: string; configId: string; createdAt?: string }
export interface MappingConfigView extends RefoldProjectView { resolvedBy: 'stored' | 'existing' | 'created' }

async function loadStored(db: DB): Promise<Stored | null> {
  const row = await db.query.settings.findFirst({ where: eq(schema.settings.key, MAPPING_CONFIG_KEY) });
  return (row?.value as Stored | undefined) ?? null;
}
async function saveStored(db: DB, v: Stored) {
  await db.insert(schema.settings).values({ key: MAPPING_CONFIG_KEY, value: v }).onConflictDoUpdate({ target: schema.settings.key, set: { value: v } });
}

export async function resolveMappingConfig(db: DB, s: RefoldSettings): Promise<MappingConfigView> {
  const client = refoldClient(s, db);
  if (!client) throw new RefoldError(401, 'REFOLD_NOT_CONFIGURED', 'Live mode needs a Refold Org API key. Open Configure and add one.');
  const project = await lookupProject(s, client);
  const acct = s.linkedAccountId;
  const scope = { baseUrl: s.baseUrl, linkedAccountId: acct, projectId: project._id };
  const same = (x: Stored | null): x is Stored => !!x && x.baseUrl === scope.baseUrl && x.linkedAccountId === acct && x.projectId === project._id;

  let configId: string | null = null;
  let resolvedBy: MappingConfigView['resolvedBy'] = 'stored';
  const stored = await loadStored(db);
  if (same(stored) && (await getConfigOrNull(client, acct, project._id, stored.configId))) configId = stored.configId;

  if (!configId) {
    const ids = await client.listProjectConfigIds(acct, project._id);
    if (ids.length) { configId = ids.includes(acct) ? acct : ids[0]; resolvedBy = 'existing'; }
  }
  if (!configId) {
    configId = (await client.getOrCreateProjectConfig(acct, project._id, { configId: acct })).config_id || acct;
    resolvedBy = 'created';
  }
  if (!same(stored) || stored.configId !== configId) await saveStored(db, { ...scope, configId, ...(resolvedBy === 'created' ? { createdAt: new Date().toISOString() } : {}) });
  return { ...(await buildProjectView(db, s, configId)), resolvedBy };
}
