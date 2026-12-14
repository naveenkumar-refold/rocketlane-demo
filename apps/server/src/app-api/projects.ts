import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { schema } from '../db/client.js';
import { loadLookups, statusCategory, type Lookups } from '../domain/lookups.js';
import { materializeProjects } from '../domain/serialize.js';
import { addProjectMembers, archiveProject, createProject, deleteProject, getProject, removeProjectMembers, updateProject } from '../domain/projects.js';
import { updateCompany } from '../domain/companies.js';
import { mustProject } from '../domain/refs.js';
import { todayStr } from '../lib/dates.js';
import { uiContext } from './session.js';
import { body, fullName, logoOf, pid, statusInfo } from './util.js';

const ORDER = (a: { position: number; id: number }, b: { position: number; id: number }) => a.position - b.position || a.id - b.id;

type Tasks = Array<typeof schema.tasks.$inferSelect>;
export function taskStats(lk: Lookups, tasks: Tasks, today: string) {
  const live = tasks.filter((t) => !t.archived && t.parentTaskId == null);
  const cat = (t: Tasks[number]) => statusCategory(lk, 'TASK', t.statusValue);
  const done = live.filter((t) => cat(t) === 'DONE').length;
  const prog = live.filter((t) => cat(t) === 'IN_PROGRESS').length;
  const pct = (n: number) => (live.length ? Math.round((n / live.length) * 100) : 0);
  return {
    total: live.length, done, inProgress: prog, completedPct: pct(done), inProgressPct: pct(prog),
    overdue: live.filter((t) => t.dueDate && t.dueDate < today && cat(t) !== 'DONE').length,
    atRisk: live.filter((t) => t.atRisk && cat(t) !== 'DONE').length,
    blocked: live.filter((t) => lk.statuses.get(`TASK:${t.statusValue}`)?.label === 'Blocked').length,
  };
}

/** Project detail shaped for the SPA: the API object plus display helpers. */
async function projectDetail(app: FastifyInstance, id: number) {
  const lk = await loadLookups(app.db);
  const p = (await materializeProjects(app.db, [id], lk))[0];
  const row = await mustProject(app.db, id);
  const members = await app.db.select().from(schema.projectMembers).where(eq(schema.projectMembers.projectId, id));
  const person = (uid: number, role: string) => {
    const u = lk.users.get(uid);
    return u ? { userId: u.id, name: fullName(u), email: u.email, type: u.type, status: u.status, role, companyName: u.companyId != null ? lk.companies.get(u.companyId)?.name ?? null : null } : null;
  };
  const internal = [person(row.ownerId, 'Owner'), ...members.filter((m) => m.role === 'MEMBER' && m.userId !== row.ownerId).map((m) => person(m.userId, 'Member'))].filter(Boolean);
  const customers = members.filter((m) => m.role === 'CUSTOMER' || m.role === 'CHAMPION').map((m) => person(m.userId, m.role === 'CHAMPION' ? 'Champion' : 'Customer')).filter(Boolean);
  const company = row.customerCompanyId != null ? lk.companies.get(row.customerCompanyId) : undefined;
  const templateNames = ((row.templateIds as any[]) ?? []).map((s) => s.templateName).filter(Boolean);
  return {
    ...p, name: row.name, customerName: company?.name ?? '', customerId: company?.id ?? null, customerUrl: company?.url ?? '',
    logo: logoOf(company?.name, row.logoColor), customerDomains: (row.customerDomains as string[]) ?? [], templateNames,
    statusInfo: statusInfo(lk, 'PROJECT', row.statusValue), currency: row.currency ?? 'USD',
    arr: row.annualizedRecurringRevenue, fee: row.projectFee,
    team: { internal, customers },
  };
}

export async function projectRoutes(app: FastifyInstance) {
  app.get('/app/projects', async (req) => {
    const q = req.query as { archived?: string };
    const lk = await loadLookups(app.db);
    const [projects, phases, tasks] = await Promise.all([
      app.db.select().from(schema.projects), app.db.select().from(schema.phases), app.db.select().from(schema.tasks),
    ]);
    const today = todayStr();
    const rows = projects.filter((p) => p.archived === (q.archived === '1' || q.archived === 'true')).sort((a, b) => a.id - b.id).map((p) => {
      const ph = phases.filter((x) => x.projectId === p.id).sort(ORDER);
      const st = taskStats(lk, tasks.filter((t) => t.projectId === p.id), today);
      const company = p.customerCompanyId != null ? lk.companies.get(p.customerCompanyId) : undefined;
      return {
        projectId: p.id, name: p.name, status: statusInfo(lk, 'PROJECT', p.statusValue),
        customer: company ? { companyId: company.id, name: company.name } : null, logo: logoOf(company?.name, p.logoColor),
        currentPhases: ph.filter((x) => statusCategory(lk, 'PHASE', x.statusValue) === 'IN_PROGRESS').map((x) => ({ phaseId: x.id, name: x.name, index: ph.indexOf(x) })),
        progress: { completed: st.completedPct, inProgress: st.inProgressPct, total: st.total },
        phaseStates: ph.map((x) => { const c = statusCategory(lk, 'PHASE', x.statusValue); return c === 'DONE' ? 'done' : c === 'IN_PROGRESS' ? 'progress' : 'todo'; }),
        startDate: p.startDate, dueDate: p.dueDate,
      };
    });
    return { data: rows };
  });

  app.get('/app/projects/:id', async (req) => projectDetail(app, pid(req)));

  app.post('/app/projects', async (req) => {
    const b = body(req);
    const ctx = uiContext(app, req);
    const input: any = {
      projectName: b.projectName, customer: b.customer ?? {}, status: b.statusValue != null ? { value: b.statusValue } : undefined,
      startDate: b.startDate || null, dueDate: b.dueDate || null, visibility: b.visibility ?? 'EVERYONE',
    };
    if (b.ownerId) input.owner = { userId: b.ownerId };
    if (b.memberIds?.length || b.customerIds?.length) {
      input.teamMembers = { members: (b.memberIds ?? []).map((userId: number) => ({ userId })), customers: (b.customerIds ?? []).map((userId: number) => ({ userId })) };
    }
    if (b.annualizedRecurringRevenue != null) input.annualizedRecurringRevenue = b.annualizedRecurringRevenue;
    if (b.projectFee != null) input.projectFee = b.projectFee;
    if (b.templateId) input.sources = [{ templateId: b.templateId, startDate: b.startDate || todayStr() }];
    if (!input.startDate && input.sources) input.startDate = input.sources[0].startDate;
    const created = await createProject(ctx, input);
    return projectDetail(app, created.projectId);
  });

  app.patch('/app/projects/:id', async (req) => {
    const id = pid(req), b = body(req), ctx = uiContext(app, req);
    const row = await mustProject(app.db, id);
    const patch: any = {};
    for (const k of ['projectName', 'startDate', 'dueDate', 'visibility', 'annualizedRecurringRevenue', 'projectFee', 'customerDomains', 'logoColor', 'budgetedHours']) if (k in b) patch[k] = b[k];
    if (b.statusValue != null) patch.status = { value: b.statusValue };
    if (Object.keys(patch).length) await updateProject(ctx, id, patch);
    if (row.customerCompanyId != null && ('companyName' in b || 'companyUrl' in b)) {
      const cp: any = {};
      if (b.companyName) cp.companyName = b.companyName;
      if ('companyUrl' in b) cp.companyUrl = b.companyUrl || null;
      await updateCompany(ctx, row.customerCompanyId, cp);
    }
    return projectDetail(app, id);
  });

  app.post('/app/projects/:id/archive', async (req) => { await archiveProject(uiContext(app, req), pid(req)); return projectDetail(app, pid(req)); });
  app.delete('/app/projects/:id', async (req, reply) => { await deleteProject(uiContext(app, req), pid(req)); reply.code(204).send(); });

  app.post('/app/projects/:id/members', async (req) => {
    const id = pid(req), b = body(req);
    await addProjectMembers(uiContext(app, req), id, {
      members: (b.memberIds ?? []).map((userId: number) => ({ userId })), customers: (b.customerIds ?? []).map((userId: number) => ({ userId })),
    });
    return projectDetail(app, id);
  });
  app.delete('/app/projects/:id/members/:userId', async (req) => {
    const id = pid(req);
    await removeProjectMembers(uiContext(app, req), id, { members: [{ userId: pid(req, 'userId') }] });
    return projectDetail(app, id);
  });

  /** Overview screen: KPIs, phase progress, tracked hours. */
  app.get('/app/projects/:id/overview', async (req) => {
    const id = pid(req);
    const p = await getProject(app.db, id);
    const lk = await loadLookups(app.db);
    const [tasks, phases, entries, allocs] = await Promise.all([
      app.db.select().from(schema.tasks).where(eq(schema.tasks.projectId, id)),
      app.db.select().from(schema.phases).where(eq(schema.phases.projectId, id)),
      app.db.select().from(schema.timeEntries).where(eq(schema.timeEntries.projectId, id)),
      app.db.select().from(schema.resourceAllocations).where(eq(schema.resourceAllocations.projectId, id)),
    ]);
    const st = taskStats(lk, tasks, todayStr());
    const row = await mustProject(app.db, id);
    const phaseRows = phases.sort(ORDER).map((ph) => {
      const own = taskStats(lk, tasks.filter((t) => t.phaseId === ph.id), todayStr());
      return { phaseId: ph.id, name: ph.name, startDate: ph.startDate, dueDate: ph.dueDate, status: statusInfo(lk, 'PHASE', ph.statusValue), completed: own.completedPct, inProgress: own.inProgressPct };
    });
    const tracked = entries.filter((e) => !e.deleted).reduce((s, e) => s + e.minutes, 0);
    const allocated = p.allocatedMinutes ?? allocs.reduce((s: number, a) => s + a.minutesPerDay, 0);
    const budgeted = Math.round((row.budgetedHours ?? 0) * 60);
    const logo = (await projectDetail(app, id)).logo;
    return {
      status: statusInfo(lk, 'PROJECT', row.statusValue), startDate: row.startDate, dueDate: row.dueDate,
      completion: { done: st.done, total: st.total, completedPct: st.completedPct, inProgressPct: st.inProgressPct },
      overdue: st.overdue, atRisk: st.atRisk, completed: st.done, blocked: st.blocked, phases: phaseRows,
      info: { currency: row.currency ?? 'USD', arr: row.annualizedRecurringRevenue, fee: row.projectFee },
      hours: { trackedMinutes: tracked, budgetedMinutes: budgeted, allocatedMinutes: allocated, remainingMinutes: Math.max(0, budgeted - tracked), etcMinutes: Math.max(0, allocated - tracked), eacMinutes: tracked },
      logo, owner: fullName(lk.users.get(row.ownerId)),
    };
  });
}
