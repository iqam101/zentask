// One amount received from a client, taken off their open bills oldest first (see src/lib/receive.ts).
import type { Env, SessionUser } from './env';
import { HttpError, now, uid } from './env';
import { decodeRow, getRow, insertRow } from './crud';
import { deleteInvoice, markPeriodPaid, OUT_OF_TERM, recordPayment, refreshInvoicePaid, syncPaymentRows } from './billing';
import { planReceipt, receiptKey, type ReceiptLine } from '../src/lib/receive';
import type { Invoice, Payment } from '../src/lib/types';

const round2 = (n: number) => Math.round(n * 100) / 100;

export interface ReceiveInput {
  id?: string;
  amount: number;
  paid_date: string;
  method?: string;
  reference?: string;
  note?: string;
  add_to_ledger?: boolean;
  create_balance_invoice?: boolean;
  expect?: string;
}

export async function receivePayment(env: Env, user: SessionUser, clientId: string, input: ReceiveInput) {
  const amount = round2(Number(input.amount));
  if (!(amount > 0)) throw new HttpError(400, 'Enter the amount received');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.paid_date ?? '')) throw new HttpError(400, 'Choose the date it was received');
  const client = await getRow<{ client_name: string; business_name: string | null }>(env, 'clients', clientId);
  if (!client) throw new HttpError(404, 'Client not found');
  // The app makes the id, so pressing Save twice can't record the money twice.
  const id = /^rc_[\w-]{8,60}$/.test(input.id ?? '') ? input.id! : uid('rc_');
  if (await env.DB.prepare('SELECT 1 FROM client_receipts WHERE id = ?').bind(id).first()) throw new HttpError(409, 'This payment is already recorded');

  const [periods, invoices] = await env.DB.batch<Record<string, unknown>>([
    env.DB.prepare(`SELECT p.*, c.contract_type, ${OUT_OF_TERM} AS out_of_term FROM payments p JOIN contracts c ON c.id = p.contract_id WHERE c.client_id = ?`).bind(clientId),
    env.DB.prepare(`SELECT * FROM invoices WHERE client_id = ? AND doc_type = 'invoice' AND status IN ('draft','sent','partial')`).bind(clientId),
  ]);
  const plan = planReceipt(periods.results as unknown as Payment[], invoices.results.map((r) => decodeRow<Invoice>('invoices', r)!), amount);
  if (plan.left > 0.009) throw new HttpError(400, `That is LKR ${plan.left.toLocaleString('en-US')} more than everything open for this client`);
  const was = new Map(invoices.results.map((r) => [r.id, r.status as string]));
  // Remember each invoice's status, so undoing puts it back exactly.
  const lines = plan.lines.filter((l) => l.pays > 0).map((l) => (l.invoice_id ? { ...l, was: was.get(l.invoice_id) } : l));
  if (input.expect !== undefined && input.expect !== receiptKey(lines)) throw new HttpError(409, 'This client\'s bills changed in the meantime. Close this window, refresh and try again.');

  await insertRow(env, 'client_receipts', {
    id, client_id: clientId, amount, paid_date: input.paid_date, method: input.method || 'bank_transfer', reference: input.reference || null,
    note: input.note || null, breakdown: lines, created_by: user.name,
  });
  const manualDone: ReceiptLine[] = [];
  try {
    const part = { paid_date: input.paid_date, add_to_ledger: false };
    for (const invId of new Set(lines.filter((l) => l.invoice_id).map((l) => l.invoice_id!))) {
      const sum = round2(lines.filter((l) => l.invoice_id === invId).reduce((s, l) => s + l.pays, 0));
      await recordPayment(env, user, invId, { ...part, amount: sum, method: input.method, reference: input.reference, note: input.note, create_balance_invoice: input.create_balance_invoice === true, receipt_id: id });
    }
    for (const l of lines.filter((x) => !x.invoice_id)) {
      await markPeriodPaid(env, l.period_id!, { ...part, amount: l.pays });
      manualDone.push(l);
    }
    if (input.add_to_ledger !== false) {
      const led = (await insertRow(env, 'company_ledger', {
        entry_date: input.paid_date, description: `Payment received — ${client.business_name || client.client_name}`, income: amount, expense: 0,
        category: 'client_payment', client_id: clientId,
        notes: [input.method?.replace('_', ' '), input.reference, lines.map((l) => `${l.label} ${l.month.slice(0, 7)}: ${l.pays}`).join(', ')].filter(Boolean).join(' · '),
      })) as { id: string };
      await env.DB.prepare('UPDATE client_receipts SET ledger_entry_id = ? WHERE id = ?').bind(led.id, id).run();
    }
  } catch (e) {
    // All or nothing: take back whatever was already recorded.
    await reverse(env, id, manualDone);
    throw e;
  }
  return getRow(env, 'client_receipts', id);
}

export async function undoReceipt(env: Env, id: string) {
  const r = await getRow<{ breakdown: ReceiptLine[] }>(env, 'client_receipts', id);
  if (!r) throw new HttpError(404, 'Payment not found');
  await reverse(env, id, r.breakdown.filter((l) => !l.invoice_id));
}

async function reverse(env: Env, id: string, manual: ReceiptLine[]) {
  const receipt = await getRow<{ breakdown: (ReceiptLine & { was?: string })[] }>(env, 'client_receipts', id);
  const parts = await env.DB.prepare('SELECT DISTINCT invoice_id FROM invoice_payments WHERE receipt_id = ?').bind(id).all<{ invoice_id: string }>();
  // Balance invoices made from this payment go first. Check them all before changing anything.
  const balances: string[] = [];
  for (const { invoice_id } of parts.results) {
    const inv = await getRow<Invoice>(env, 'invoices', invoice_id);
    if (!inv?.balance_invoice_id) continue;
    const b = await getRow<Invoice>(env, 'invoices', inv.balance_invoice_id);
    if (b && (b.status !== 'draft' || b.amount_paid > 0 || b.balance_invoice_id)) {
      throw new HttpError(400, `Balance invoice ${b.invoice_number} was already sent or paid. Undo that first, or delete it, then try again.`);
    }
    if (b) balances.push(b.id);
  }
  for (const b of balances) await deleteInvoice(env, b);
  await env.DB.prepare('DELETE FROM invoice_payments WHERE receipt_id = ?').bind(id).run();
  for (const { invoice_id } of parts.results) {
    const inv = await getRow<Invoice>(env, 'invoices', invoice_id);
    if (!inv) continue;
    await refreshInvoicePaid(env, inv as never);
    if (receipt?.breakdown.some((l) => l.invoice_id === invoice_id && l.was === 'sent')) {
      await env.DB.prepare(`UPDATE invoices SET status = 'sent' WHERE id = ? AND status = 'draft'`).bind(invoice_id).run();
    }
  }
  if (manual.length) {
    await env.DB.batch(manual.map((l) => env.DB.prepare('UPDATE payments SET manual_paid = max(0, round(manual_paid - ?, 2)), updated_at = ? WHERE id = ?').bind(l.pays, now(), l.period_id)));
    await syncPaymentRows(env, manual.map((l) => l.period_id!));
  }
  await env.DB.batch([
    env.DB.prepare('DELETE FROM company_ledger WHERE id = (SELECT ledger_entry_id FROM client_receipts WHERE id = ?)').bind(id),
    env.DB.prepare('DELETE FROM client_receipts WHERE id = ?').bind(id),
  ]);
}
