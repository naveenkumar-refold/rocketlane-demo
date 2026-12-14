import { registerHandlers, registerList, pick } from '../handlers.js';
import { TASK_SHAPE, taskActionShape, materializeTasks, shape } from '../../domain/serialize.js';
import { loadLookups, statusObj } from '../../domain/lookups.js';
import { schema } from '../../db/client.js';
import * as svc from '../../domain/tasks.js';

const BODY = ['taskName', 'taskDescription', 'taskPrivateNote', 'startDate', 'dueDate', 'effortInMinutes', 'progress', 'atRisk', 'type', 'fields', 'status', 'externalReferenceId', 'private'];

registerList('get-all-tasks', {
  // `project.status` filters on the status of the task's project, which the task object does not carry:
  // it is attached as a non-enumerable property so it never leaks into responses.
  materialize: async (db) => {
    const [tasks, projects, lk] = await Promise.all([materializeTasks(db), db.select().from(schema.projects), loadLookups(db)]);
    const st = new Map(projects.map((p) => [p.id, statusObj(lk, 'PROJECT', p.statusValue).value]));
    for (const t of tasks) Object.defineProperty(t, '__projectStatus', { value: st.get(t.project.projectId), enumerable: false });
    return tasks;
  },
  shape: TASK_SHAPE, idKey: 'taskId', customFieldType: 'task', archiveKey: 'archived',
  filters: {
    startDate: { path: 'startDate', kind: 'date' }, dueDate: { path: 'dueDate', kind: 'date' },
    startDateActual: { path: 'startDateActual', kind: 'date' }, dueDateActual: { path: 'dueDateActual', kind: 'date' },
    createdAt: { path: 'createdAt', kind: 'timestamp' }, updatedAt: { path: 'updatedAt', kind: 'timestamp' },
    projectId: { path: 'project.projectId', kind: 'number' }, phaseId: { path: 'phase.phaseId', kind: 'number' },
    taskName: { path: 'taskName', kind: 'string' }, effortInMinutes: { path: 'effortInMinutes', kind: 'number' },
    progress: { path: 'progress', kind: 'number' }, 'task.status': { path: 'status.value', kind: 'number' },
    'project.status': { path: (o) => o.__projectStatus, kind: 'number' },
    externalReferenceId: { path: 'externalReferenceId', kind: 'string' },
    'assignee.userId': { path: (o) => (o.assignees?.members ?? []).map((m: any) => m.userId), kind: 'number' },
  },
});

const one = (a: { parsed: any }, t: any) => shape(t, TASK_SHAPE, a.parsed.includeFields, a.parsed.includeAll);
const action = (extra: string) => (t: any) => shape(t, taskActionShape(extra));
const id = (a: any) => a.parsed.pathParams.taskId as number;

registerHandlers({
  'create-task': async (a) => one(a, await svc.createTask(a.ctx, pick(a.body, [...BODY, 'project', 'phase', 'assignees', 'followers', 'parent']) as any)),
  'get-task': async (a) => one(a, await svc.getTask(a.ctx.db, id(a))),
  'update-task': async (a) => one(a, await svc.updateTask(a.ctx, id(a), pick(a.body, BODY))),
  'delete-task': async (a) => { await svc.deleteTask(a.ctx, id(a)); return undefined; },
  'add-assignee-to-task': async (a) => action('assignees')(await svc.addTaskAssignees(a.ctx, id(a), pick(a.body, ['members', 'placeholders']))),
  'remove-assignees-from-task': async (a) => action('assignees')(await svc.removeTaskAssignees(a.ctx, id(a), pick(a.body, ['members', 'placeholders']))),
  'add-followers-to-task': async (a) => action('followers')(await svc.addTaskFollowers(a.ctx, id(a), pick(a.body, ['members']))),
  'remove-followers-from-task': async (a) => action('followers')(await svc.removeTaskFollowers(a.ctx, id(a), pick(a.body, ['members']))),
  'add-dependencies-to-task': async (a) => action('dependencies')(await svc.addTaskDependencies(a.ctx, id(a), a.body)),
  'remove-dependencies-from-task': async (a) => action('dependencies')(await svc.removeTaskDependencies(a.ctx, id(a), a.body)),
  'move-task-to-given-phase': async (a) => action('phase')(await svc.moveTaskToPhase(a.ctx, id(a), a.body)),
});
