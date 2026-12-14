import { registerHandlers, registerList, pick } from '../handlers.js';
import { COMPANY_SHAPE, materializeCompanies, shape } from '../../domain/serialize.js';
import * as svc from '../../domain/companies.js';

const SHAPE = { ...COMPANY_SHAPE, include: { companyUrl: ['companyUrl'], notes: ['notes'] } };
const BODY = ['companyName', 'companyUrl', 'visibility', 'description', 'accountOwner', 'fields', 'notes'];

registerList('get-all-companies', {
  materialize: (db) => materializeCompanies(db),
  shape: SHAPE, idKey: 'companyId', customFieldType: 'company',
  filters: {
    companyName: { path: 'companyName', kind: 'string' }, companyUrl: { path: 'companyUrl', kind: 'string' },
    accountOwner: { path: 'accountOwner.userId', kind: 'number' },
    createdAt: { path: 'createdAt', kind: 'timestamp' }, updatedAt: { path: 'updatedAt', kind: 'timestamp' },
  },
});

const out = (a: { parsed: any }, c: any) => shape(c, SHAPE, a.parsed.includeFields, a.parsed.includeAll);
const id = (a: any) => a.parsed.pathParams.companyId as number;

registerHandlers({
  'create-company': async (a) => out(a, await svc.createCompany(a.ctx, pick(a.body, BODY) as any)),
  'get-company': async (a) => out(a, await svc.getCompany(a.ctx.db, id(a))),
  'update-company': async (a) => out(a, await svc.updateCompany(a.ctx, id(a), pick(a.body, BODY))),
  'delete-company': async (a) => { await svc.deleteCompany(a.ctx, id(a)); return undefined; },
  'create-company-note': async (a) => svc.addCompanyNote(a.ctx, id(a), a.body),
});
