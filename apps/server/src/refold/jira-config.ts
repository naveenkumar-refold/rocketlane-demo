import { eq } from 'drizzle-orm';
import type { Mapping } from '@rl/shared';
import { schema, type DB } from '../db/client.js';
import { refoldClient } from './jira-connection.js';
import { RefoldError } from './errors.js';
import { decodeValue, encodeValue, normaliseField, normName } from './project-model.js';
import { bindConcepts, currentSets, lookupProject, WORKFLOW_RULES_NAME } from './project.js';
import { loadSettingsDb } from './settings.js';

/**
 * Mappings and settings in the shape of a config of the Refold Project (refold/project.ts), mirrored to Refold best effort. The local
 * database stays authoritative: a push never blocks or fails a save.
 *
 * One config per scope, all under the project: the default config (config_id = the linked account id) holds the workspace settings; each
 * linked project (or project-level mapping) has `rl-project-<projectId>`. Concepts are bound to the project's config fields and
 * workflows by name (docs/refold-jira-mapping.md); unbound ones are reported as missing.
 */
export const CONFIG_FIELD_IDS = ['setup_mode', 'jira_space', 'structure_mapping', 'field_mappings', 'value_mappings', 'rocketlane_project_id'] as const;
export const WORKFLOW_IDS = ['rocketlane_to_jira', 'jira_to_rocketlane'] as const;
export const projectConfigId = (projectId: number) => `rl-project-${projectId}`;

export interface JiraConfigDoc {
  configId: string;
  scope: 'workspace' | 'project';
  projectId?: number;
  projectName?: string;
  fields: { setup_mode: string | null; jira_space: string | null; structure_mapping: unknown; field_mappings: unknown; value_mappings: unknown; rocketlane_project_id?: string };
  workflows: Array<{ id: (typeof WORKFLOW_IDS)[number]; enabled: boolean; fields: { rules: unknown } }>;
}

export interface ConfigPushState { lastPushedAt: number | null; pushStatus: 'synced' | 'local-only' | 'error'; missingFields: string[]; error?: string }

/** Refold's mapping field: lhs = the Rocketlane field, rhs = the Jira field (plus direction), per level. */
function fieldMappingsOf(m: Mapping | null) {
  if (!m) return null;
  const rows = Object.entries(m.fieldMaps).flatMap(([level, list]) => (list ?? []).map((r) => ({
    level, lhs: { id: r.rlField, label: r.rlLabel }, rhs: { id: r.jiraField, label: r.jiraLabel }, direction: r.direction,
    ...(r.defaultValue !== undefined ? { defaultValue: r.defaultValue } : {}), ...(r.locked ? { locked: true } : {}),
  })));
  return { direction: m.direction, rows };
}

function docFor(base: Pick<JiraConfigDoc, 'configId' | 'scope' | 'projectId' | 'projectName'>, setup: string | null, spaceKey: string | null, m: Mapping | null): JiraConfigDoc {
  const dir = m?.direction ?? 'both';
  return {
    ...base,
    fields: {
      setup_mode: setup === 'single' ? 'one_space' : setup === 'per_project' ? 'space_per_project' : null, jira_space: spaceKey ?? m?.spaceKey ?? null, structure_mapping: m?.structure ?? null,
      field_mappings: fieldMappingsOf(m), value_mappings: m?.valueMaps ?? null,
      ...(base.scope === 'project' ? { rocketlane_project_id: String(base.projectId) } : {}),
    },
    workflows: [
      { id: 'rocketlane_to_jira', enabled: !!m && m.rules.out.mode !== 'none' && dir !== 'j2rl', fields: { rules: m?.rules.out ?? null } },
      { id: 'jira_to_rocketlane', enabled: !!m && m.rules.in.enabled && dir !== 'rl2j', fields: { rules: m?.rules.in ?? null } },
    ],
  };
}

const toMapping = (r: typeof schema.jiraMappings.$inferSelect): Mapping => ({
  id: r.id, scope: r.scope as Mapping['scope'], projectId: r.projectId, spaceKey: r.spaceKey, structure: r.structure as Mapping['structure'],
  direction: r.direction as Mapping['direction'], fieldMaps: r.fieldMaps as Mapping['fieldMaps'], valueMaps: r.valueMaps as Mapping['valueMaps'],
  rules: r.rules as Mapping['rules'], updatedAt: r.updatedAt,
});

/** Config documents for the current mappings: the default config, plus one per linked project / project-level mapping. */
export async function buildConfigDocs(db: DB): Promise<JiraConfigDoc[]> {
  const settings = await loadSettingsDb(db);
  const conn = (await db.select().from(schema.jiraConnections))[0];
  const mappings = (await db.select().from(schema.jiraMappings)).map(toMapping);
  const links = await db.select().from(schema.jiraProjectLinks);
  const setup = (conn?.setup as string | null) ?? null;
  const out: JiraConfigDoc[] = [];
  const workspace = mappings.find((m) => m.scope === 'workspace') ?? null;
  if (conn || workspace) out.push(docFor({ configId: settings.linkedAccountId, scope: 'workspace' }, setup, null, workspace));
  const projectIds = [...new Set([...links.map((l) => l.projectId), ...mappings.filter((m) => m.scope === 'project' && m.projectId).map((m) => m.projectId!)])].sort((a, b) => a - b);
  for (const pid of projectIds) {
    const link = links.find((l) => l.projectId === pid);
    const own = mappings.find((m) => m.scope === 'project' && m.projectId === pid);
    const m = own ?? (link ? mappings.find((x) => x.id === link.mappingId) ?? null : null);
    const p = await db.query.projects.findFirst({ where: eq(schema.projects.id, pid) });
    out.push(docFor({ configId: projectConfigId(pid), scope: 'project', projectId: pid, projectName: p?.name ?? `Project ${pid}` }, setup, link?.spaceKey ?? null, m));
  }
  return out;
}

// ---------------------------------------------------------------- push state (settings table)
const STATE_KEY = 'refold-jira-config-state';
export async function loadPushStates(db: DB): Promise<Record<string, ConfigPushState>> {
  const row = await db.query.settings.findFirst({ where: eq(schema.settings.key, STATE_KEY) });
  return (row?.value as Record<string, ConfigPushState> | undefined) ?? {};
}
async function savePushStates(db: DB, v: Record<string, ConfigPushState>) {
  await db.insert(schema.settings).values({ key: STATE_KEY, value: v }).onConflictDoUpdate({ target: schema.settings.key, set: { value: v } });
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Push one document: get-or-create the project config, PUT the full set with our values overlaid, GET back and list what Refold didn't keep. */
async function pushOne(db: DB, doc: JiraConfigDoc): Promise<ConfigPushState> {
  const s = await loadSettingsDb(db);
  const client = refoldClient(s, db);
  if (!client) return { lastPushedAt: null, pushStatus: 'error', missingFields: [], error: 'Live mode needs a Refold Org API key' };
  try {
    const project = await lookupProject(s, client);
    // Nothing in the project carries a concept yet: write nothing (no config is created), just report what to add.
    const declared = (project.project_config_settings?.config_fields ?? []).map(normaliseField);
    const wfDefs = await client.listProjectWorkflows(s.linkedAccountId, project._id).catch(() => []);
    if (!bindConcepts(declared, wfDefs).some((b) => b.boundId)) {
      return {
        lastPushedAt: null, pushStatus: 'local-only',
        missingFields: bindConcepts([], []).filter((b) => b.kind === 'field' ? doc.fields[b.key as keyof typeof doc.fields] !== undefined : true)
          .map((b) => (b.kind === 'workflow' ? `workflow:${b.expectedName}` : b.expectedName)),
      };
    }
    const cfg = await client.getOrCreateProjectConfig(s.linkedAccountId, project._id, { configId: doc.configId });
    const bound = bindConcepts(cfg.fields, cfg.workflows);
    const boundOf = (k: string) => bound.find((b) => b.key === k)!;
    const missing: string[] = [];
    const cur = currentSets(cfg);
    const sentFields: Array<{ id: string; type: string; value: unknown; name: string }> = [];
    for (const [key, v] of Object.entries(doc.fields)) {
      if (v === undefined) continue;
      const b = boundOf(key);
      const def = b.boundId ? cfg.fields.find((f) => f.id === b.boundId) : undefined;
      if (!b.boundId || !def) { missing.push(b.expectedName); continue; }
      cur.fields[def.id] = encodeValue(def.field_type, v);
      sentFields.push({ id: def.id, type: def.field_type, value: v, name: b.expectedName });
    }
    const sentWorkflows: Array<{ id: string; name: string; enabled: boolean; rulesFieldId: string | null; rulesType: string; rules: unknown }> = [];
    for (const w of doc.workflows) {
      const b = boundOf(w.id);
      const def = b.boundId ? cfg.workflows.find((x) => x.id === b.boundId) : undefined;
      if (!b.boundId || !def) { missing.push(`workflow:${b.expectedName}`); continue; }
      const target = cur.workflows.find((x) => x.id === def.id)!;
      target.enabled = w.enabled;
      const rf = def.fields.find((f) => normName(f.name) === normName(WORKFLOW_RULES_NAME) || f.id === 'rules');
      if (rf) target.fields[rf.id] = encodeValue(rf.field_type, w.fields.rules);
      else missing.push(`workflow:${b.expectedName}.${WORKFLOW_RULES_NAME}`);
      sentWorkflows.push({ id: def.id, name: b.expectedName, enabled: w.enabled, rulesFieldId: rf?.id ?? null, rulesType: rf?.field_type ?? 'text', rules: w.fields.rules });
    }
    await client.putProjectConfig(s.linkedAccountId, {
      projectId: project._id, configId: doc.configId, fields: cur.fields, workflows: cur.workflows,
      ...(Object.keys(cfg.connections).length ? { connections: cfg.connections } : {}),
    });
    const back = await client.getProjectConfig(s.linkedAccountId, project._id, doc.configId);
    for (const f of sentFields) {
      const bf = back.fields.find((x) => x.id === f.id);
      if (!bf || !same(decodeValue(bf.field_type, bf.value), f.value)) missing.push(f.name);
    }
    for (const w of sentWorkflows) {
      const bw = back.workflows.find((x) => x.id === w.id);
      if (!bw) { missing.push(`workflow:${w.name}`); continue; }
      if (bw.enabled !== w.enabled) missing.push(`workflow:${w.name}.enabled`);
      if (w.rulesFieldId) {
        const bf = bw.fields.find((x) => x.id === w.rulesFieldId);
        if (!bf || !same(decodeValue(bf.field_type, bf.value), w.rules)) missing.push(`workflow:${w.name}.${WORKFLOW_RULES_NAME}`);
      }
    }
    return { lastPushedAt: Date.now(), pushStatus: missing.length ? 'local-only' : 'synced', missingFields: [...new Set(missing)] };
  } catch (e) {
    if (e instanceof RefoldError && e.refoldCode === 'PROJECT_NOT_FOUND') return { lastPushedAt: null, pushStatus: 'error', missingFields: [], error: e.message };
    return { lastPushedAt: null, pushStatus: 'error', missingFields: [], error: String((e as Error).message ?? e).slice(0, 300) };
  }
}

let chain: Promise<unknown> = Promise.resolve();
const inFlight = new Set<Promise<unknown>>();

/** Push every config now (or the given config ids); resolves with the new states. Never throws. */
export function pushJiraConfigs(db: DB, only?: string[]): Promise<Record<string, ConfigPushState>> {
  const run = chain.then(async () => {
    const docs = (await buildConfigDocs(db)).filter((d) => !only || only.includes(d.configId));
    const states = await loadPushStates(db);
    for (const d of docs) {
      const prev = states[d.configId];
      const next = await pushOne(db, d);
      states[d.configId] = { ...next, lastPushedAt: next.lastPushedAt ?? prev?.lastPushedAt ?? null };
    }
    await savePushStates(db, states);
    return states;
  }).catch(() => ({} as Record<string, ConfigPushState>));
  chain = run;
  inFlight.add(run);
  void run.finally(() => inFlight.delete(run));
  return run;
}

/**
 * Called after a mapping / setup / link change. Mock mode (local, instant) is awaited so the status is current when the save
 * returns; live mode runs in the background. Either way a failure never reaches the caller.
 */
export async function scheduleConfigPush(db: DB): Promise<void> {
  try {
    const s = await loadSettingsDb(db);
    const p = pushJiraConfigs(db);
    if (s.mode === 'mock') await p;
  } catch { /* best effort */ }
}
/** Waits for pushes still running (tests, shutdown). */
export async function settleConfigPushes(): Promise<void> { while (inFlight.size) await Promise.allSettled([...inFlight]); }
