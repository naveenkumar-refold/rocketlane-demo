import { registerHandlers, registerList, pick } from '../handlers.js';
import { BUDGET_SHAPE, materializeBudgets, getBudget, createBudget, updateBudget, deleteBudget, replaceManualPlan, replaceMilestonePlan } from '../../domain/budgets.js';
import { shape } from '../../domain/serialize.js';

registerList('search-budgets', {
  materialize: (db) => materializeBudgets(db),
  shape: BUDGET_SHAPE, idKey: 'budgetId',
  filters: {
    budgetId: { path: 'budgetId', kind: 'number' }, projectId: { path: 'projectId', kind: 'number' }, status: { path: 'status.value', kind: 'number' },
    billingType: { path: 'billingType', kind: 'string' }, revenueRecognitionType: { path: 'revenueRecognitionType', kind: 'string' },
    budgetAmount: { path: 'budgetAmount', kind: 'number' }, budgetHours: { path: 'budgetHours', kind: 'number' }, budgetName: { path: 'budgetName', kind: 'string' },
    startDate: { path: 'startDate', kind: 'date' }, endDate: { path: 'endDate', kind: 'date' }, createdAt: { path: 'createdAt', kind: 'timestamp' },
    companyId: { path: (o) => o.__companyId, kind: 'number' }, isDefault: { path: 'isDefault', kind: 'boolean' },
  },

});

const one = (a: { parsed: any }, b: any) => shape(b, BUDGET_SHAPE, a.parsed.includeFields, a.parsed.includeAll);
const id = (a: any) => a.parsed.pathParams.budgetId as number;
const BODY = ['budgetName', 'startDate', 'endDate', 'status', 'billingType', 'revenueRecognitionType', 'customRevenueRecognitionConfigId', 'budgetAmount', 'budgetHours',
  'timeAndMaterialContract', 'subscriptionContract', 'fields'];

registerHandlers({
  'create-budget': async (a) => one(a, await createBudget(a.ctx, pick(a.body, ['projectId', ...BODY]) as any)),
  'get-budget': async (a) => one(a, await getBudget(a.ctx.db, id(a))),
  'update-budget': async (a) => one(a, await updateBudget(a.ctx, id(a), pick(a.body, BODY) as any)),
  'delete-budget': async (a) => { await deleteBudget(a.ctx, id(a)); return undefined; },
  'update-budget-manual-revenue-recognition-configs': async (a) => one(a, await replaceManualPlan(a.ctx, id(a), a.body?.manualRevenueRecognitionConfigs)),
  'update-budget-milestone-revenue-recognition-configs': async (a) => one(a, await replaceMilestonePlan(a.ctx, id(a), a.body?.milestoneRevenueRecognitionConfigs)),
});
