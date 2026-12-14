import { registerHandlers, registerList, pick } from '../handlers.js';
import { TIME_OFF_SHAPE, materializeTimeOffs, createTimeOff, getTimeOff, deleteTimeOff } from '../../domain/timeoffs.js';
import { shape } from '../../domain/serialize.js';

registerList('get-all-timeoffs', {
  materialize: (db) => materializeTimeOffs(db),
  shape: TIME_OFF_SHAPE, idKey: 'timeOffId',
  filters: {
    startDate: { path: 'startDate', kind: 'date' }, endDate: { path: 'endDate', kind: 'date' }, type: { path: 'type', kind: 'string' },
    userId: { path: 'user.userId', kind: 'number' }, emailId: { path: 'user.emailId', kind: 'string' },
  },
});

const one = (a: { parsed: any }, t: any) => shape(t, TIME_OFF_SHAPE, a.parsed.includeFields, a.parsed.includeAll);

registerHandlers({
  'create-timeoff': async (a) => one(a, await createTimeOff(a.ctx, pick(a.body, ['user', 'note', 'startDate', 'endDate', 'type', 'notifyUsers', 'durationInMinutes']) as any)),
  'get-timeoff': async (a) => one(a, await getTimeOff(a.ctx.db, a.parsed.pathParams.timeOffId)),
  'delete-timeoff': async (a) => { await deleteTimeOff(a.ctx, a.parsed.pathParams.timeOffId); return undefined; },
});
