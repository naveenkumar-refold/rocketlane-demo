import { RlError } from '../lib/errors.js';
import { RefoldError } from './errors.js';
import type { RefoldEnv } from './env.js';
import { writeSetupField } from './jira-setup.js';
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


/** `lite`: see buildProjectView (the Mappings / Field mapping screens). */
export async function resolveMappingConfig(env: RefoldEnv, o: { lite?: boolean } = {}): Promise<MappingConfigView> {
  if (env.scope) return resolveProjectConfig(env, env.scope.rlProjectId, o);
  const s = env.settings;
  const client = env.client();
  if (!client) throw new RefoldError(401, 'REFOLD_NOT_CONFIGURED', 'Live mode needs a Refold Org API key. Open Configure and add one.');
  // The project and the stored config id are independent: read both at once.
  const [project, stored] = await Promise.all([lookupProject(s, client), env.store.get<Stored>(MAPPING_CONFIG_KEY)]);
  const acct = s.linkedAccountId;
  const scope = { baseUrl: s.baseUrl, linkedAccountId: acct, projectId: project._id };
  const same = (x: Stored | null): x is Stored => !!x && x.baseUrl === scope.baseUrl && x.linkedAccountId === acct && x.projectId === project._id;

  let configId: string | null = null;
  let resolvedBy: MappingConfigView['resolvedBy'] = 'stored';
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
  return { ...(await buildProjectView(env, configId, o)), resolvedBy };
}

// ---------------------------------------------------------------- one Rocketlane project's own config ("Each project connects to its own space")

/** Refold config id of a Rocketlane project: unique per linked account (so per Rocketlane workspace) and project. */
export const projectConfigId = (linkedAccountId: string, rlProjectId: string) => `${linkedAccountId}-project-${rlProjectId}`;
/** Short, URL-safe store key (the Rocketlane app's kv puts keys in URLs): `project-link.<id>` (kv `jira.project-link.<id>`). */
export const projectLinkKey = (rlProjectId: string) => `project-link.${rlProjectId}`;
interface StoredProjectLink extends Stored { rlProjectId: string; linkedAt: string }

export interface ProjectLinkView {
  rlProjectId: string;
  /** The project's Refold config id (whether or not it exists yet). */
  configId: string;
  /** Linked: the project's config exists in Refold. */
  linked: boolean;
  linkedAt: string | null;
}

export const PROJECT_NOT_LINKED = 'This project is not linked to Jira yet. Use Link to Jira first.';

/** Whether the project has its own config in Refold yet. Reads only; never creates. */
export async function getProjectLink(env: RefoldEnv, rlProjectId: string): Promise<ProjectLinkView> {
  const s = env.settings;
  const client = env.client();
  if (!client) throw new RefoldError(401, 'REFOLD_NOT_CONFIGURED', 'This installation has no Refold API key.');
  const project = await lookupProject(s, client);
  const configId = projectConfigId(s.linkedAccountId, rlProjectId);
  const cfg = await getConfigOrNull(client, s.linkedAccountId, project._id, configId);
  // A project linked before its config carried "Jira Setup": set it now, so its workflow runs see per_project. Best effort on a read.
  if (cfg) await writeSetupField(env, 'per_project', configId).catch(() => undefined);
  const stored = await env.store.get<StoredProjectLink>(projectLinkKey(rlProjectId));
  return { rlProjectId, configId, linked: cfg !== null, linkedAt: cfg && stored?.configId === configId ? stored.linkedAt : null };
}

/**
 * "Link to Jira" on a project: creates the project's own config in Refold (POST /api/v2/public/config with its config_id), carrying the
 * workspace's Jira connection over from the linked account's default config, so the project uses the connection the admin made, and
 * sets its "Jira Setup" field to per_project.
 * Idempotent: an existing config is kept as it is.
 */
export async function linkProject(env: RefoldEnv, rlProjectId: string): Promise<ProjectLinkView> {
  const s = env.settings;
  const client = env.client();
  if (!client) throw new RefoldError(401, 'REFOLD_NOT_CONFIGURED', 'This installation has no Refold API key.');
  const project = await lookupProject(s, client);
  const acct = s.linkedAccountId;
  const configId = projectConfigId(acct, rlProjectId);
  if (!(await getConfigOrNull(client, acct, project._id, configId))) {
    const base = await getConfigOrNull(client, acct, project._id, acct);
    const connections = Object.fromEntries(Object.entries(base?.connections ?? {}).filter(([, v]) => !!v));
    await client.getOrCreateProjectConfig(acct, project._id, { configId, ...(Object.keys(connections).length ? { connections } : {}) });
  }
  // Refold's workflows run with this config read "Jira Setup" from it.
  await writeSetupField(env, 'per_project', configId);
  // The config in Refold is what links the project; the store only remembers when. Never fail the link over it.
  let linkedAt: string | null = new Date().toISOString();
  try {
    const prev = await env.store.get<StoredProjectLink>(projectLinkKey(rlProjectId));
    if (prev?.configId === configId) linkedAt = prev.linkedAt;
    else await env.store.set(projectLinkKey(rlProjectId), { baseUrl: s.baseUrl, linkedAccountId: acct, projectId: project._id, configId, rlProjectId, linkedAt });
  } catch {
    linkedAt = null;
  }
  return { rlProjectId, configId, linked: true, linkedAt };
}

/** The project's config, for the Mappings / Field mapping code. 409 PROJECT_NOT_LINKED until linkProject ran. */
async function resolveProjectConfig(env: RefoldEnv, rlProjectId: string, o: { lite?: boolean } = {}): Promise<MappingConfigView> {
  const s = env.settings;
  const client = env.client();
  if (!client) throw new RefoldError(401, 'REFOLD_NOT_CONFIGURED', 'This installation has no Refold API key.');
  const project = await lookupProject(s, client);
  const configId = projectConfigId(s.linkedAccountId, rlProjectId);
  if (!(await getConfigOrNull(client, s.linkedAccountId, project._id, configId))) throw new RlError(409, 'PROJECT_NOT_LINKED', PROJECT_NOT_LINKED);
  return { ...(await buildProjectView(env, configId, o)), resolvedBy: 'stored' };
}
