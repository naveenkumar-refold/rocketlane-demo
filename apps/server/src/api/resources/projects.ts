import { registerHandlers, registerList, pick } from '../handlers.js';
import { PROJECT_SHAPE, materializeProjects, shape } from '../../domain/serialize.js';
import * as svc from '../../domain/projects.js';

const UPDATABLE = ['projectName', 'startDate', 'dueDate', 'visibility', 'owner', 'status', 'fields', 'annualizedRecurringRevenue', 'projectFee', 'autoAllocation', 'budgetedHours', 'externalReferenceId'];
const CREATABLE = [...UPDATABLE, 'teamMembers', 'customer', 'partners', 'sources', 'placeholders', 'autoCreateCompany', 'financials', 'currency'];

const ids = (o: any) => [o.owner?.userId, ...(o.teamMembers?.members ?? []).map((m: any) => m.userId)].filter((x) => x != null);

registerList('get-all-projects', {
  materialize: (db) => materializeProjects(db),
  shape: PROJECT_SHAPE, idKey: 'projectId', customFieldType: 'project', archiveKey: 'archived',
  filters: {
    startDate: { path: 'startDate', kind: 'date' }, dueDate: { path: 'dueDate', kind: 'date' },
    startDateActual: { path: 'startDateActual', kind: 'date' }, dueDateActual: { path: 'dueDateActual', kind: 'date' },
    createdAt: { path: 'createdAt', kind: 'timestamp' }, updatedAt: { path: 'updatedAt', kind: 'timestamp' },
    annualizedRecurringRevenue: { path: 'annualizedRecurringRevenue', kind: 'number' }, projectFee: { path: 'projectFee', kind: 'number' },
    customerId: { path: 'customer.companyId', kind: 'number' }, companyId: { path: 'customer.companyId', kind: 'number' },
    teamMemberId: { path: ids, kind: 'number' },
    projectName: { path: 'projectName', kind: 'string' }, inferredProgress: { path: 'inferredProgress', kind: 'string' },
    contractType: { path: 'financials.contractType', kind: 'string' }, budgetedHours: { path: 'budgetedHours', kind: 'number' },
    allocatedHours: { path: 'allocatedHours', kind: 'number' }, customersInvited: { path: 'customersInvited', kind: 'number' },
    customersJoined: { path: 'customersJoined', kind: 'number' }, status: { path: 'status.value', kind: 'number' },
    externalReferenceId: { path: 'externalReferenceId', kind: 'string' },
  },
});

const out = (a: { parsed: any }, p: any, extra: string[] = []) =>
  shape(p, { ...PROJECT_SHAPE, defaults: [...PROJECT_SHAPE.defaults, ...extra] }, a.parsed.includeFields, a.parsed.includeAll);

registerHandlers({
  'create-project': async (a) => out(a, await svc.createProject(a.ctx, pick(a.body, CREATABLE) as any)),
  'get-project': async (a) => out(a, await svc.getProject(a.ctx.db, a.parsed.pathParams.projectId)),
  'update-project': async (a) => out(a, await svc.updateProject(a.ctx, a.parsed.pathParams.projectId, pick(a.body, UPDATABLE))),
  'delete-project': async (a) => { await svc.deleteProject(a.ctx, a.parsed.pathParams.projectId); return undefined; },
  archiveProject: async (a) => { await svc.archiveProject(a.ctx, a.parsed.pathParams.projectId); return undefined; },
  'add-members': async (a) => out(a, await svc.addProjectMembers(a.ctx, a.parsed.pathParams.projectId, pick(a.body, ['members', 'customers']))),
  'remove-members': async (a) => out(a, await svc.removeProjectMembers(a.ctx, a.parsed.pathParams.projectId, { members: a.body.members })),
  'import-template': async (a) => out(a, await svc.importTemplates(a.ctx, a.parsed.pathParams.projectId, a.body), ['sources']),
  'assign-placeholders': async (a) => {
    const r = await svc.assignPlaceholders(a.ctx, a.parsed.pathParams.projectId, a.body);
    return { ...shape(r.project, PROJECT_SHAPE), placeholders: r.placeholders };
  },
  'unassign-placeholders': async (a) => {
    const r = await svc.unassignPlaceholders(a.ctx, a.parsed.pathParams.projectId, a.body);
    return { ...shape(r.project, PROJECT_SHAPE), placeholders: r.placeholders };
  },
});

registerList('get-placeholders', {
  materialize: async (db, p) => (await svc.listProjectPlaceholders(db, p.pathParams.projectId)).map(({ userId: _u, ...rest }) => rest),
  shape: { defaults: ['placeholderId', 'placeholderName', 'project', 'role', 'placeholderType', 'createdAt', 'updatedAt'] },
  idKey: 'placeholderId', filters: {},
});
