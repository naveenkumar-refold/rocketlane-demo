import { eq } from 'drizzle-orm';
import { schema, type DB } from '../db/client.js';
import { locked } from '../integrations/fake-jira/env.js';
import { logEvent } from '../integrations/fake-jira/logs.js';
import { RefoldJiraBackend } from './jira-backend.js';
import { syncJiraConnectionRow } from './jira-connection.js';
import { loadSettingsDb } from './settings.js';

/**
 * Inbound (Jira -> Rocketlane) by polling, until Refold workflows + webhooks exist: for every linked space the search_issues_jql action runs
 * (`project = X AND updated >= -Nm`), the mirror is updated and changelog rows (source 'jira') are appended; the existing inbound pipeline
 * (processJiraChanges) takes it from there. The first poll of a space only stores a baseline.
 */
const KEY = 'refold-jira-poll';
interface PollState { cursors: Record<string, number>; errors: Record<string, string> }
const load = async (db: DB): Promise<PollState> => ({ cursors: {}, errors: {}, ...(((await db.query.settings.findFirst({ where: eq(schema.settings.key, KEY) }))?.value as Partial<PollState> | undefined) ?? {}) });
const save = (db: DB, v: PollState) => db.insert(schema.settings).values({ key: KEY, value: v }).onConflictDoUpdate({ target: schema.settings.key, set: { value: v } });

export interface PollResult { polled: string[]; changed: number; skipped?: string }

/** One polling pass over the linked spaces (live mode with Jira connected only). Safe to call at any time. */
export function pollRefoldJira(db: DB, now = Date.now()): Promise<PollResult> {
  return locked(async () => {
    const s = await loadSettingsDb(db);
    if (s.mode !== 'live') return { polled: [], changed: 0, skipped: 'Refold is in mock mode' };
    await syncJiraConnectionRow(db);
    const conn = (await db.select().from(schema.jiraConnections))[0];
    if (conn?.status !== 'connected') return { polled: [], changed: 0, skipped: "Jira isn't connected" };
    const spaces = [...new Set((await db.select().from(schema.jiraProjectLinks)).map((l) => l.spaceKey))];
    if (!spaces.length) return { polled: [], changed: 0, skipped: 'No linked spaces' };
    const backend = await RefoldJiraBackend.create(db, s);
    const state = await load(db);
    let changed = 0;
    const polled: string[] = [];
    for (const space of spaces) {
      try {
        const r = await backend.pollSpace(space, state.cursors[space] ?? null, now);
        state.cursors[space] = now;
        delete state.errors[space];
        changed += r.changed;
        polled.push(space);
      } catch (e: any) {
        const msg = String(e?.message ?? e).slice(0, 200);
        if (state.errors[space] !== msg) {   // log a repeating failure once, not every pass
          await logEvent(db, { event: `Couldn’t read changes from Jira space ${space}: ${msg}`, result: 'failed', guidance: 'Check the Jira connection in Settings → Integrations' });
        }
        state.errors[space] = msg;
      }
    }
    await save(db, state);
    return { polled, changed };
  });
}

let lastPass = 0;
/** The runner's hook: a pass at most every JIRA_POLL_INTERVAL_MS (default 30 s). Never in tests unless JIRA_SYNC_AUTORUN=true. */
export async function maybePollRefoldJira(db: DB): Promise<void> {
  if (process.env.NODE_ENV === 'test' && process.env.JIRA_SYNC_AUTORUN !== 'true') return;
  const every = Number(process.env.JIRA_POLL_INTERVAL_MS) || 30_000;
  if (Date.now() - lastPass < every) return;
  lastPass = Date.now();
  try { await pollRefoldJira(db); } catch { /* logged per space */ }
}
