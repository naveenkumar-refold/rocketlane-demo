import { RefoldError } from './errors.js';
import type { RefoldEnv } from './env.js';
import { buildProjectView, getConfigOrNull, lookupProject, type RefoldProjectView } from './project.js';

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


export async function resolveMappingConfig(env: RefoldEnv): Promise<MappingConfigView> {
  const s = env.settings;
  const client = env.client();
  if (!client) throw new RefoldError(401, 'REFOLD_NOT_CONFIGURED', 'Live mode needs a Refold Org API key. Open Configure and add one.');
  const project = await lookupProject(s, client);
  const acct = s.linkedAccountId;
  const scope = { baseUrl: s.baseUrl, linkedAccountId: acct, projectId: project._id };
  const same = (x: Stored | null): x is Stored => !!x && x.baseUrl === scope.baseUrl && x.linkedAccountId === acct && x.projectId === project._id;

  let configId: string | null = null;
  let resolvedBy: MappingConfigView['resolvedBy'] = 'stored';
  const stored = await env.store.get<Stored>(MAPPING_CONFIG_KEY);
  if (same(stored) && (await getConfigOrNull(client, acct, project._id, stored.configId))) configId = stored.configId;

  if (!configId) {
    const ids = await client.listProjectConfigIds(acct, project._id);
    if (ids.length) { configId = ids.includes(acct) ? acct : ids[0]; resolvedBy = 'existing'; }
  }
  if (!configId) {
    configId = (await client.getOrCreateProjectConfig(acct, project._id, { configId: acct })).config_id || acct;
    resolvedBy = 'created';
  }
  if (!same(stored) || stored.configId !== configId) await env.store.set(MAPPING_CONFIG_KEY, { ...scope, configId, ...(resolvedBy === 'created' ? { createdAt: new Date().toISOString() } : {}) });
  return { ...(await buildProjectView(env, configId)), resolvedBy };
}
