import { schema, nextId, ts, TASK_STATUS, PHASE_STATUS, PROJECT_STATUS, PRIORITY, type DB, type SeedRefs } from './helpers.js';

export interface TaskSeed {
  name: string; status?: keyof typeof TASK_STATUS; who?: string[]; followers?: string[]; placeholders?: string[];
  start?: string; due?: string; type?: 'MILESTONE'; kind?: 'form' | 'sheet' | 'document'; private?: boolean; desc?: string;
  effort?: number; progress?: number; priority?: keyof typeof PRIORITY; deps?: string[]; subs?: TaskSeed[];
  fields?: Array<[string, unknown]>; atRisk?: boolean; external?: string;
  talk?: Array<{ who: string; at: [number, number, number, number, number]; body: string }>;
}
export interface PhaseSeed { name: string; start: string; due: string; status: keyof typeof PHASE_STATUS; tasks: TaskSeed[] }
export interface ProjectSeed {
  name: string; customer: string; owner: string; status: keyof typeof PROJECT_STATUS; start?: string; due?: string;
  created: [number, number, number]; arr?: number; fee?: number; budgetedHours?: number; members?: string[]; customers?: string[];
  sources?: Array<{ template: string; startDate: string }>; domains?: string[]; fields?: Array<[string, unknown]>;
  phases?: PhaseSeed[]; placeholders?: Array<[string, string | null]>; fixedFee?: number; logoColor?: string;
}

/** `MM-DD` means 2026; full dates pass through. */
export const D = (s: string | undefined) => (s && s.length === 5 ? `2026-${s}` : s ?? null);
const CAT: Record<'TASK' | 'PHASE' | 'PROJECT', Record<number, string>> = { TASK: { 1: 'TODO', 2: 'IN_PROGRESS', 3: 'DONE', 4: 'IN_PROGRESS', 5: 'IN_PROGRESS' }, PHASE: { 1: 'TODO', 2: 'IN_PROGRESS', 3: 'DONE' }, PROJECT: { 1: 'TODO', 2: 'IN_PROGRESS', 3: 'IN_PROGRESS', 4: 'DONE' } };

function actuals(cat: string, start: string | null, due: string | null) {
  if (cat === 'DONE') return { startDateActual: start ?? due, dueDateActual: due ?? start };
  if (cat === 'IN_PROGRESS') return { startDateActual: start ?? due, dueDateActual: null };
  return { startDateActual: null, dueDateActual: null };
}

function fieldValue(refs: SeedRefs, key: string, v: unknown): unknown {
  const opts = refs.options[key] ?? {};
  const user = (x: unknown) => (typeof x === 'string' && refs.users[x] ? refs.users[x] : x);
  if (Array.isArray(v)) return v.map((x) => (typeof x === 'string' && x in opts ? opts[x] : user(x)));
  return typeof v === 'string' && v in opts ? opts[v] : user(v);
}

async function writeFields(db: DB, refs: SeedRefs, objectType: string, objectId: number, fields?: Array<[string, unknown]>) {
  for (const [key, v] of fields ?? []) {
    await db.insert(schema.fieldValues).values({ objectType, objectId, fieldId: refs.fields[key], value: fieldValue(refs, key, v) as any });
  }
}

/** Direct DB writes: seeding never emits events or webhooks. */
export async function seedProject(db: DB, refs: SeedRefs, p: ProjectSeed): Promise<{ projectId: number; tasks: Record<string, number> }> {
  const createdAt = ts(...p.created), by = refs.users[p.owner];
  const id = await nextId(db);
  const start = D(p.start), due = D(p.due);
  await db.insert(schema.projects).values({
    id, name: p.name, customerCompanyId: refs.companies[p.customer], ownerId: by, statusValue: PROJECT_STATUS[p.status],
    startDate: start, dueDate: due, ...actuals(CAT.PROJECT[PROJECT_STATUS[p.status]], start, null), visibility: 'EVERYONE', currency: 'USD',
    annualizedRecurringRevenue: p.arr ?? null, projectFee: p.fee ?? null, budgetedHours: p.budgetedHours ?? null,
    templateIds: (p.sources ?? []).map((s) => ({ templateId: refs.templates[s.template], startDate: s.startDate })),
    customerDomains: p.domains ?? null, logoColor: p.logoColor ?? null,
    extra: { partnerCompanyIds: [], financials: p.fixedFee != null ? { contractType: 'FIXED_FEE', fixedFeeContract: { fixedFee: p.fixedFee } } : undefined },
    createdAt, updatedAt: createdAt, createdBy: by, updatedBy: by,
  });
  for (const m of p.members ?? []) await db.insert(schema.projectMembers).values({ projectId: id, userId: refs.users[m], role: 'MEMBER' });
  for (const c of p.customers ?? []) await db.insert(schema.projectMembers).values({ projectId: id, userId: refs.users[c], role: 'CUSTOMER' });
  await writeFields(db, refs, 'PROJECT', id, p.fields);
  for (const [ph, user] of p.placeholders ?? []) {
    await db.insert(schema.projectPlaceholders).values({ id: await nextId(db), projectId: id, placeholderId: refs.placeholders[ph], userId: user ? refs.users[user] : null });
  }

  const taskIds: Record<string, number> = {};
  const deps: Array<[number, string]> = [];
  let tick = 0, pos = 0, phasePos = 0;
  const makeTask = async (t: TaskSeed, phaseId: number | null, parent: number | null) => {
    const tid = await nextId(db);
    const sv = TASK_STATUS[t.status ?? 'To do'];
    const s = D(t.start) ?? (t.due ? D(t.due) : null), dd = D(t.due) ?? null;
    const at = createdAt + 60_000 * ++tick;
    await db.insert(schema.tasks).values({
      id: tid, projectId: id, phaseId, parentTaskId: parent, name: t.name, descriptionHtml: t.desc ?? null,
      type: t.type ?? 'TASK', statusValue: sv, priorityValue: t.priority ? PRIORITY[t.priority] : null, startDate: s, dueDate: dd,
      ...actuals(CAT.TASK[sv], s, dd), effortMinutes: t.effort ?? null,
      progress: t.progress ?? (CAT.TASK[sv] === 'DONE' ? 100 : 0), atRisk: !!t.atRisk, private: !!t.private,
      kind: t.kind ?? null, externalReferenceId: t.external ?? null, position: ++pos, createdAt: at, updatedAt: at, createdBy: by, updatedBy: by,
    });
    taskIds[t.name] ??= tid;
    for (const u of t.who ?? []) await db.insert(schema.taskPeople).values({ id: await nextId(db), taskId: tid, relation: 'ASSIGNEE', userId: refs.users[u] });
    for (const u of t.placeholders ?? []) await db.insert(schema.taskPeople).values({ id: await nextId(db), taskId: tid, relation: 'ASSIGNEE', placeholderId: refs.placeholders[u] });
    for (const u of t.followers ?? []) await db.insert(schema.taskPeople).values({ id: await nextId(db), taskId: tid, relation: 'FOLLOWER', userId: refs.users[u] });
    for (const d of t.deps ?? []) deps.push([tid, d]);
    await writeFields(db, refs, 'TASK', tid, t.fields);
    for (const c of t.talk ?? []) await db.insert(schema.conversations).values({ id: await nextId(db), taskId: tid, userId: refs.users[c.who], body: c.body, private: false, createdAt: ts(...c.at) });
    for (const sub of t.subs ?? []) await makeTask(sub, phaseId, tid);
  };

  for (const ph of p.phases ?? []) {
    const phid = await nextId(db), sv = PHASE_STATUS[ph.status], ps = D(ph.start)!, pd = D(ph.due)!;
    await db.insert(schema.phases).values({
      id: phid, projectId: id, name: ph.name, startDate: ps, dueDate: pd, ...actuals(CAT.PHASE[sv], ps, pd), statusValue: sv, private: false,
      position: ++phasePos, createdAt: createdAt + 1000 * phasePos, updatedAt: createdAt + 1000 * phasePos, createdBy: by, updatedBy: by,
    });
    for (const t of ph.tasks) await makeTask(t, phid, null);
  }
  for (const [tid, name] of deps) {
    if (!taskIds[name]) throw new Error(`seed: dependency '${name}' not found in project ${p.name}`);
    await db.insert(schema.taskDependencies).values({ taskId: tid, dependsOnTaskId: taskIds[name] });
  }
  return { projectId: id, tasks: taskIds };
}
