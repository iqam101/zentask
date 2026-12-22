// Spreads one amount received from a client over their open bills, oldest first. Used by the app (to show what the
// amount will cover) and by the Worker (to record it), so both always agree. Keep this file free of browser code.
import type { Invoice, LineItem, Payment } from './types';

export interface ReceiptLine {
  key: string;
  label: string;
  /** Month billed, or the invoice date for items that aren't a contract month */
  month: string;
  due_date: string;
  invoice_id: string | null;
  invoice_number: string | null;
  period_id: string | null;
  owed: number;
  pays: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const OPEN = ['pending', 'overdue', 'partial'];
const lineTotal = (li: LineItem) => r2((Number(li.quantity) || 0) * (Number(li.unit_price) || 0));

/** Open bills as queues. An invoice is always paid from its first line down, so each invoice is one queue. */
function queues(periods: Payment[], invoices: Invoice[]) {
  const open = new Map(periods.filter((p) => OPEN.includes(p.status) && !p.out_of_term).map((p) => [p.id, p]));
  const out: Omit<ReceiptLine, 'pays'>[][] = [];
  const invoiced = new Set<string>();
  for (const inv of invoices) {
    const balance = r2(inv.total - inv.amount_paid);
    if (inv.doc_type !== 'invoice' || !['draft', 'sent', 'partial'].includes(inv.status) || (inv.currency || 'LKR') !== 'LKR' || balance <= 0.009) continue;
    const items = inv.line_items ?? [];
    const linked = items.filter((li) => li.payment_id);
    // Only invoices that hold an open month. Others are not in the total due either (see unlinkedInvoices).
    if (!linked.some((li) => open.get(li.payment_id!)?.invoice_id === inv.id)) continue;
    const base = { invoice_id: inv.id, invoice_number: inv.invoice_number };
    const factor = inv.subtotal > 0 ? inv.total / inv.subtotal : 1;
    let lines = items.map((li) => {
      const p = li.payment_id ? periods.find((x) => x.id === li.payment_id) : undefined;
      return {
        ...base, key: `${inv.id}:${li.id}`, label: p?.contract_type || li.name || li.description || 'Services', period_id: li.payment_id ?? null,
        month: (p?.payment_month || p?.due_date || inv.invoice_date).slice(0, 10), due_date: (p?.due_date || inv.due_date || inv.invoice_date).slice(0, 10),
        owed: r2(lineTotal(li) * factor - (Number(li.amount_paid) || 0)),
      };
    });
    if (items.some((li) => lineTotal(li) < 0)) {
      lines = [{ ...base, key: inv.id, label: inv.title || 'Invoice', period_id: null, month: inv.invoice_date.slice(0, 10), due_date: (inv.due_date || inv.invoice_date).slice(0, 10), owed: balance }];
    }
    lines = lines.filter((l) => l.owed > 0.009);
    if (!lines.length) continue;
    // Rounding from a discount or tax: the last line carries the odd cent.
    const last = lines[lines.length - 1];
    last.owed = r2(last.owed + balance - lines.reduce((s, l) => s + l.owed, 0));
    for (const l of lines) if (l.period_id) invoiced.add(l.period_id);
    out.push(lines);
  }
  for (const p of open.values()) {
    const owed = r2(p.amount - (p.amount_paid || 0));
    if (invoiced.has(p.id) || owed <= 0.009) continue;
    out.push([{ key: p.id, label: p.contract_type || 'Services', month: (p.payment_month || p.due_date).slice(0, 10), due_date: p.due_date.slice(0, 10), invoice_id: null, invoice_number: null, period_id: p.id, owed }]);
  }
  return out;
}

/** What `amount` pays, oldest first. `left` is money no open bill needs. */
export function planReceipt(periods: Payment[], invoices: Invoice[], amount: number): { lines: ReceiptLine[]; left: number } {
  const qs = queues(periods, invoices);
  let left = r2(Math.max(0, amount || 0));
  const lines: ReceiptLine[] = [];
  while (qs.length) {
    let best = 0;
    for (let i = 1; i < qs.length; i++) {
      const a = qs[i][0], b = qs[best][0];
      if (a.due_date < b.due_date || (a.due_date === b.due_date && a.key < b.key)) best = i;
    }
    const line = qs[best].shift()!;
    if (!qs[best].length) qs.splice(best, 1);
    const pays = r2(Math.min(line.owed, left));
    left = r2(left - pays);
    lines.push({ ...line, pays });
  }
  return { lines, left };
}

/** Sent invoices with no contract month on them. They may repeat a month that is already owed, so they are never paid automatically. */
export const unlinkedInvoices = (invoices: Invoice[]) =>
  invoices.filter((i) => i.doc_type === 'invoice' && ['sent', 'partial'].includes(i.status) && i.total - i.amount_paid > 0.009 && !(i.line_items ?? []).some((li) => li.payment_id));

/** Compared by the server, so a payment is never recorded differently from what was shown. */
export const receiptKey = (lines: ReceiptLine[]) => lines.filter((l) => l.pays > 0).map((l) => `${l.key}=${l.pays}`).join('|');
