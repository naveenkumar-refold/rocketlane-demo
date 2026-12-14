import { registerList } from '../handlers.js';
import { ALLOCATION_SHAPE, materializeAllocations } from '../../domain/allocations.js';
import { badRequest } from '../../lib/errors.js';
import { isDate } from '../../lib/dates.js';

registerList('get-all-resource-allocations', {
  materialize: async (db, p) => {
    for (const k of ['startDate', 'endDate']) if (!isDate(p.query[k])) throw badRequest(`${k} must be a date in YYYY-MM-DD format`, k);
    if (p.query.endDate < p.query.startDate) throw badRequest('endDate must be on or after startDate', 'endDate');
    return materializeAllocations(db);
  },
  // allocations that start on or after startDate and end on or before endDate
  scope: (o, p) => o.startDate >= p.query.startDate && o.endDate <= p.query.endDate,
  shape: ALLOCATION_SHAPE, idKey: 'allocationId',
  filters: {
    memberId: { path: 'member.userId', kind: 'number' }, projectId: { path: 'project.projectId', kind: 'number' },
    placeholderId: { path: 'placeholder.placeholderId', kind: 'number' },
  },
});
