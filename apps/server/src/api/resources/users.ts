import { registerHandlers, registerList } from '../handlers.js';
import { USER_SHAPE, shape, materializeUsers } from '../../domain/serialize.js';
import { getUser } from '../../domain/users.js';

registerList('get-all-users', {
  materialize: (db) => materializeUsers(db),
  shape: USER_SHAPE, idKey: 'userId', customFieldType: 'user',
  filters: {
    firstName: { path: 'firstName', kind: 'string' }, lastName: { path: 'lastName', kind: 'string' }, email: { path: 'email', kind: 'string' },
    status: { path: 'status', kind: 'string' }, type: { path: 'type', kind: 'string' },
    roleId: { path: 'role.roleId', kind: 'number' }, permissionId: { path: 'permission.permissionId', kind: 'number' },
    capacityInMinutes: { path: 'capacityInMinutes', kind: 'number' },
    createdAt: { path: 'createdAt', kind: 'timestamp' }, updatedAt: { path: 'updatedAt', kind: 'timestamp' },
  },
});

registerHandlers({
  'get-user': async (a) => shape(await getUser(a.ctx.db, a.parsed.pathParams.userId), USER_SHAPE, a.parsed.includeFields, a.parsed.includeAll),
});
