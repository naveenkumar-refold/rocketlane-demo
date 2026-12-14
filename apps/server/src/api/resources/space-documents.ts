import { registerHandlers, registerList, pick } from '../handlers.js';
import { SPACE_DOC_SHAPE, materializeSpaceDocuments, getSpaceDocument, createSpaceDocument, updateSpaceDocument, deleteSpaceDocument } from '../../domain/spaces.js';
import { mustProject } from '../../domain/refs.js';
import { shape } from '../../domain/serialize.js';

registerList('get-all-space-documents', {
  materialize: async (db, p) => { await mustProject(db, p.query.projectId); return materializeSpaceDocuments(db); },
  scope: (o, p) => o.__projectId === p.query.projectId,
  shape: SPACE_DOC_SHAPE, idKey: 'spaceDocumentId',
  sortKeys: { spaceTabName: 'spaceDocumentName' },
  filters: {
    spaceDocumentName: { path: 'spaceDocumentName', kind: 'string' }, spaceId: { path: 'space.spaceId', kind: 'number' },
    createdAt: { path: 'createdAt', kind: 'timestamp' }, updatedAt: { path: 'updatedAt', kind: 'timestamp' },
  },
});

const one = (a: { parsed: any }, d: any) => shape(d, SPACE_DOC_SHAPE, a.parsed.includeFields, a.parsed.includeAll);
const id = (a: any) => a.parsed.pathParams.spaceDocumentId as number;

registerHandlers({
  'create-space-document': async (a) => one(a, await createSpaceDocument(a.ctx, pick(a.body, ['spaceDocumentName', 'space', 'spaceDocumentType', 'url', 'source']) as any)),
  'get-space-document': async (a) => one(a, await getSpaceDocument(a.ctx.db, id(a))),
  'update-space-document': async (a) => one(a, await updateSpaceDocument(a.ctx, id(a), pick(a.body, ['spaceDocumentName', 'url']))),
  'delete-space-document': async (a) => { await deleteSpaceDocument(a.ctx, id(a)); return undefined; },
});
