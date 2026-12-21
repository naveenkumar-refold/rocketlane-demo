import { RefoldError } from './errors.js';
import type { RefoldBackend, RefoldSettings } from './types.js';

/** Small key/value store for the Refold settings logic (the `settings` table in this app, the app's kv in the Rocketlane app). */
export interface RefoldStore {
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown): Promise<void>;
}

/**
 * What the Refold settings logic (project, mapping config, structure, field mapping, applications) runs against.
 * The Fastify app builds one from its database (`envFromDb`); the Rocketlane app from its installation (`rl-app/env.ts`).
 * Nothing here may import the database at runtime: the Rocketlane app bundle must stay free of it.
 */
export interface RefoldEnv {
  settings: RefoldSettings;
  /** The Refold backend, or null when there is no API key (live mode). */
  client(): RefoldBackend | null;
  store: RefoldStore;
  /**
   * Whose Refold config the Mappings / Field mapping code reads and writes. Absent: the workspace-wide one ("One space for all
   * projects"). `project`: the config of one Rocketlane project ("Each project connects to its own space"), see mapping-config.ts.
   */
  scope?: ConfigScope;
}

/** One Rocketlane project's own Refold config. */
export interface ConfigScope { kind: 'project'; rlProjectId: string }

export const notConfigured = () => new RefoldError(401, 'REFOLD_NOT_CONFIGURED', 'Live mode needs a Refold Org API key. Open Configure and add one.');

/** The backend, or 401 REFOLD_NOT_CONFIGURED. */
export function needClient(env: RefoldEnv): RefoldBackend {
  const client = env.client();
  if (!client) throw notConfigured();
  return client;
}
