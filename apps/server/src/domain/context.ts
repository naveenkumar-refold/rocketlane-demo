import type { Actor, ChangeSource, UserRef } from '@rl/shared';
import type { DB } from '../db/client.js';
import type { EventBus } from './bus.js';
import type { Config } from '../config.js';

/**
 * Passed to every domain service call. All writes, from any entry point (public API,
 * UI API, admin, Jira sync), go through services with a context, so they all emit events.
 */
export interface ServiceContext {
  db: DB;
  bus: EventBus;
  config: Config;
  actor: Actor;
}

export const actorOf = (user: UserRef, source: ChangeSource): Actor => ({ user, source });
