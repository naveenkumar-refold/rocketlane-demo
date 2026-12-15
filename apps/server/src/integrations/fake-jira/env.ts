import { eq } from 'drizzle-orm';
import type { Actor, UserRef } from '@rl/shared';
import type { Config } from '../../config.js';
import { schema, type DB } from '../../db/client.js';
import type { EventBus } from '../../domain/bus.js';
import type { ServiceContext } from '../../domain/context.js';
import { INTEGRATION_ACCOUNT_EMAIL } from './constants.js';
import { takeRecordedActions } from '../../refold/jira-actions.js';

/** What the sync engine needs from the app. Set by FakeJiraProvider (the newest provider wins, one app per process in practice). */
export interface Env { db: DB; bus: EventBus; config: Config }

let current: Env | undefined;
export function setEnv(e: Env) { current = e; }
export function getEnv(): Env {
  if (!current) throw new Error('Jira sync engine used before a FakeJiraProvider was created');
  return current;
}

/**
 * One global mutex: the sync engine's entry points (events, jobs, inbound, manual controls) run one at a time, so two events for
 * the same task never both create a work item. Internal helpers never take the lock, only entry points do.
 */
let tail: Promise<unknown> = Promise.resolve();
export function locked<T>(fn: () => Promise<T>): Promise<T> {
  const run = tail.then(() => { takeRecordedActions(); return fn(); });   // each entry point starts with a clean list of Refold actions for its log rows
  tail = run.then(() => undefined, () => undefined);
  return run;
}

/** The Rocketlane user that stands in for the Jira integration account (falls back to the first user). */
export async function integrationUser(db: DB): Promise<UserRef> {
  const all = await db.select().from(schema.users);
  const u = all.find((x) => x.email.toLowerCase() === INTEGRATION_ACCOUNT_EMAIL) ?? all[0];
  if (!u) throw new Error('No users to act as the Jira integration');
  return { emailId: u.email, userId: u.id, firstName: u.firstName, lastName: u.lastName };
}

export async function integrationCtx(env: Env): Promise<ServiceContext> {
  const actor: Actor = { user: await integrationUser(env.db), source: 'integration' };
  return { db: env.db, bus: env.bus, config: env.config, actor };
}

export async function connectionRow(db: DB) {
  return (await db.select().from(schema.jiraConnections))[0];
}
export async function isConnected(db: DB): Promise<boolean> {
  return (await connectionRow(db))?.status === 'connected';
}
export async function touchSuccess(db: DB, at = Date.now()) {
  const c = await connectionRow(db);
  if (c) await db.update(schema.jiraConnections).set({ lastSuccessAt: at }).where(eq(schema.jiraConnections.id, c.id));
}
