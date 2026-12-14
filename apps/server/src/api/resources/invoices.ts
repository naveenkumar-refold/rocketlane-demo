import { registerHandlers, registerList } from '../handlers.js';
import { INVOICE_SHAPE, INVOICE_LINE_SHAPE, INVOICE_PAYMENT_SHAPE, materializeInvoices, getInvoice, invoiceLines, invoicePayments } from '../../domain/invoices.js';
import { shape } from '../../domain/serialize.js';

registerList('search-invoices', {
  materialize: (db) => materializeInvoices(db),
  shape: INVOICE_SHAPE, idKey: 'invoiceId',
  filters: {
    dateOfIssue: { path: 'dateOfIssue', kind: 'date' }, dueDate: { path: 'dueDate', kind: 'date' },
    amount: { path: 'amount', kind: 'number' }, amountOutstanding: { path: 'amountOutstanding', kind: 'number' },
    amountPaid: { path: 'amountPaid', kind: 'number' }, amountWrittenOff: { path: 'amountWrittenOff', kind: 'number' },
    createdAt: { path: 'createdAt', kind: 'timestamp' }, companyId: { path: 'company.companyId', kind: 'number' },
    invoiceNumber: { path: 'invoiceNumber', kind: 'string' }, status: { path: 'status', kind: 'string' },
  },
});
registerList('get-invoice-line-items', {
  materialize: (db, p) => invoiceLines(db, p.pathParams.invoiceId), shape: INVOICE_LINE_SHAPE, idKey: 'invoiceLineItemId', filters: {},
});
registerList('get-invoice-payments', {
  materialize: (db, p) => invoicePayments(db, p.pathParams.invoiceId), shape: INVOICE_PAYMENT_SHAPE, idKey: 'paymentId', filters: {},
});

registerHandlers({
  'get-invoice': async (a) => shape(await getInvoice(a.ctx.db, a.parsed.pathParams.invoiceId), INVOICE_SHAPE, a.parsed.includeFields, a.parsed.includeAll),
});
