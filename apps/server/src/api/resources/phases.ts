import { registerHandlers, registerList, pick } from '../handlers.js';
import { PHASE_SHAPE, materializePhases, shape } from '../../domain/serialize.js';
import { mustProject } from '../../domain/refs.js';
import * as svc from '../../domain/phases.js';

registerList('get-all-phases', {
  materialize: async (db, p) => { await mustProject(db, p.query.projectId); return materializePhases(db); },
  scope: (o, p) => o.project.projectId === p.query.projectId,
  shape: PHASE_SHAPE, idKey: 'phaseId',
  filters: {
    startDate: { path: 'startDate', kind: 'date' }, dueDate: { path: 'dueDate', kind: 'date' },
    startDateActual: { path: 'startDateActual', kind: 'date' }, dueDateActual: { path: 'dueDateActual', kind: 'date' },
    createdAt: { path: 'createdAt', kind: 'timestamp' }, updatedAt: { path: 'updatedAt', kind: 'timestamp' },
    phaseName: { path: 'phaseName', kind: 'string' },
  },
});

const out = (a: { parsed: any }, p: any) => shape(p, PHASE_SHAPE, a.parsed.includeFields, a.parsed.includeAll);

registerHandlers({
  'create-phase': async (a) => out(a, await svc.createPhase(a.ctx, pick(a.body, ['phaseName', 'project', 'phaseDescription', 'startDate', 'dueDate', 'status', 'private']) as any)),
  'get-phase': async (a) => out(a, await svc.getPhase(a.ctx.db, a.parsed.pathParams.phaseId)),
  'update-phase': async (a) => out(a, await svc.updatePhase(a.ctx, a.parsed.pathParams.phaseId, pick(a.body, ['phaseName', 'phaseDescription', 'startDate', 'dueDate', 'status', 'private']))),
  'delete-phase': async (a) => { await svc.deletePhase(a.ctx, a.parsed.pathParams.phaseId); return undefined; },
});
