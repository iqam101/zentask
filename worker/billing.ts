// Invoices, part payments, balance invoices and contract billing periods.
import type { Env, SessionUser } from './env';
import { HttpError, now, today, uid } from './env';
import { getRow, insertRow, updateRow } from './crud';

export interface LineItem {
  id: string;
  name: string;
  description?: string;
  quantity: number;
  unit_price: number;
  payment_id?: string | null;
  amount_paid?: number;
  [k: string]: unknown;
}

export interface Invoice {
  id: string;
  doc_type: string;
  invoice_number: string | null;
  client_id: string | null;
  title: string;
  invoice_date: string;
  due_date: string | null;
  client_snapshot: Record<string, unknown>;
  line_items: LineItem[];
  subtotal: number;
  discount: number;
  tax_percent: number;
  total: number;
  amount_paid: number;
  currency: string;
  status: string;
  notes: string | null;
  payment_details: string | null;
  stripe_link_url: string | null;
  parent_invoice_id: string | null;
  balance_invoice_id: string | null;
  [k: string]: unknown;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const lineTotal = (li: LineItem) => round2((Number(li.quantity) || 0) * (Number(li.unit_price) || 0));

export function computeTotals(items: LineItem[], discount = 0, taxPercent = 0) {
  const subtotal = round2(items.reduce((s, li) => s + lineTotal(li), 0));
  const afterDiscount = Math.max(0, subtotal - (Number(discount) || 0));
  const total = round2(afterDiscount * (1 + (Number(taxPercent) || 0) / 100));
  return { subtotal, total };
}

/** Spread `paid` across the line items in order. Each item's share of the total is its
 *  line amount scaled by total/subtotal, so discounts and tax are spread proportionally. */
export function allocate(items: LineItem[], subtotal: number, total: number, paid: number): LineItem[] {
  const factor = subtotal > 0 ? total / subtotal : 1;
  let left = round2(paid);
  if (left <= 0) return items.map((li) => ({ ...li, amount_paid: 0 }));
  return items.map((li) => {
    const due = round2(lineTotal(li) * factor);
    const take = round2(Math.min(due, Math.max(0, left)));
    left = round2(left - take);
    return { ...li, amount_paid: take };
  });
}

async function settings<T>(env: Env, key: string): Promise<T> {
  const row = await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind(key).first<{ value: string }>();
  return (row ? JSON.parse(row.value) : {}) as T;
}

/** Reserve the next invoice/quotation number, e.g. ZT-INV-2026-0007. */
export async function nextNumber(env: Env, docType: 'invoice' | 'quotation') {
  const cfg = await settings<{ prefix?: string; quote_prefix?: string; next_number?: number; next_quote_number?: number }>(env, 'invoice');
  const isQuote = docType === 'quotation';
  const key = isQuote ? 'next_quote_number' : 'next_number';
  const n = Number(cfg[key]) || 1;
  const prefix = (isQuote ? cfg.quote_prefix : cfg.prefix) || (isQuote ? 'QUO' : 'INV');
  const next = { ...cfg, [key]: n + 1 };
  await env.DB.prepare(
    `INSERT INTO settings (key, value, updated_at) VALUES ('invoice', ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  )
    .bind(JSON.stringify(next), now())
    .run();
  return `${prefix}-${new Date().getFullYear()}-${String(n).padStart(4, '0')}`;
}

export async function createInvoice(env: Env, user: SessionUser, body: Partial<Invoice>) {
  const docType = body.doc_type === 'quotation' ? 'quotation' : 'invoice';
  const items = (body.line_items ?? []).map((li) => ({ ...li, id: li.id || uid('li_') }));
  const { subtotal, total } = computeTotals(items, body.discount, body.tax_percent);
  const inv = await insertRow(env, 'invoices', {
    ...body,
    doc_type: docType,
    invoice_number: body.invoice_number || (await nextNumber(env, docType)),
    line_items: items,
    subtotal,
    total,
    amount_paid: 0,
    status: body.status || 'draft',
    created_by: user.name,
  });
  await linkPayments(env, inv as Invoice);
  return inv;
}

export async function saveInvoice(env: Env, id: string, body: Partial<Invoice>) {
  const current = await getRow<Invoice>(env, 'invoices', id);
  if (!current) throw new HttpError(404, 'Invoice not found');
  const merged = { ...current, ...body } as Invoice;
  const items = (merged.line_items ?? []).map((li) => ({ ...li, id: li.id || uid('li_') }));
  const { subtotal, total } = computeTotals(items, merged.discount, merged.tax_percent);
  if (total + 0.009 < current.amount_paid) throw new HttpError(400, 'The total cannot be lower than the amount already paid');
  const allocated = allocate(items, subtotal, total, current.amount_paid);
  const inv = (await updateRow(env, 'invoices', id, { ...body, line_items: allocated, subtotal, total })) as Invoice;
  if (inv.amount_paid > 0 && !['carried_forward', 'void'].includes(inv.status)) {
    const status = inv.amount_paid + 0.009 >= inv.total ? 'paid' : 'partial';
    if (status !== inv.status) await updateRow(env, 'invoices', id, { status });
  }
  await linkPayments(env, inv);
  await syncPaymentRows(env, paymentIdsOf(current).concat(paymentIdsOf(inv)));
  return getRow(env, 'invoices', id);
}

const paymentIdsOf = (inv: Invoice | null) =>
  (inv?.line_items ?? []).map((li) => li.payment_id).filter((x): x is string => !!x);

/** Point contract billing periods at the invoice that bills them. */
async function linkPayments(env: Env, inv: Invoice) {
  if (inv.doc_type !== 'invoice') return;
  const ids = paymentIdsOf(inv);
  if (inv.status === 'void') {
    // A void invoice never takes months over. Any it held go to the newest live invoice that also bills them;
    // otherwise they keep this link, so the daily job doesn't prepare the voided invoice again.
    for (const pid of ids) {
      await env.DB.prepare(
        `UPDATE payments SET invoice_id = COALESCE((
           SELECT i.id FROM invoices i WHERE i.doc_type = 'invoice' AND i.status NOT IN ('void', 'carried_forward')
             AND EXISTS (SELECT 1 FROM json_each(i.line_items) li WHERE json_extract(li.value, '$.payment_id') = payments.id)
           ORDER BY i.created_at DESC LIMIT 1), invoice_id), updated_at = ?
         WHERE id = ? AND invoice_id = ?`,
      ).bind(now(), pid, inv.id).run();
    }
    return;
  }
  for (const pid of ids) {
    await env.DB.prepare('UPDATE payments SET invoice_id = ?, updated_at = ? WHERE id = ? AND invoice_id IS NOT ?').bind(inv.id, now(), pid, inv.id).run();
  }
}

/** Recompute paid amount/status of contract billing periods from every live invoice that bills them. */
export async function syncPaymentRows(env: Env, paymentIds: string[]) {
  const unique = [...new Set(paymentIds)];
  if (!unique.length) return;
  const res = await env.DB.prepare(
    `SELECT id, line_items, subtotal, total, invoice_date FROM invoices
     WHERE doc_type = 'invoice' AND status != 'void' AND line_items LIKE '%payment_id%'
       AND (client_id IN (SELECT c.client_id FROM payments p JOIN contracts c ON c.id = p.contract_id WHERE p.id IN (SELECT value FROM json_each(?1)))
         OR id IN (SELECT invoice_id FROM payments WHERE id IN (SELECT value FROM json_each(?1))))`,
  )
    .bind(JSON.stringify(unique))
    .all<{ id: string; line_items: string; subtotal: number; total: number; invoice_date: string }>();
  const lastPaid = await env.DB.prepare(
    `SELECT invoice_id, MAX(paid_date) AS d FROM invoice_payments WHERE invoice_id IN (SELECT value FROM json_each(?)) GROUP BY invoice_id`,
  ).bind(JSON.stringify(res.results.map((r) => r.id))).all<{ invoice_id: string; d: string }>();
  const paidDate = new Map(lastPaid.results.map((r) => [r.invoice_id, r.d]));

  for (const pid of unique) {
    const pay = await env.DB.prepare('SELECT * FROM payments WHERE id = ?').bind(pid).first<{ amount: number; amount_paid: number; manual_paid: number; paid_date: string | null; due_date: string; status: string; is_free: number }>();
    if (!pay || pay.is_free) continue;
    let rawPaid = Number(pay.manual_paid) || 0;
    let full = false;
    let date: string | null = rawPaid > 0 ? pay.paid_date : null;
    for (const inv of res.results) {
      const items: LineItem[] = JSON.parse(inv.line_items || '[]');
      const factor = inv.subtotal > 0 ? inv.total / inv.subtotal : 1;
      for (const li of items) {
        if (li.payment_id !== pid) continue;
        const paid = Number(li.amount_paid) || 0;
        if (paid <= 0) continue;
        const due = round2(lineTotal(li) * factor);
        rawPaid += factor > 0 ? paid / factor : paid;
        if (paid + 0.009 >= due) full = true;
        const d = paidDate.get(inv.id);
        if (d && (!date || d > date)) date = d;
      }
    }
    rawPaid = round2(Math.min(rawPaid, pay.amount));
    const status = full || rawPaid + 0.009 >= pay.amount ? 'paid' : rawPaid > 0 ? 'partial' : pay.due_date < today() ? 'overdue' : 'pending';
    const next = { paid: full ? pay.amount : rawPaid, date: status === 'paid' || status === 'partial' ? date : null };
    if (next.paid === pay.amount_paid && status === pay.status && next.date === pay.paid_date) continue; // nothing to write
    await env.DB.prepare('UPDATE payments SET amount_paid = ?, status = ?, paid_date = ?, updated_at = ? WHERE id = ?')
      .bind(next.paid, status, next.date, now(), pid)
      .run();
  }
}

export interface RecordPaymentInput {
  amount: number;
  paid_date?: string;
  method?: string;
  reference?: string;
  note?: string;
  add_to_ledger?: boolean;
  create_balance_invoice?: boolean;
  receipt_id?: string; // set when it is part of one larger payment (worker/receipts.ts)
}

/** Record money received against an invoice. When it doesn't cover the balance, the unpaid part
 *  can be moved to a new balance invoice (the original is closed as "carried forward"). */
export async function recordPayment(env: Env, user: SessionUser, invoiceId: string, input: RecordPaymentInput) {
  const inv = await getRow<Invoice>(env, 'invoices', invoiceId);
  if (!inv) throw new HttpError(404, 'Invoice not found');
  if (inv.doc_type !== 'invoice') throw new HttpError(400, 'Quotations cannot take payments');
  if (inv.status === 'void') throw new HttpError(400, 'This invoice is void');
  if (inv.status === 'carried_forward') throw new HttpError(400, 'The balance of this invoice was moved to another invoice. Record the payment there.');
  const outstanding = round2(inv.total - inv.amount_paid);
  const amount = round2(Number(input.amount));
  if (!(amount > 0)) throw new HttpError(400, 'Enter the amount received');
  if (amount > outstanding + 0.009) throw new HttpError(400, `Amount is more than the balance due (${outstanding})`);
  const paidDate = input.paid_date || today();
  const client = inv.client_id ? await getRow<{ client_name: string; business_name: string | null }>(env, 'clients', inv.client_id) : null;
  const clientLabel = client?.business_name || client?.client_name || (inv.client_snapshot?.client_name as string) || 'Client';

  const ipId = uid('ip_');
  let ledgerId: string | null = null;
  if (input.add_to_ledger !== false) {
    const led = await insertRow(env, 'company_ledger', {
      entry_date: paidDate,
      description: `Payment received — ${clientLabel} — ${inv.invoice_number ?? 'invoice'}`,
      income: amount,
      expense: 0,
      category: 'client_payment',
      client_id: inv.client_id,
      invoice_payment_id: ipId,
      notes: [input.method?.replace('_', ' '), input.reference].filter(Boolean).join(' · ') || null,
    });
    ledgerId = (led as { id: string }).id;
  }
  await insertRow(env, 'invoice_payments', {
    id: ipId,
    invoice_id: inv.id,
    client_id: inv.client_id,
    amount,
    paid_date: paidDate,
    method: input.method || 'bank_transfer',
    reference: input.reference,
    note: input.note,
    ledger_entry_id: ledgerId,
    receipt_id: input.receipt_id,
    created_by: user.name,
  });

  const paidTotal = round2(inv.amount_paid + amount);
  const items = allocate(inv.line_items, inv.subtotal, inv.total, paidTotal);
  const fullyPaid = paidTotal + 0.009 >= inv.total;
  await updateRow(env, 'invoices', inv.id, {
    amount_paid: paidTotal,
    line_items: items,
    status: fullyPaid ? 'paid' : 'partial',
  });

  let balanceInvoice: Invoice | null = null;
  if (!fullyPaid && input.create_balance_invoice !== false) {
    balanceInvoice = await createBalanceInvoice(env, user, inv.id, paidDate);
  }
  await syncPaymentRows(env, paymentIdsOf(inv));
  return { invoice: await getRow(env, 'invoices', inv.id), balance_invoice: balanceInvoice };
}

const fmt = (n: number, cur = 'LKR') => `${cur} ${Number(n).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
const fmtDate = (d: string) =>
  new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

/** Create a draft invoice for whatever is still unpaid on `invoiceId` and close the original. */
export async function createBalanceInvoice(env: Env, user: SessionUser, invoiceId: string, paidDate = today()) {
  const inv = await getRow<Invoice>(env, 'invoices', invoiceId);
  if (!inv) throw new HttpError(404, 'Invoice not found');
  if (inv.balance_invoice_id) throw new HttpError(400, 'A balance invoice already exists for this invoice');
  const outstanding = round2(inv.total - inv.amount_paid);
  if (outstanding <= 0.009) throw new HttpError(400, 'Nothing left to carry forward');

  const factor = inv.subtotal > 0 ? inv.total / inv.subtotal : 1;
  const items: LineItem[] = [];
  for (const li of inv.line_items) {
    const due = round2(lineTotal(li) * factor);
    const paid = Number(li.amount_paid) || 0;
    const left = round2(due - paid);
    if (left <= 0.009) continue;
    const base = li.description || li.name;
    items.push({
      id: uid('li_'),
      name: li.name,
      description: paid > 0 ? `${base} — balance (paid ${fmt(paid, inv.currency)} of ${fmt(due, inv.currency)})` : base,
      quantity: 1,
      unit_price: left,
      payment_id: li.payment_id ?? null,
    });
  }
  const cfg = await settings<{ default_due_days?: number }>(env, 'invoice');
  const due = new Date(Date.now() + (Number(cfg.default_due_days) || 7) * 86400_000).toISOString().slice(0, 10);
  const payments = await env.DB.prepare('SELECT amount, paid_date, method FROM invoice_payments WHERE invoice_id = ? ORDER BY paid_date')
    .bind(inv.id)
    .all<{ amount: number; paid_date: string; method: string }>();
  const received = payments.results.map((p) => `${fmt(p.amount, inv.currency)} on ${fmtDate(p.paid_date)}`).join(', ');
  const note = `Balance carried forward from invoice ${inv.invoice_number} dated ${fmtDate(inv.invoice_date)} (total ${fmt(inv.total, inv.currency)}; received ${received || fmt(inv.amount_paid, inv.currency)}). Balance due: ${fmt(outstanding, inv.currency)}.`;

  const balance = (await createInvoice(env, user, {
    doc_type: 'invoice',
    client_id: inv.client_id,
    title: `Balance Invoice — ${inv.title}`.slice(0, 120),
    invoice_date: paidDate,
    due_date: due,
    client_snapshot: inv.client_snapshot,
    line_items: items,
    discount: 0,
    tax_percent: 0,
    currency: inv.currency,
    status: 'draft',
    notes: [note, inv.notes].filter(Boolean).join('\n\n'),
    payment_details: inv.payment_details,
    contact_details: inv.contact_details as string,
    thank_you_note: inv.thank_you_note as string,
    stripe_link_url: inv.stripe_link_url,
    show_director_signature: inv.show_director_signature as number,
    parent_invoice_id: inv.id,
  })) as Invoice;

  await updateRow(env, 'invoices', inv.id, { status: 'carried_forward', balance_invoice_id: balance.id });
  return balance;
}

/** Undo a recorded payment (only while its invoice's balance hasn't been carried forward). */
export async function deleteInvoicePayment(env: Env, paymentId: string) {
  const ip = await env.DB.prepare('SELECT * FROM invoice_payments WHERE id = ?').bind(paymentId).first<{ invoice_id: string; ledger_entry_id: string | null; receipt_id: string | null }>();
  if (!ip) throw new HttpError(404, 'Payment not found');
  if (ip.receipt_id) throw new HttpError(400, 'This is part of one larger payment. Undo it on the client\'s Payments tab, under Payments received.');
  const inv = await getRow<Invoice>(env, 'invoices', ip.invoice_id);
  if (inv?.balance_invoice_id) throw new HttpError(400, 'Delete the balance invoice first, then remove this payment.');
  await env.DB.prepare('DELETE FROM invoice_payments WHERE id = ?').bind(paymentId).run();
  if (ip.ledger_entry_id) await env.DB.prepare('DELETE FROM company_ledger WHERE id = ?').bind(ip.ledger_entry_id).run();
  if (inv) await refreshInvoicePaid(env, inv);
}

export async function refreshInvoicePaid(env: Env, inv: Invoice) {
  const sum = await env.DB.prepare('SELECT COALESCE(SUM(amount),0) AS s FROM invoice_payments WHERE invoice_id = ?').bind(inv.id).first<{ s: number }>();
  const paid = round2(sum?.s ?? 0);
  const items = allocate(inv.line_items, inv.subtotal, inv.total, paid);
  const status = inv.status === 'void' ? 'void' : paid <= 0 ? (inv.sent_at ? 'sent' : 'draft') : paid + 0.009 >= inv.total ? 'paid' : 'partial';
  await updateRow(env, 'invoices', inv.id, { amount_paid: paid, line_items: items, status });
  await syncPaymentRows(env, paymentIdsOf(inv));
}

/** Delete an invoice. Deleting a balance invoice re-opens the invoice it continued. */
export async function deleteInvoice(env: Env, id: string) {
  const inv = await getRow<Invoice>(env, 'invoices', id);
  if (!inv) return;
  if (inv.balance_invoice_id) throw new HttpError(400, 'This invoice has a balance invoice. Delete that one first.');
  const pays = await env.DB.prepare('SELECT id, ledger_entry_id FROM invoice_payments WHERE invoice_id = ?').bind(id).all<{ id: string; ledger_entry_id: string | null }>();
  if (pays.results.length) throw new HttpError(400, 'Remove the recorded payments on this invoice first (or mark it void).');
  await env.DB.prepare('DELETE FROM invoices WHERE id = ?').bind(id).run();
  await env.DB.prepare('UPDATE payments SET invoice_id = NULL WHERE invoice_id = ?').bind(id).run();
  if (inv.parent_invoice_id) {
    const parent = await getRow<Invoice>(env, 'invoices', inv.parent_invoice_id);
    if (parent) {
      await updateRow(env, 'invoices', parent.id, { balance_invoice_id: null, status: parent.amount_paid > 0 ? 'partial' : 'sent' });
      await linkPayments(env, parent);
    }
  }
  await syncPaymentRows(env, paymentIdsOf(inv));
}

// ───────────── Contract billing periods ─────────────

/**
 * SQL test (aliases: p = payments, c = contracts) for an unpaid period that lies outside its contract:
 * before billing starts, or due after a fixed-term contract ended. These are never counted as owed.
 * Anything paid, on an invoice or entered with a note is kept, and one-time services are never affected.
 */
export const OUT_OF_TERM = `(p.status IN ('pending','overdue') AND COALESCE(p.amount_paid,0) = 0 AND p.invoice_id IS NULL AND COALESCE(p.notes,'') = ''
  AND COALESCE(c.billing_frequency,'') NOT IN ('','one_time')
  AND (substr(COALESCE(p.payment_month,p.due_date),1,7) < substr(max(COALESCE(c.billing_start_date,''),c.contract_date),1,7)
    OR (COALESCE(c.is_ongoing,0) = 0 AND COALESCE(c.expiry_date,'') <> '' AND substr(p.due_date,1,10) > substr(c.expiry_date,1,10))))`;

/** SQL test (also alias cl = clients) for an unpaid period of an active client. */
export const COLLECTABLE = `cl.client_status = 'active' AND p.status IN ('pending','overdue','partial') AND NOT ${OUT_OF_TERM}`;

/**
 * SQL (alias cl = clients; bind today's date once): a client's type. Anyone with a current Maintenance or other
 * automatically billed contract is recurring, whatever was picked on the client. Otherwise the picked type counts.
 */
export const CLIENT_TYPE = `CASE WHEN cl.client_type = 'recurring' OR EXISTS (
  SELECT 1 FROM contracts k WHERE k.client_id = cl.id AND k.is_active = 1 AND COALESCE(k.billing_frequency,'') NOT IN ('','one_time')
    AND (k.auto_bill = 1 OR lower(k.contract_type) LIKE '%maintenance%')
    AND (k.is_ongoing = 1 OR COALESCE(k.expiry_date,'') = '' OR substr(k.expiry_date,1,10) >= ?)
) THEN 'recurring' ELSE 'one_time' END`;

const STEP: Record<string, number> = { monthly: 1, quarterly: 3, yearly: 12 };

function addMonths(ymd: string, months: number) {
  const [y, m, d] = ymd.slice(0, 10).split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return target.toISOString().slice(0, 10);
}

/** Create the missing billing periods for active recurring contracts up to and including `throughMonth` (YYYY-MM). */
export async function generateDues(env: Env, throughMonth: string) {
  const contracts = await env.DB.prepare(
    `SELECT c.*, cl.status_changed_at FROM contracts c JOIN clients cl ON cl.id = c.client_id
     WHERE cl.client_status = 'active' AND c.is_active = 1 AND c.auto_bill = 1 AND COALESCE(c.payment_amount,0) > 0
       AND c.billing_frequency NOT IN ('one_time', '') AND lower(c.contract_type) NOT LIKE '%web%dev%'`,
  ).all<{ id: string; contract_date: string; billing_start_date: string | null; billing_day: number | null; billing_frequency: string; payment_amount: number; expiry_date: string | null; is_ongoing: number; status_changed_at: string | null }>();
  const endOfThrough = addMonths(`${throughMonth}-01`, 1);
  const currentMonth = today().slice(0, 7) + '-01';
  let created = 0;
  for (const c of contracts.results) {
    const step = STEP[c.billing_frequency] ?? 1;
    // Continue from the latest billing period, keeping its due day and month offset.
    // (Periods invoiced ahead of time from "New invoice" are ignored here, so no month in between is skipped.)
    const latest =
      (await env.DB.prepare(
        `SELECT due_date, COALESCE(payment_month, due_date) AS m FROM payments WHERE contract_id = ? AND substr(COALESCE(payment_month, due_date),1,7) <= ? ORDER BY m DESC, due_date DESC LIMIT 1`,
      )
        .bind(c.id, currentMonth.slice(0, 7))
        .first<{ due_date: string; m: string }>()) ??
      (await env.DB.prepare(
        'SELECT due_date, COALESCE(payment_month, due_date) AS m FROM payments WHERE contract_id = ? ORDER BY m DESC, due_date DESC LIMIT 1',
      )
        .bind(c.id)
        .first<{ due_date: string; m: string }>());
    const start = (c.billing_start_date || c.contract_date).slice(0, 10);
    let due: string;
    let month: string;
    if (latest) {
      due = addMonths(latest.due_date.slice(0, 10), step);
      month = addMonths(`${latest.m.slice(0, 7)}-01`, step);
    } else {
      due = start >= currentMonth ? start : `${currentMonth.slice(0, 8)}${start.slice(8, 10)}`;
      month = `${due.slice(0, 7)}-01`;
    }
    if (c.billing_day) due = `${due.slice(0, 8)}${String(Math.min(c.billing_day, 28)).padStart(2, '0')}`;
    // Never bill before billing starts, or for months the client was inactive.
    const from = [start.slice(0, 7), c.contract_date.slice(0, 7), (c.status_changed_at ?? '').slice(0, 7)].sort().pop()!;
    let guard = 0;
    while (month < endOfThrough && guard++ < 36) {
      if (!c.is_ongoing && c.expiry_date && due > c.expiry_date.slice(0, 10)) break;
      if (month.slice(0, 7) < from) {
        due = addMonths(due, step);
        month = addMonths(month, step);
        continue;
      }
      const exists = await env.DB.prepare('SELECT 1 FROM payments WHERE contract_id = ? AND substr(COALESCE(payment_month, due_date),1,7) = ?')
        .bind(c.id, month.slice(0, 7))
        .first();
      if (!exists) {
        await insertRow(env, 'payments', {
          contract_id: c.id,
          amount: c.payment_amount,
          due_date: due,
          payment_month: month,
          status: due < today() ? 'overdue' : 'pending',
        });
        created++;
      }
      due = addMonths(due, step);
      month = addMonths(month, step);
    }
  }
  // Roll pending → overdue
  await env.DB.prepare(`UPDATE payments SET status = 'overdue' WHERE status = 'pending' AND due_date < ?`).bind(today()).run();
  return created;
}

/**
 * The billing period of a contract for one month (YYYY-MM), created if it does not exist yet.
 * Used by "New invoice" when you pick a client's services and the month to bill.
 */
export async function ensurePeriod(env: Env, contractId: string, month: string) {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new HttpError(400, 'Choose a month');
  const c = await env.DB.prepare('SELECT id, payment_amount, billing_day, contract_date, billing_start_date FROM contracts WHERE id = ?')
    .bind(contractId)
    .first<{ id: string; payment_amount: number | null; billing_day: number | null; contract_date: string; billing_start_date: string | null }>();
  if (!c) throw new HttpError(404, 'Contract not found');
  const sql = `SELECT p.*, ct.contract_type FROM payments p JOIN contracts ct ON ct.id = p.contract_id`;
  const existing = await env.DB.prepare(`${sql} WHERE p.contract_id = ? AND substr(COALESCE(p.payment_month, p.due_date),1,7) = ? ORDER BY p.due_date LIMIT 1`)
    .bind(contractId, month)
    .first();
  if (existing) return existing;
  if (!(Number(c.payment_amount) > 0)) throw new HttpError(400, 'This service has no amount set. Add the amount on the contract first.');
  const day = c.billing_day || Number((c.billing_start_date || c.contract_date || '').slice(8, 10)) || 1;
  const due = `${month}-${String(Math.min(day, 28)).padStart(2, '0')}`;
  const row = (await insertRow(env, 'payments', {
    contract_id: contractId,
    amount: c.payment_amount,
    due_date: due,
    payment_month: `${month}-01`,
    status: due < today() ? 'overdue' : 'pending',
  })) as { id: string };
  return env.DB.prepare(`${sql} WHERE p.id = ?`).bind(row.id).first();
}

/** Mark a billing period paid without an invoice (e.g. cash received). */
export async function markPeriodPaid(env: Env, id: string, input: { paid_date?: string; add_to_ledger?: boolean; amount?: number }) {
  const p = await env.DB.prepare(
    `SELECT p.*, c.contract_type, c.client_id, cl.client_name, cl.business_name FROM payments p
     JOIN contracts c ON c.id = p.contract_id JOIN clients cl ON cl.id = c.client_id WHERE p.id = ?`,
  )
    .bind(id)
    .first<{ amount: number; amount_paid: number; payment_month: string | null; due_date: string; contract_type: string; client_id: string; client_name: string; business_name: string | null }>();
  if (!p) throw new HttpError(404, 'Billing period not found');
  const paidDate = input.paid_date || today();
  const amount = round2(Number(input.amount ?? p.amount - (p.amount_paid || 0)));
  if (!(amount > 0)) throw new HttpError(400, 'Enter the amount received');
  const totalPaid = round2((p.amount_paid || 0) + amount);
  const status = totalPaid + 0.009 >= p.amount ? 'paid' : 'partial';
  await env.DB.prepare('UPDATE payments SET status = ?, amount_paid = ?, manual_paid = manual_paid + ?, paid_date = ?, updated_at = ? WHERE id = ?')
    .bind(status, Math.min(totalPaid, p.amount), amount, paidDate, now(), id)
    .run();
  if (input.add_to_ledger !== false && amount > 0) {
    const month = (p.payment_month || p.due_date).slice(0, 7);
    await insertRow(env, 'company_ledger', {
      entry_date: paidDate,
      description: `Payment received — ${p.business_name || p.client_name} — ${p.contract_type} (${month})`,
      income: amount,
      category: 'client_payment',
      client_id: p.client_id,
    });
  }
  return { status };
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthLabel = (ymd: string) => `${MONTH_NAMES[Number(ymd.slice(5, 7)) - 1]} ${ymd.slice(0, 4)}`;
const fmtLKR = (n: number) => `LKR ${n.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
export const addDays = (ymd: string, days: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) + days * 86400_000).toISOString().slice(0, 10);

export async function setting<T>(env: Env, key: string): Promise<T> {
  const row = await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind(key).first<{ value: string }>();
  return (row ? JSON.parse(row.value) : {}) as T;
}

export const bankText = (bank: Record<string, string>) =>
  [
    bank.bank && `Bank: ${bank.bank}`,
    bank.account_name && `Account Name: ${bank.account_name}`,
    bank.account_number && `Account Number: ${bank.account_number}`,
    bank.branch && `Branch: ${bank.branch}`,
    bank.swift && `SWIFT: ${bank.swift}`,
  ]
    .filter(Boolean)
    .join('\n');

/**
 * Prepare one draft invoice per client for the month's billing periods of contracts marked
 * "auto_invoice" (social media retainers). Periods already on an invoice are skipped, so this is
 * safe to run every day.
 */
export async function prepareMonthlyInvoices(env: Env, month = today().slice(0, 7)) {
  const periods = await env.DB.prepare(
    `SELECT p.id, p.amount, p.amount_paid, p.due_date, p.payment_month, c.contract_type, c.client_id
     FROM payments p JOIN contracts c ON c.id = p.contract_id JOIN clients cl ON cl.id = c.client_id
     WHERE c.is_active = 1 AND c.auto_invoice = 1 AND p.invoice_id IS NULL
       AND ${COLLECTABLE}
       AND substr(COALESCE(p.payment_month, p.due_date), 1, 7) = ?
     ORDER BY c.client_id, p.due_date`,
  )
    .bind(month)
    .all<{ id: string; amount: number; amount_paid: number; due_date: string; payment_month: string | null; contract_type: string; client_id: string }>();
  if (!periods.results.length) return 0;

  const inv = await setting<{ default_due_days?: number; currency?: string; thank_you_note?: string; terms?: string }>(env, 'invoice');
  const bank = await setting<Record<string, string>>(env, 'bank');

  const byClient = new Map<string, typeof periods.results>();
  for (const p of periods.results) byClient.set(p.client_id, [...(byClient.get(p.client_id) ?? []), p]);

  const system = { id: 'system', email: '', name: 'Monthly billing', role: 'admin' } as SessionUser;
  let created = 0;
  for (const [clientId, rows] of byClient) {
    const client = await getRow<Record<string, string | null>>(env, 'clients', clientId);
    if (!client) continue;
    const link = await env.DB.prepare(
      `SELECT COALESCE(csl.custom_url, sl.url) AS url FROM client_stripe_links csl JOIN stripe_links sl ON sl.id = csl.stripe_link_id
       WHERE csl.client_id = ? AND COALESCE(csl.custom_url, sl.url) IS NOT NULL ORDER BY sl.sort_order LIMIT 1`,
    )
      .bind(clientId)
      .first<{ url: string }>();
    const items = rows.map((p) => {
      const remaining = Math.max(0, p.amount - (p.amount_paid || 0));
      return {
        id: uid('li_'),
        name: p.contract_type,
        description: `${p.contract_type} — ${monthLabel(p.payment_month || p.due_date)}${remaining < p.amount ? ` (balance of ${fmtLKR(p.amount)})` : ''}`,
        quantity: 1,
        unit_price: remaining,
        payment_id: p.id,
      };
    });
    const due = rows.map((p) => p.due_date).sort().pop()!;
    await createInvoice(env, system, {
      doc_type: 'invoice',
      client_id: clientId,
      title: `Invoice — ${monthLabel(`${month}-01`)}`,
      invoice_date: today(),
      due_date: due < today() ? addDays(today(), Number(inv.default_due_days) || 7) : due,
      client_snapshot: {
        client_name: client.client_name ?? '',
        business_name: client.business_name ?? '',
        business_address: client.business_address ?? '',
        email: client.email ?? '',
        phone_number: client.phone_whatsapp || client.phone_number || '',
      },
      line_items: items,
      discount: 0,
      tax_percent: 0,
      currency: inv.currency || 'LKR',
      payment_details: bankText(bank),
      thank_you_note: inv.thank_you_note || 'Thank you for your business!',
      notes: inv.terms || '',
      stripe_link_url: link?.url ?? null,
      show_director_signature: 1,
    } as unknown as Partial<Invoice>);
    created++;
  }
  return created;
}

/** Daily job: create the month's recurring dues, then the month's draft invoices. */
export async function runMonthlyBilling(env: Env) {
  const month = today().slice(0, 7);
  const dues = await generateDues(env, month);
  const invoices = await prepareMonthlyInvoices(env, month);
  return { created: dues, invoices };
}
