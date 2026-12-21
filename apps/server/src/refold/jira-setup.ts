import type { SetupMode } from '@rl/shared';
import type { RefoldEnv } from './env.js';
import { getConfigOrNull, lookupProject, updateProjectConfig } from './project.js';

/**
 * The Refold config field "Jira Setup" (a select): how Rocketlane projects connect to Jira. Refold's workflows read it from the config
 * they run with, so it is kept in the linked account's default config (the workspace choice) and set to per_project in every
 * project's own config. Values: one_space | per_project (empty = one space for all). The app calls the same choice single | per_project.
 */
export const JIRA_SETUP_FIELD = 'Jira Setup';
export type RefoldSetupValue = 'one_space' | 'per_project';

export const toRefoldSetup = (m: SetupMode): RefoldSetupValue => (m === 'per_project' ? 'per_project' : 'one_space');
export function fromRefoldSetup(v: unknown): SetupMode | null {
  if (v === 'per_project' || v === 'space_per_project') return 'per_project';
  if (v === 'one_space' || v === 'single') return 'single';
  return null;
}

const norm = (s: string) => s.trim().toLowerCase();

export interface SetupField {
  configId: string;
  fieldId: string;
  /** The saved value as the app names it; null when the field is empty. */
  value: SetupMode | null;
}

/** The "Jira Setup" field of a config (default: the linked account's own). null when the config or the field doesn't exist. */
export async function readSetupField(env: RefoldEnv, configId = env.settings.linkedAccountId): Promise<SetupField | null> {
  const client = env.client();
  if (!client) return null;
  const project = await lookupProject(env.settings, client);
  const cfg = await getConfigOrNull(client, env.settings.linkedAccountId, project._id, configId);
  const f = cfg?.fields.find((x) => norm(x.name) === norm(JIRA_SETUP_FIELD));
  return f ? { configId, fieldId: f.id, value: fromRefoldSetup(f.value) } : null;
}

/**
 * Sets "Jira Setup" in a config (default: the linked account's own; created if missing) when it differs. Returns false when the config has no such field
 * (an older Refold project), so the caller can carry on without it.
 */
export async function writeSetupField(env: RefoldEnv, mode: SetupMode, configId = env.settings.linkedAccountId): Promise<boolean> {
  const client = env.client();
  if (!client) return false;
  const project = await lookupProject(env.settings, client);
  // Get-or-create: the setup is usually chosen before anything else made the default config.
  const cfg = await client.getOrCreateProjectConfig(env.settings.linkedAccountId, project._id, { configId });
  const f = cfg.fields.find((x) => norm(x.name) === norm(JIRA_SETUP_FIELD));
  if (!f) return false;
  if (fromRefoldSetup(f.value) === mode) return true;
  await updateProjectConfig(env, { configId, fields: { [f.id]: toRefoldSetup(mode) } });
  return true;
}
