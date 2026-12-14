import { and, eq } from 'drizzle-orm';
import { schema, nextId, type DB } from '../db/client.js';
import { badRequest, notFound } from '../lib/errors.js';
import { workingDays } from '../lib/dates.js';
import type { ServiceContext } from './context.js';
import { dateInput, isNil, nonEmpty } from './common.js';
import { compact, loadLookups, statusObj, userRef } from './lookups.js';
import { mustProject, mustStatus } from './refs.js';
import { loadFieldValues, resolveFieldInputs, writeFieldValues, deleteFieldValuesOf, type FieldValueInput } from './fieldvalues.js';
import type { Shape } from './serialize.js';

type BudgetRow = typeof schema.budgets.$inferSelect;
export type BillingType = 'FIXED_FEE' | 'TIME_AND_MATERIAL' | 'SUBSCRIPTION' | 'NON_BILLABLE';

/** Rate cards are not an API resource; known ones get a name, any other id is accepted as "Rate card {id}". */
const RATE_CARDS: Record<number, string> = { 21: 'US Project rate', 22: 'EU Project rate' };
/** Constants behind the derived money metrics (the mock has no per-user rates). */
const BILL_RATE = 150, COST_RATE = 60;
const DEFAULT_BUDGET_STATUS = 2;

export const BUDGET_SHAPE: Shape = {
  defaults: ['budgetId', 'projectId', 'projectName', 'budgetName', 'startDate', 'endDate', 'status', 'currency', 'billingType', 'revenueRecognitionType',
    'customRevenueRecognitionConfigId', 'budgetAmount', 'budgetHours', 'timeAndMaterialContract', 'subscriptionContract', 'budgetFinancialsMetrics',
    'createdAt', 'updatedAt', 'createdBy', 'updatedBy', 'fields', 'isDefault'],
  include: { manualRevenueRecognitionConfigs: ['manualRevenueRecognitionConfigs'], milestoneRevenueRecognitionConfigs: ['milestoneRevenueRecognitionConfigs'] },
};

/** `budgetHours` is stored as whole minutes: hours x 60 rounded to the nearest minute (1.65 -> 99 min = 1 h 39 min). */
export const hoursToMinutes = (h: number) => Math.round(h * 60);
/** Whole minutes back to hours, two decimals (99 -> 1.65). */
export const minutesToHours = (m: number) => Math.round((m / 60) * 100) / 100;
const r2 = (n: number) => Math.round(n * 100) / 100;

export async function materializeBudgets(db: DB, ids?: number[]): Promise<any[]> {
  const lk = await loadLookups(db);
  const [all, projects, entries, allocs] = await Promise.all([
    db.select().from(schema.budgets), db.select().from(schema.projects), db.select().from(schema.timeEntries), db.select().from(schema.resourceAllocations),
  ]);
  const rows = all.filter((b) => !ids || ids.includes(b.id)).sort((a, b) => a.id - b.id);
  const P = new Map(projects.map((p) => [p.id, p]));
  const fv = await loadFieldValues(db, lk, 'BUDGET', rows.map((r) => r.id));
  const live = entries.filter((e) => !e.deleted && e.budgetId != null);
  return rows.map((b) => {
    const x: any = b.extra ?? {};
    const p = P.get(b.projectId);
    const minutes = b.hours != null ? hoursToMinutes(b.hours) : 0;
    const mine = live.filter((e) => e.budgetId === b.id);
    const tracked = mine.reduce((s, e) => s + e.minutes, 0), billT = mine.filter((e) => e.billable).reduce((s, e) => s + e.minutes, 0);
    const alloc = allocs.filter((a) => (a.extra as any)?.budgetId === b.id).reduce((s, a) => s + a.minutesPerDay * workingDays(a.startDate, a.endDate), 0);
    const sub = x.subscription;
    let actualRevenue = 0, estimatedRevenue = 0;
    switch (b.billingType) {
      case 'FIXED_FEE': actualRevenue = b.amount && minutes > 0 ? b.amount * Math.min(1, tracked / minutes) : 0; estimatedRevenue = b.amount ?? 0; break;
      case 'TIME_AND_MATERIAL': actualRevenue = (billT / 60) * BILL_RATE; estimatedRevenue = (alloc / 60) * BILL_RATE; break;
      case 'SUBSCRIPTION': actualRevenue = sub?.periodBudget ?? 0; estimatedRevenue = (sub?.periodBudget ?? 0) * (sub?.noOfPeriods ?? 0); break;
    }
    const actualTimeCost = (tracked / 60) * COST_RATE, estimatedTimeCost = (alloc / 60) * COST_RATE;
    const actualProfit = actualRevenue - actualTimeCost, estimatedProfit = estimatedRevenue - estimatedTimeCost;
    const margin = (profit: number, rev: number) => (rev > 0 ? r2((profit / rev) * 100) : 0);
    const metrics: Record<string, number> = {
      actualRevenue, estimatedRevenue, actualRevenueInAccountCurrency: actualRevenue, estimatedRevenueInAccountCurrency: estimatedRevenue,
      actualTimeCost, estimatedTimeCost, actualTimeCostInAccountCurrency: actualTimeCost, estimatedTimeCostInAccountCurrency: estimatedTimeCost,
      actualExpenseCost: 0, estimatedExpenseCost: 0, actualExpenseCostInAccountCurrency: 0, estimatedExpenseCostInAccountCurrency: 0,
      actualCost: actualTimeCost, estimatedCost: estimatedTimeCost, actualCostInAccountCurrency: actualTimeCost, estimatedCostInAccountCurrency: estimatedTimeCost,
      trackedMinutes: tracked, remainingMinutes: minutes > 0 ? minutes - tracked : 0, allocatedMinutes: alloc,
      billableAllocatedMinutes: alloc, nonBillableAllocatedMinutes: 0, billableTrackedMinutes: billT, nonBillableTrackedMinutes: tracked - billT,
      actualProfit, estimatedProfit, actualProfitInAccountCurrency: actualProfit, estimatedProfitInAccountCurrency: estimatedProfit,
      actualProfitMargin: margin(actualProfit, actualRevenue), estimatedProfitMargin: margin(estimatedProfit, estimatedRevenue),
      actualProfitMarginInAccountCurrency: margin(actualProfit, actualRevenue), estimatedProfitMarginInAccountCurrency: margin(estimatedProfit, estimatedRevenue),
      percentageBudgetedHoursConsumed: minutes > 0 ? r2((tracked / minutes) * 100) : 0,
      percentageBudgetConsumed: b.amount ? r2((actualRevenue / b.amount) * 100) : 0,
      estimateAtCompletion: r2(Math.max(tracked, alloc) / 60), estimationToCompletionInHours: r2(Math.max(0, alloc - tracked) / 60),
    };
    for (const k of Object.keys(metrics)) metrics[k] = r2(metrics[k]);
    const o: any = compact({
      budgetId: b.id, projectId: b.projectId, projectName: p?.name, budgetName: b.name, startDate: b.startDate, endDate: b.endDate,
      status: statusObj(lk, 'PROJECT', x.statusValue ?? DEFAULT_BUDGET_STATUS), currency: b.currency ?? p?.currency ?? undefined,
      billingType: b.billingType, revenueRecognitionType: b.revenueRecognitionType, customRevenueRecognitionConfigId: b.customRevRecConfigId,
      budgetAmount: b.amount, budgetHours: b.hours != null ? minutesToHours(minutes) : undefined,
      timeAndMaterialContract: b.billingType === 'TIME_AND_MATERIAL' && x.rateCardId != null
        ? { rateCard: { rateCardId: x.rateCardId, rateCardName: RATE_CARDS[x.rateCardId] ?? `Rate card ${x.rateCardId}` } } : undefined,
      subscriptionContract: b.billingType === 'SUBSCRIPTION' ? sub : undefined,
      budgetFinancialsMetrics: metrics,
      manualRevenueRecognitionConfigs: (x.manual ?? []).map((m: any) => ({
        manualRevenueRecognitionConfigId: m.id, recognitionDate: m.recognitionDate, recognisedRevenue: m.recognisedRevenue, recognisedPercentage: m.recognisedPercentage,
      })),
      milestoneRevenueRecognitionConfigs: (x.milestone ?? []).map((m: any) => ({
        milestoneRevenueRecognitionConfigId: m.id, sourceType: m.sourceType, sourceId: m.sourceId, recognisedRevenue: m.recognisedRevenue, recognisedPercentage: m.recognisedPercentage,
      })),
      createdAt: b.createdAt, updatedAt: b.updatedAt, createdBy: userRef(lk, b.createdBy), updatedBy: userRef(lk, b.updatedBy),
      fields: fv.get(b.id) ?? [], isDefault: b.isDefault,
    });
    Object.defineProperty(o, '__companyId', { value: p?.customerCompanyId ?? undefined, enumerable: false });
    return o;
  });
}

export async function getBudget(db: DB, id: number) {
  const r = (await materializeBudgets(db, [id]))[0];
  if (!r) throw notFound();
  return r;
}
async function mustBudget(db: DB, id: number): Promise<BudgetRow> {
  const r = await db.query.budgets.findFirst({ where: eq(schema.budgets.id, id) });
  if (!r) throw notFound();
  return r;
}

export interface BudgetInput {
  projectId?: number; budgetName?: string; startDate?: string; endDate?: string; status?: { value: number }; billingType?: BillingType;
  revenueRecognitionType?: string | null; customRevenueRecognitionConfigId?: number | null; budgetAmount?: number | null; budgetHours?: number | null;
  timeAndMaterialContract?: { rateCard?: { rateCardId: number } | null } | null;
  subscriptionContract?: { subscriptionFrequency: string; subscriptionStartDate: string; periodMinutes: number; periodBudget: number; noOfPeriods: number } | null;
  fields?: FieldValueInput[];
}

/** Validate the merged state of a budget and return the columns to store. */
async function resolveBudget(db: DB, cur: {
  name: string; startDate: string; endDate: string; billingType: BillingType; rrType: string | null; configId: number | null;
  amount: number | null; hours: number | null; statusValue: number; rateCardId: number | null; subscription: any;
}) {
  nonEmpty(cur.name, 'budgetName');
  if (cur.endDate < cur.startDate) throw badRequest('endDate must be on or after startDate', 'endDate');
  if (cur.amount != null && (typeof cur.amount !== 'number' || cur.amount < 0)) throw badRequest('budgetAmount must be a non-negative number', 'budgetAmount');
  if (cur.hours != null && (typeof cur.hours !== 'number' || cur.hours < 0)) throw badRequest('budgetHours must be a non-negative number', 'budgetHours');
  if (cur.rrType === 'CUSTOM_REVENUE_RECOGNITION') {
    if (cur.configId == null) throw badRequest('customRevenueRecognitionConfigId is required when revenueRecognitionType is CUSTOM_REVENUE_RECOGNITION', 'customRevenueRecognitionConfigId');
    const c = await db.query.customRevRecConfigs.findFirst({ where: eq(schema.customRevRecConfigs.id, cur.configId) });
    if (!c) throw notFound();
    if (c.billingType !== cur.billingType) throw badRequest(`The custom revenue recognition config is for ${c.billingType} budgets`, 'customRevenueRecognitionConfigId');
  } else cur.configId = null;
  if (cur.billingType === 'SUBSCRIPTION' && !cur.subscription) throw badRequest('subscriptionContract is required for a SUBSCRIPTION budget', 'subscriptionContract');
  if (cur.billingType !== 'SUBSCRIPTION') cur.subscription = null;
  if (cur.billingType !== 'TIME_AND_MATERIAL') cur.rateCardId = null;
  await mustStatus(db, 'PROJECT', cur.statusValue);
  return cur;
}

export async function createBudget(ctx: ServiceContext, input: BudgetInput) {
  const { db } = ctx;
  const project = await mustProject(db, input.projectId!);
  const startDate = dateInput(input.startDate, 'startDate'), endDate = dateInput(input.endDate, 'endDate');
  if (!startDate) throw badRequest('startDate is required', 'startDate');
  if (!endDate) throw badRequest('endDate is required', 'endDate');
  if (!input.billingType) throw badRequest('billingType is required', 'billingType');
  const lk = await loadLookups(db);
  const fieldRows = resolveFieldInputs(lk, 'BUDGET', input.fields);
  const r = await resolveBudget(db, {
    name: input.budgetName as string, startDate, endDate, billingType: input.billingType, rrType: input.revenueRecognitionType ?? null,
    configId: input.customRevenueRecognitionConfigId ?? null, amount: input.budgetAmount ?? null, hours: input.budgetHours ?? null,
    statusValue: input.status?.value ?? DEFAULT_BUDGET_STATUS, rateCardId: input.timeAndMaterialContract?.rateCard?.rateCardId ?? null,
    subscription: input.subscriptionContract ?? null,
  });
  const existing = await db.select().from(schema.budgets).where(eq(schema.budgets.projectId, project.id));
  const id = await nextId(db), now = Date.now(), uid = ctx.actor.user.userId;
  await db.insert(schema.budgets).values({
    id, projectId: project.id, name: r.name, billingType: r.billingType, revenueRecognitionType: r.rrType, customRevRecConfigId: r.configId,
    currency: project.currency, startDate: r.startDate, endDate: r.endDate, amount: r.amount,
    hours: r.hours != null ? hoursToMinutes(r.hours) / 60 : null,
    isDefault: existing.length === 0, extra: { statusValue: r.statusValue, rateCardId: r.rateCardId, subscription: r.subscription, manual: [], milestone: [] },
    createdAt: now, updatedAt: now, createdBy: uid, updatedBy: uid,
  });
  await writeFieldValues(db, 'BUDGET', id, fieldRows);
  return getBudget(db, id);
}

export async function updateBudget(ctx: ServiceContext, id: number, input: BudgetInput) {
  const { db } = ctx;
  const b = await mustBudget(db, id);
  const x: any = b.extra ?? {};
  const has = (k: keyof BudgetInput) => input[k] !== undefined;
  const sd = has('startDate') ? dateInput(input.startDate, 'startDate') : b.startDate;
  const ed = has('endDate') ? dateInput(input.endDate, 'endDate') : b.endDate;
  if (!sd || !ed) throw badRequest('startDate and endDate cannot be cleared', sd ? 'endDate' : 'startDate');
  const lk = await loadLookups(db);
  const fieldRows = resolveFieldInputs(lk, 'BUDGET', input.fields);
  const r = await resolveBudget(db, {
    name: has('budgetName') ? (input.budgetName as string) : b.name, startDate: sd, endDate: ed,
    billingType: input.billingType ?? (b.billingType as BillingType),
    rrType: has('revenueRecognitionType') ? input.revenueRecognitionType ?? null : b.revenueRecognitionType,
    configId: has('customRevenueRecognitionConfigId') ? input.customRevenueRecognitionConfigId ?? null : b.customRevRecConfigId,
    amount: has('budgetAmount') ? input.budgetAmount ?? null : b.amount, hours: has('budgetHours') ? input.budgetHours ?? null : b.hours,
    statusValue: input.status?.value ?? x.statusValue ?? DEFAULT_BUDGET_STATUS,
    rateCardId: has('timeAndMaterialContract') ? input.timeAndMaterialContract?.rateCard?.rateCardId ?? null : x.rateCardId ?? null,
    subscription: has('subscriptionContract') ? input.subscriptionContract ?? null : x.subscription ?? null,
  });
  await db.update(schema.budgets).set({
    name: r.name, billingType: r.billingType, revenueRecognitionType: r.rrType, customRevRecConfigId: r.configId, startDate: r.startDate, endDate: r.endDate,
    amount: r.amount, hours: r.hours != null ? hoursToMinutes(r.hours) / 60 : null,
    extra: { ...x, statusValue: r.statusValue, rateCardId: r.rateCardId, subscription: r.subscription },
    updatedAt: Date.now(), updatedBy: ctx.actor.user.userId,
  }).where(eq(schema.budgets.id, id));
  await writeFieldValues(db, 'BUDGET', id, fieldRows);
  return getBudget(db, id);
}

export async function deleteBudget(ctx: ServiceContext, id: number) {
  const { db } = ctx;
  await mustBudget(db, id);
  await db.update(schema.timeEntries).set({ budgetId: null }).where(eq(schema.timeEntries.budgetId, id));
  await deleteFieldValuesOf(db, 'BUDGET', id);
  await db.delete(schema.budgets).where(eq(schema.budgets.id, id));
}

// ---------------------------------------------------------------- revenue recognition plans (replace the whole plan)
interface PlanEntryInput { recognisedRevenue?: number | null; recognisedPercentage?: number | null }

/** Fill in whichever of revenue / percentage is missing from the budget amount. */
function recognised(e: PlanEntryInput, amount: number | null, path: string) {
  const { recognisedRevenue: rev, recognisedPercentage: pct } = e;
  if (isNil(rev) && isNil(pct)) throw badRequest('recognisedRevenue or recognisedPercentage is required', path);
  if (!isNil(rev) && rev < 0) throw badRequest('recognisedRevenue cannot be negative', `${path}.recognisedRevenue`);
  if (!isNil(pct) && (pct < 0 || pct > 100)) throw badRequest('recognisedPercentage must be between 0 and 100', `${path}.recognisedPercentage`);
  return {
    recognisedRevenue: !isNil(rev) ? rev : amount != null ? r2((pct! / 100) * amount) : undefined,
    recognisedPercentage: !isNil(pct) ? pct : amount ? r2((rev! / amount) * 100) : undefined,
  };
}
function checkTotal(entries: Array<{ recognisedPercentage?: number }>, field: string) {
  if (entries.reduce((s, e) => s + (e.recognisedPercentage ?? 0), 0) > 100.0001) throw badRequest('Total recognisedPercentage cannot exceed 100', field);
}

export async function replaceManualPlan(ctx: ServiceContext, id: number, input: Array<PlanEntryInput & { recognitionDate: string }> | undefined) {
  const { db } = ctx;
  const b = await mustBudget(db, id);
  if (!Array.isArray(input)) throw badRequest('manualRevenueRecognitionConfigs is required', 'manualRevenueRecognitionConfigs');
  const plan: any[] = [];
  for (let i = 0; i < input.length; i++) {
    const path = `manualRevenueRecognitionConfigs.${i}`;
    const date = dateInput(input[i].recognitionDate, `${path}.recognitionDate`);
    if (!date) throw badRequest('recognitionDate is required', `${path}.recognitionDate`);
    plan.push({ id: await nextId(db), recognitionDate: date, ...recognised(input[i], b.amount, path) });
  }
  checkTotal(plan, 'manualRevenueRecognitionConfigs');
  plan.sort((a, c) => a.recognitionDate.localeCompare(c.recognitionDate));
  await save(ctx, b, { manual: plan });
  return getBudget(db, id);
}

export async function replaceMilestonePlan(ctx: ServiceContext, id: number, input: Array<PlanEntryInput & { sourceType: string; sourceId: number }> | undefined) {
  const { db } = ctx;
  const b = await mustBudget(db, id);
  if (!Array.isArray(input)) throw badRequest('milestoneRevenueRecognitionConfigs is required', 'milestoneRevenueRecognitionConfigs');
  const plan: any[] = [];
  const seen = new Set<number>();
  for (let i = 0; i < input.length; i++) {
    const path = `milestoneRevenueRecognitionConfigs.${i}`;
    const t = await db.query.tasks.findFirst({ where: eq(schema.tasks.id, input[i].sourceId) });
    if (!t) throw notFound();
    if (t.projectId !== b.projectId) throw badRequest('The task does not belong to the budget\'s project', `${path}.sourceId`);
    if (seen.has(t.id)) throw badRequest('A task can only appear once in the plan', `${path}.sourceId`);
    seen.add(t.id);
    plan.push({ id: await nextId(db), sourceType: 'TASK', sourceId: t.id, ...recognised(input[i], b.amount, path) });
  }
  checkTotal(plan, 'milestoneRevenueRecognitionConfigs');
  await save(ctx, b, { milestone: plan });
  return getBudget(db, id);
}

async function save(ctx: ServiceContext, b: BudgetRow, patch: Record<string, unknown>) {
  await ctx.db.update(schema.budgets).set({ extra: { ...(b.extra as any), ...patch }, updatedAt: Date.now(), updatedBy: ctx.actor.user.userId }).where(and(eq(schema.budgets.id, b.id)));
}

// ---------------------------------------------------------------- custom revenue recognition configs (read-only)
export async function materializeRevRecConfigs(db: DB, ids?: number[]): Promise<any[]> {
  const rows = await db.select().from(schema.customRevRecConfigs);
  return rows.filter((r) => !ids || ids.includes(r.id)).sort((a, b) => a.id - b.id)
    .map((c) => ({ customRevenueRecognitionConfigId: c.id, customRevenueRecognitionConfigName: c.name, billingType: c.billingType }));
}
export async function getRevRecConfig(db: DB, id: number) {
  const r = (await materializeRevRecConfigs(db, [id]))[0];
  if (!r) throw notFound();
  return r;
}
