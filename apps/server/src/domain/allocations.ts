import { schema, type DB } from '../db/client.js';
import { addDays } from '../lib/dates.js';
import { compact, loadLookups, userRef } from './lookups.js';
import type { Shape } from './serialize.js';

export const ALLOCATION_SHAPE: Shape = {
  defaults: ['allocationId', 'startDate', 'endDate', 'secondsPerDay', 'minutesPerDay', 'hoursPerDay', 'allocationType', 'allocationFor', 'project',
    'createdAt', 'updatedAt', 'createdBy', 'updatedBy', 'workId', 'workType', 'includeSaturday', 'includeSunday', 'fields', 'budget'],
  include: { member: ['member'], placeholder: ['placeholder'], task: ['tasks'], duration: ['duration'] },
};

function daysConsidered(start: string, end: string, sat: boolean, sun: boolean) {
  let n = 0;
  for (let d = start, i = 0; d <= end && i < 5000; d = addDays(d, 1), i++) {
    const dow = new Date(d + 'T00:00:00Z').getUTCDay();
    if ((dow !== 0 && dow !== 6) || (dow === 6 && sat) || (dow === 0 && sun)) n++;
  }
  return n;
}

/** Resource allocations are read-only through the API (seeded); they feed project `allocatedHours`. */
export async function materializeAllocations(db: DB): Promise<any[]> {
  const lk = await loadLookups(db);
  const [rows, projects, tasks, budgets] = await Promise.all([
    db.select().from(schema.resourceAllocations), db.select().from(schema.projects), db.select().from(schema.tasks), db.select().from(schema.budgets),
  ]);
  const P = new Map(projects.map((p) => [p.id, p])), T = new Map(tasks.map((t) => [t.id, t])), B = new Map(budgets.map((b) => [b.id, b]));
  rows.sort((a, b) => a.id - b.id);
  return rows.map((a) => {
    const x: any = a.extra ?? {};
    const role = (id: number | null | undefined) => (id != null && lk.roles.get(id) ? { roleId: id, roleName: lk.roles.get(id)!.name } : undefined);
    const user = a.userId != null ? lk.users.get(a.userId) : undefined;
    const ph = a.placeholderId != null ? lk.placeholders.get(a.placeholderId) : undefined;
    const sat = !!x.includeSaturday, sun = !!x.includeSunday;
    const days = daysConsidered(a.startDate, a.endDate, sat, sun);
    const minutes = a.minutesPerDay * days;
    const budget = x.budgetId != null ? B.get(x.budgetId) : undefined;
    return compact({
      allocationId: a.id, startDate: a.startDate, endDate: a.endDate,
      secondsPerDay: a.minutesPerDay * 60, minutesPerDay: a.minutesPerDay, hoursPerDay: Math.floor(a.minutesPerDay / 60),
      duration: { daysConsider: days, seconds: minutes * 60, minutes, hours: Math.floor(minutes / 60) },
      allocationType: a.allocationType ?? 'HARD', allocationFor: a.userId != null ? 'TEAM_MEMBER' : 'PLACEHOLDER',
      project: { projectId: a.projectId, projectName: P.get(a.projectId)?.name },
      tasks: ((x.taskIds as number[]) ?? []).map((id) => T.get(id)).filter(Boolean).map((t) => ({ taskName: t!.name, taskId: t!.id })),
      member: user ? { ...userRef(lk, user.id)!, role: role(user.roleId) } : undefined,
      placeholder: ph ? { placeholderId: ph.id, placeholderName: ph.name, role: role(ph.roleId) } : undefined,
      createdAt: a.createdAt, updatedAt: a.updatedAt, createdBy: userRef(lk, a.createdBy), updatedBy: userRef(lk, a.updatedBy),
      workId: x.workId, workType: x.workType, includeSaturday: sat, includeSunday: sun, fields: [],
      budget: budget ? { budgetId: budget.id, budgetName: budget.name } : undefined,
    });
  });
}
