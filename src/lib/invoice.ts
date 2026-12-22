import { api } from './api';
import { addDaysISO, clientLabel, fmtDate, fmtMonth, money, rid, todayISO } from './format';
import { bankText, loadSettings } from './settings';
import type { Client, Invoice, LineItem, Payment } from './types';

export const clientSnapshot = (c: Client) => ({
  client_name: c.client_name,
  business_name: c.business_name ?? '',
  business_address: c.business_address ?? '',
  email: c.email ?? '',
  phone_number: c.phone_whatsapp || c.phone_number || '',
});

export const lineTotal = (li: LineItem) => (Number(li.quantity) || 0) * (Number(li.unit_price) || 0);

export function totals(items: LineItem[], discount = 0, taxPercent = 0) {
  const subtotal = items.reduce((s, li) => s + lineTotal(li), 0);
  const afterDiscount = Math.max(0, subtotal - (Number(discount) || 0));
  const tax = afterDiscount * ((Number(taxPercent) || 0) / 100);
  return { subtotal, tax, total: Math.round((afterDiscount + tax) * 100) / 100 };
}

/**
 * Build and save a draft invoice for a client from billing periods (services for a month) and/or extra
 * lines such as packages. `month` (YYYY-MM) names the invoice when it has no billing periods. Returns the new invoice.
 */
export async function createDraftInvoice(
  client: Client,
  opts: { payments?: Payment[]; items?: LineItem[]; month?: string; stripeUrl?: string | null; docType?: 'invoice' | 'quotation' } = {},
) {
  const s = await loadSettings();
  const pays = [...(opts.payments ?? [])].sort((a, b) => (a.payment_month || a.due_date).localeCompare(b.payment_month || b.due_date));
  const items: LineItem[] = pays.map((p) => {
    const remaining = Math.max(0, p.amount - (p.amount_paid || 0));
    const month = fmtMonth(p.payment_month || p.due_date);
    return {
      id: rid(),
      name: p.contract_type || 'Services',
      description: `${p.contract_type || 'Services'} — ${month}${remaining < p.amount ? ` (balance of ${money(p.amount)})` : ''}`,
      quantity: 1,
      unit_price: remaining,
      payment_id: p.id,
    };
  });
  items.push(...(opts.items ?? []));
  const months = [...new Set(pays.map((p) => fmtMonth(p.payment_month || p.due_date)))];
  if (!months.length && opts.month) months.push(fmtMonth(opts.month));
  const isQuote = opts.docType === 'quotation';
  const title = isQuote
    ? 'Quotation'
    : months.length === 1
      ? `Invoice — ${months[0]}`
      : months.length > 1
        ? `Invoice — ${months[0]} to ${months[months.length - 1]}`
        : 'Invoice';
  const due = pays.length ? pays.map((p) => p.due_date).sort().pop()! : addDaysISO(Number(s.invoice.default_due_days) || 7);
  return api<Invoice>('/invoices', {
    body: {
      doc_type: isQuote ? 'quotation' : 'invoice',
      client_id: client.id,
      title,
      invoice_date: todayISO(),
      due_date: due < todayISO() ? addDaysISO(Number(s.invoice.default_due_days) || 7) : due,
      client_snapshot: clientSnapshot(client),
      line_items: items.length ? items : [{ id: rid(), name: '', description: '', quantity: 1, unit_price: 0 }],
      discount: 0,
      tax_percent: 0,
      currency: s.invoice.currency || 'LKR',
      payment_details: bankText(s.bank),
      thank_you_note: s.invoice.thank_you_note || 'Thank you for your business!',
      notes: isQuote ? '' : s.invoice.terms || '',
      stripe_link_url: opts.stripeUrl || null,
      show_director_signature: 1,
    },
  });
}

export function invoiceBalance(inv: Pick<Invoice, 'total' | 'amount_paid'>) {
  return Math.max(0, Math.round((inv.total - inv.amount_paid) * 100) / 100);
}

// ───────────── Message templates ─────────────

export function invoiceWhatsApp(inv: Invoice, companyName = 'Zenthoz Technologies') {
  const c = inv.client_snapshot || {};
  const name = c.client_name || clientLabel(c as any);
  const bal = invoiceBalance(inv);
  const lines = [
    `Hello ${name},`,
    '',
    inv.doc_type === 'quotation'
      ? `Please find our quotation *${inv.invoice_number}* — total *${money(inv.total, inv.currency)}*.`
      : `Please find invoice *${inv.invoice_number}* dated ${fmtDate(inv.invoice_date)}.`,
  ];
  if (inv.doc_type === 'invoice') {
    lines.push('');
    for (const li of inv.line_items) lines.push(`• ${li.description || li.name}: ${money(lineTotal(li), inv.currency)}`);
    lines.push('');
    if (inv.amount_paid > 0) lines.push(`Total: ${money(inv.total, inv.currency)}\nPaid: ${money(inv.amount_paid, inv.currency)}`);
    lines.push(`*Amount due: ${money(bal, inv.currency)}*${inv.due_date ? ` — please pay by ${fmtDate(inv.due_date)}` : ''}.`);
    if (inv.stripe_link_url) lines.push('', `Pay online by card: ${inv.stripe_link_url}`);
    if (inv.payment_details) lines.push('', `Bank transfer:\n${inv.payment_details}`);
    lines.push('', 'Kindly share the payment slip once transferred.');
  }
  lines.push('', 'Thank you!', companyName);
  return lines.join('\n');
}

export function invoiceEmail(inv: Invoice, signature = '', greeting?: string | null) {
  const c = inv.client_snapshot || {};
  const name = c.client_name || 'there';
  const bal = invoiceBalance(inv);
  const isQuote = inv.doc_type === 'quotation';
  const subject = isQuote
    ? `Quotation ${inv.invoice_number} from Zenthoz Technologies`
    : `Invoice ${inv.invoice_number} — ${money(bal, inv.currency)} due${inv.due_date ? ` by ${fmtDate(inv.due_date)}` : ''}`;
  const body = [
    greeting?.trim() || `Dear ${name},`,
    '',
    isQuote
      ? `Thank you for your interest. Please find attached our quotation ${inv.invoice_number} for ${money(inv.total, inv.currency)}.`
      : `Please find attached invoice ${inv.invoice_number} dated ${fmtDate(inv.invoice_date)}.`,
  ];
  if (!isQuote) {
    body.push('');
    if (inv.amount_paid > 0) body.push(`Invoice total: ${money(inv.total, inv.currency)}`, `Received so far: ${money(inv.amount_paid, inv.currency)}`);
    body.push(`Amount due: ${money(bal, inv.currency)}${inv.due_date ? ` (due ${fmtDate(inv.due_date)})` : ''}`);
    if (inv.stripe_link_url) body.push('', `You can pay online by card here: ${inv.stripe_link_url}`);
    if (inv.payment_details) body.push('', 'Or by bank transfer:', inv.payment_details);
    body.push('', 'Kindly reply with the payment slip once the transfer is done.');
  }
  body.push('', 'If you have any questions, just reply to this email.', '', signature || 'Best regards,\nZenthoz Technologies');
  return { subject, body: body.join('\n') };
}

export function reminderWhatsApp(clientName: string, rows: Payment[], stripeUrl?: string | null, bank?: string) {
  const total = rows.reduce((s, p) => s + (p.amount - (p.amount_paid || 0)), 0);
  const lines = [`Hello ${clientName},`, '', 'This is a friendly reminder about the following pending payment(s):', ''];
  for (const p of rows) lines.push(`• ${p.contract_type} — ${fmtMonth(p.payment_month || p.due_date)}: ${money(p.amount - (p.amount_paid || 0))} (due ${fmtDate(p.due_date)})`);
  lines.push('', `*Total due: ${money(total)}*`);
  if (stripeUrl) lines.push('', `Pay online: ${stripeUrl}`);
  if (bank) lines.push('', `Bank transfer:\n${bank}`);
  lines.push('', 'Thank you!', 'Zenthoz Technologies');
  return lines.join('\n');
}
