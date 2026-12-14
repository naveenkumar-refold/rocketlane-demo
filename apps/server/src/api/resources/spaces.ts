import { registerHandlers, registerList, pick } from '../handlers.js';
import { SPACE_SHAPE, materializeSpaces, getSpace, createSpace, updateSpace, deleteSpace } from '../../domain/spaces.js';
import { mustProject } from '../../domain/refs.js';
import { shape } from '../../domain/serialize.js';

registerList('get-all-spaces', {
  materialize: async (db, p) => { await mustProject(db, p.query.projectId); return materializeSpaces(db); },
  scope: (o, p) => o.project.projectId === p.query.projectId,
  shape: SPACE_SHAPE, idKey: 'spaceId',
  filters: {
    spaceName: { path: 'spaceName', kind: 'string' },
    createdAt: { path: 'createdAt', kind: 'timestamp' }, updatedAt: { path: 'updatedAt', kind: 'timestamp' },
  },
});

const one = (a: { parsed: any }, s: any) => shape(s, SPACE_SHAPE, a.parsed.includeFields, a.parsed.includeAll);
const id = (a: any) => a.parsed.pathParams.spaceId as number;

registerHandlers({
  'create-space': async (a) => one(a, await createSpace(a.ctx, pick(a.body, ['spaceName', 'project', 'private']) as any)),
  'get-space': async (a) => one(a, await getSpace(a.ctx.db, id(a))),
  'update-space': async (a) => one(a, await updateSpace(a.ctx, id(a), pick(a.body, ['spaceName', 'private']))),
  'delete-space': async (a) => { await deleteSpace(a.ctx, id(a)); return undefined; },
});
