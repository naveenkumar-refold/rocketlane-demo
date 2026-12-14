import { registerHandlers, registerList, pick } from '../handlers.js';
import { FIELD_SHAPE, materializeFields, shape } from '../../domain/serialize.js';
import * as svc from '../../domain/fields.js';

registerList('get-all-fields', {
  materialize: (db) => materializeFields(db),
  shape: FIELD_SHAPE, idKey: 'fieldId',
  filters: {
    createdAt: { path: 'createdAt', kind: 'timestamp' }, updatedAt: { path: 'updatedAt', kind: 'timestamp' },
    objectType: { path: 'objectType', kind: 'string' }, fieldType: { path: 'fieldType', kind: 'string' },
    enabled: { path: 'enabled', kind: 'boolean' }, private: { path: 'private', kind: 'boolean' },
  },
});

const out = (a: { parsed: any }, f: any, forceOptions = false) =>
  shape(f, FIELD_SHAPE, forceOptions ? [...a.parsed.includeFields, 'options'] : a.parsed.includeFields, a.parsed.includeAll);
const id = (a: any) => a.parsed.pathParams.fieldId as number;

registerHandlers({
  // Create returns the options too, so the caller learns the generated optionValues.
  'create-field': async (a) => out(a, await svc.createField(a.ctx, pick(a.body, ['fieldLabel', 'fieldDescription', 'fieldType', 'objectType', 'fieldOptions', 'ratingScale', 'enabled', 'private']) as any), true),
  'get-field': async (a) => out(a, await svc.getField(a.ctx.db, id(a))),
  'update-field': async (a) => out(a, await svc.updateField(a.ctx, id(a), pick(a.body, ['fieldLabel', 'fieldDescription', 'enabled', 'private', 'fieldType', 'objectType']))),
  'delete-field': async (a) => { await svc.deleteField(a.ctx, id(a)); return undefined; },
  'add-field-option': async (a) => svc.addFieldOption(a.ctx, id(a), a.body),
  'update-field-option': async (a) => svc.updateFieldOption(a.ctx, id(a), a.body),
});
