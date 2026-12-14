import { registerHandlers, registerList, pick } from '../handlers.js';
import { TIME_ENTRY_SHAPE, materializeTimeEntries, createTimeEntry, getTimeEntry, updateTimeEntry, deleteTimeEntry, listCategories } from '../../domain/timeentries.js';
import { shape } from '../../domain/serialize.js';
import type { ListConfig } from '../list.js';

const BODY = ['date', 'minutes', 'activityName', 'project', 'task', 'projectPhase', 'billable', 'user', 'notes', 'category', 'budget', 'fields'];

const base: ListConfig = {
  materialize: (db) => materializeTimeEntries(db),
  // deleted entries are hidden unless includeDeleted.eq=true
  scope: (o, p) => !o.deleted || p.query['includeDeleted.eq'] === true,
  shape: TIME_ENTRY_SHAPE, idKey: 'timeEntryId',
  sortKeys: { id: 'timeEntryId' },
  filters: {
    date: { path: 'date', kind: 'date' },
    project: { path: 'project.projectId', kind: 'number' }, projectId: { path: 'project.projectId', kind: 'number' },
    task: { path: 'task.taskId', kind: 'number' }, taskId: { path: 'task.taskId', kind: 'number' },
    projectPhase: { path: 'projectPhase.phaseId', kind: 'number' }, category: { path: 'category.categoryId', kind: 'number' },
    user: { path: 'user.userId', kind: 'number' }, emailId: { path: 'user.emailId', kind: 'string' },
    sourceType: { path: 'sourceType', kind: 'string' }, activityName: { path: 'activityName', kind: 'string' },
    approvalStatus: { path: 'status', kind: 'string' },
    submittedBy: { path: 'submittedBy.userId', kind: 'number' }, submittedAt: { path: 'submittedAt', kind: 'timestamp' },
    approvedBy: { path: 'approvedBy.userId', kind: 'number' }, approvedAt: { path: 'approvedAt', kind: 'timestamp' },
    rejectedBy: { path: 'rejectedBy.userId', kind: 'number' }, rejectedAt: { path: 'rejectedAt', kind: 'timestamp' },
    billable: { path: 'billable', kind: 'boolean' },
    // switch only; matches every entry so it never narrows the result itself
    includeDeleted: { path: () => [true, false], kind: 'boolean' },
    createdAt: { path: 'createdAt', kind: 'timestamp' }, updatedAt: { path: 'updatedAt', kind: 'timestamp' },
  },
};
registerList('get-all-time-entries', base);
registerList('search-time-entries', base);

registerList('get-time-entry-categories', {
  materialize: (db) => listCategories(db),
  shape: { defaults: ['categoryName', 'categoryId'] }, idKey: 'categoryId', filters: {},
});

const one = (a: { parsed: any }, e: any) => shape(e, TIME_ENTRY_SHAPE, a.parsed.includeFields, a.parsed.includeAll);
const id = (a: any) => a.parsed.pathParams.timeEntryId as number;

registerHandlers({
  'create-time-entry': async (a) => one(a, await createTimeEntry(a.ctx, pick(a.body, BODY) as any)),
  'get-time-entry': async (a) => one(a, await getTimeEntry(a.ctx.db, id(a))),
  'update-time-entry': async (a) => one(a, await updateTimeEntry(a.ctx, id(a), pick(a.body, BODY) as any)),
  'delete-time-entry': async (a) => { await deleteTimeEntry(a.ctx, id(a)); return undefined; },
});
