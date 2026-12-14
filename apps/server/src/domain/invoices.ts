import { eq } from 'drizzle-orm';
import { schema, type DB } from '../db/client.js';
import { notFound } from '../lib/errors.js';
import { compact, loadLookups, userRef } from './lookups.js';
import type { Shape } from './serialize.js';

/**
 * Invoices are read-only through the API (seeded). Amounts are derived: subTotal = sum of the line amounts,
 * tax = sum of the line tax amounts, paid / written off from the payment records, outstanding = the rest.
 * `extra` holds projects, budgets, notes, attachments and the invoice-level custom field values.
 */
export const INVOICE_SHAPE: Shape = {
  defaults: ['invoiceId', 'invoiceNumber', 'dateOfIssue', 'dueDate', 'currency', 'status', 'amount', 'tax', 'subTotal', 'amountOutstanding', 'amountPaid',
    'amountWrittenOff', 'createdAt', 'updatedAt', 'createdBy', 'updatedBy', 'company', 'projects', 'budgets', 'fields'],
  include: { notes: ['notes'], attachments: ['attachments'] },
};
export const INVOICE_LINE_SHAPE: Shape = {
  defaults: ['invoiceLineItemId', 'description', 'quantity', 'unitPrice', 'amount', 'sourceId', 'sourceType', 'taxCode', 'taxComponents', 'budget'],
};
export const INVOICE_PAYMENT_SHAPE: Shape = { defaults: ['paymentId', 'paymentRecordType', 'currency', 'paymentDate', 'amount', 'notes'] };

const r2 = (n: number) => Math.round(n * 100) / 100;

export async function materializeInvoices(db: DB, ids?: number[]): Promise<any[]> {
  const lk = await loadLookups(db);
  const [all, lines, payments, projects, budgets] = await Promise.all([
    db.select().from(schema.invoices), db.select().from(schema.invoiceLines), db.select().from(schema.invoicePayments),
    db.select().from(schema.projects), db.select().from(schema.budgets),
  ]);
  const P = new Map(projects.map((p) => [p.id, p])), B = new Map(budgets.map((b) => [b.id, b]));
  return all.filter((i) => !ids || ids.includes(i.id)).sort((a, b) => a.id - b.id).map((inv) => {
    const x: any = inv.extra ?? {};
    const myLines = lines.filter((l) => l.invoiceId === inv.id).map((l) => l.data as any);
    const pay = payments.filter((p) => p.invoiceId === inv.id).map((p) => p.data as any);
    const subTotal = r2(myLines.reduce((s, l) => s + (l.amount ?? 0), 0));
    const tax = r2(myLines.reduce((s, l) => s + (l.taxCode?.taxCodeAmount ?? 0), 0));
    const amount = r2(subTotal + tax);
    const paid = r2(pay.filter((p) => p.paymentRecordType !== 'WRITE_OFF').reduce((s, p) => s + p.amount, 0));
    const writtenOff = r2(pay.filter((p) => p.paymentRecordType === 'WRITE_OFF').reduce((s, p) => s + p.amount, 0));
    const company = lk.companies.get(inv.companyId);
    return compact({
      invoiceId: inv.id, invoiceNumber: inv.invoiceNumber, dateOfIssue: inv.dateOfIssue, dueDate: inv.dueDate, currency: inv.currency, status: inv.status,
      amount, tax, subTotal, amountOutstanding: r2(amount - paid - writtenOff), amountPaid: paid, amountWrittenOff: writtenOff, notes: x.notes,
      createdAt: inv.createdAt, updatedAt: inv.updatedAt, createdBy: userRef(lk, inv.createdBy), updatedBy: userRef(lk, inv.updatedBy),
      company: company ? compact({ companyId: company.id, companyName: company.name, companyUrl: company.url ?? undefined }) : undefined,
      projects: ((x.projectIds as number[]) ?? []).map((id) => P.get(id)).filter(Boolean).map((p) => ({ projectId: p!.id, projectName: p!.name })),
      budgets: ((x.budgetIds as number[]) ?? []).map((id) => B.get(id)).filter(Boolean).map((b) => ({ budgetId: b!.id, budgetName: b!.name })),
      fields: x.fields ?? [], attachments: x.attachments ?? [],
    });
  });
}

export async function getInvoice(db: DB, id: number) {
  const r = (await materializeInvoices(db, [id]))[0];
  if (!r) throw notFound();
  return r;
}

async function mustInvoice(db: DB, id: number) {
  const r = await db.query.invoices.findFirst({ where: eq(schema.invoices.id, id) });
  if (!r) throw notFound();
  return r;
}

export async function invoiceLines(db: DB, invoiceId: number): Promise<any[]> {
  await mustInvoice(db, invoiceId);
  const [rows, budgets] = await Promise.all([db.select().from(schema.invoiceLines).where(eq(schema.invoiceLines.invoiceId, invoiceId)), db.select().from(schema.budgets)]);
  const B = new Map(budgets.map((b) => [b.id, b]));
  return rows.sort((a, b) => a.id - b.id).map((l) => {
    const { budgetId, ...d } = l.data as any;
    return compact({ invoiceLineItemId: l.id, ...d, budget: budgetId != null && B.get(budgetId) ? { budgetId, budgetName: B.get(budgetId)!.name } : undefined });
  });
}

export async function invoicePayments(db: DB, invoiceId: number): Promise<any[]> {
  const inv = await mustInvoice(db, invoiceId);
  const rows = await db.select().from(schema.invoicePayments).where(eq(schema.invoicePayments.invoiceId, invoiceId));
  return rows.sort((a, b) => a.id - b.id).map((p) => compact({ paymentId: p.id, currency: inv.currency, ...(p.data as any) }));
}
