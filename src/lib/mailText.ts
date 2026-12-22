// Email texts used by both the app (drafts to edit) and the Worker (automatic emails). Keep this file free of browser code.
import { fmtDate, fmtMonth, money } from './format';

export type MailboxId = 'accounts' | 'services';

export interface DueRow {
  contract_type?: string | null;
  payment_month?: string | null;
  due_date: string;
  amount: number;
  amount_paid?: number | null;
}
export interface PayLink {
  name: string;
  amount?: number | null;
  currency?: string | null;
  url?: string | null;
  custom_url?: string | null;
}
export interface MailParts {
  name: string;
  /** The client's own first line, e.g. "Dear Ms Perera," */
  greeting?: string | null;
  links?: PayLink[];
  bank?: string;
  signature?: string;
}

const hello = (p: MailParts) => p.greeting?.trim() || `Dear ${p.name},`;
const left = (r: DueRow) => Math.max(0, r.amount - (r.amount_paid || 0));
export const dueTotal = (rows: DueRow[]) => rows.reduce((s, r) => s + left(r), 0);
const line = (r: DueRow) => `• ${r.contract_type || 'Services'}, ${fmtMonth(r.payment_month || r.due_date)}: ${money(left(r))} (due ${fmtDate(r.due_date.slice(0, 10))})`;
const end = (signature?: string) => ['', signature || 'Best regards,\nZenthoz Technologies'];

function howToPay({ links, bank }: MailParts) {
  const out: string[] = [];
  const usable = (links ?? []).filter((l) => l.custom_url || l.url);
  if (usable.length) {
    out.push('', 'Pay online by card:');
    // A client's own link can have its own price, so the plan's amount is only shown for the plan's link.
    for (const l of usable) out.push(`${l.name}${!l.custom_url && l.amount ? ` (${money(l.amount, l.currency || 'LKR')})` : ''}: ${l.custom_url || l.url}`);
  }
  if (bank) out.push('', usable.length ? 'Or by bank transfer:' : 'Bank transfer:', bank);
  return out;
}

/** Reminder for payments that are late, due today or coming up. */
export function paymentReminderEmail(rows: DueRow[], today: string, p: MailParts) {
  const sorted = [...rows].sort((a, b) => a.due_date.localeCompare(b.due_date));
  const late = sorted.filter((r) => r.due_date.slice(0, 10) < today);
  const total = money(dueTotal(sorted));
  const first = sorted[0]?.due_date.slice(0, 10);
  const subject = late.length ? `Payment reminder: ${total}` : first === today ? `Payment due today: ${total}` : `Upcoming payment: ${total}, due ${fmtDate(first)}`;
  const intro = late.length
    ? 'This is a friendly reminder about the following payments:'
    : first === today
      ? 'This is a friendly reminder that the following is due today:'
      : 'This is a friendly note about your upcoming payment:';
  return {
    subject,
    body: [
      hello(p), '', intro, '', ...sorted.map(line), '', `Total: ${total}`, ...howToPay(p), '',
      'If you have already paid, please reply with the payment slip and ignore this reminder.', ...end(p.signature),
    ].join('\n'),
  };
}

/** Everything due up to the end of the month, sent once a month. */
export function monthlySummaryEmail(rows: DueRow[], today: string, p: MailParts) {
  const month = fmtMonth(today);
  const sorted = [...rows].sort((a, b) => a.due_date.localeCompare(b.due_date));
  const earlier = sorted.filter((r) => (r.payment_month || r.due_date).slice(0, 7) < today.slice(0, 7));
  const current = sorted.filter((r) => !earlier.includes(r));
  const total = money(dueTotal(rows));
  return {
    subject: `Your account summary for ${month}: ${total}`,
    body: [
      hello(p), '', `Here is your account summary for ${month}.`,
      ...(current.length ? ['', 'This month:', ...current.map(line)] : []),
      ...(earlier.length ? ['', 'Still open from earlier months:', ...earlier.map(line)] : []),
      '', `Total to pay: ${total}`, ...howToPay(p), '',
      'Please reply with the payment slip once you have paid. If something looks wrong, just let us know.', ...end(p.signature),
    ].join('\n'),
  };
}

export function paymentLinkEmail(p: MailParts) {
  return { subject: 'Payment details from Zenthoz Technologies', body: [hello(p), '', 'Here are our payment details.', ...howToPay(p), '', 'Please reply with the payment slip once you have paid.', ...end(p.signature)].join('\n') };
}

export function receiptEmail(rows: { amount: number; currency?: string | null; paid_date: string; invoice_number?: string | null; covers?: { label: string; month: string; pays: number; owed: number }[] }[], p: MailParts) {
  const one = rows.length === 1 ? rows[0] : null;
  return {
    subject: one ? `Payment received: ${money(one.amount, one.currency || 'LKR')}` : 'Payments received',
    body: [
      hello(p), '', 'Thank you. We have received your payment:', '',
      ...rows.flatMap((r) => [
        `• ${money(r.amount, r.currency || 'LKR')} on ${fmtDate(r.paid_date.slice(0, 10))}${r.invoice_number ? ` for invoice ${r.invoice_number}` : ''}`,
        ...(r.covers?.length ? ['It was used for:', ...r.covers.map((c) => `   ${c.label}, ${fmtMonth(c.month)}: ${money(c.pays)}${c.pays + 0.009 < c.owed ? ` (${money(c.owed - c.pays)} still to pay)` : ''}`)] : []),
      ]),
      ...end(p.signature),
    ].join('\n'),
  };
}

export interface ContractInfo {
  contract_type: string;
  contract_date: string;
  expiry_date?: string | null;
  is_ongoing?: number;
  payment_amount?: number | null;
  billing_frequency?: string | null;
  contract_file_url?: string | null;
}
const PER: Record<string, string> = { monthly: ' per month', quarterly: ' per quarter', yearly: ' per year', one_time: ' (one-time)' };

export function contractEmail(contracts: ContractInfo[], p: MailParts) {
  const blocks = contracts.flatMap((c) => [
    '', c.contract_type, `Start date: ${fmtDate(c.contract_date)}`,
    ...(c.is_ongoing ? ['Term: ongoing'] : c.expiry_date ? [`End date: ${fmtDate(c.expiry_date)}`] : []),
    ...(c.payment_amount ? [`Fee: ${money(c.payment_amount)}${PER[c.billing_frequency || ''] ?? ''}`] : []),
    // Files imported from V1 are storage paths, not links a client could open
    ...(/^https?:\/\//i.test(c.contract_file_url || '') ? [`Contract: ${c.contract_file_url}`] : []),
  ]);
  return {
    subject: contracts.length === 1 ? `Your contract with Zenthoz Technologies: ${contracts[0].contract_type}` : 'Your contracts with Zenthoz Technologies',
    body: [hello(p), '', contracts.length === 1 ? 'Here are the details of your contract with us.' : 'Here are the details of your contracts with us.', ...blocks, '', 'If you have any questions, just reply to this email.', ...end(p.signature)].join('\n'),
  };
}

export function renewalEmail(c: ContractInfo, p: MailParts) {
  return {
    subject: `Your ${c.contract_type} contract ends on ${fmtDate(c.expiry_date)}`,
    body: [hello(p), '', `Your ${c.contract_type} contract with us ends on ${fmtDate(c.expiry_date)}.`, '', 'If you would like to continue, or change anything, just reply to this email and we will prepare the renewal.', ...end(p.signature)].join('\n'),
  };
}

// ───────────── Settings (settings.email) ─────────────
export interface Sender { from_email?: string; from_name?: string; reply_to?: string; signature?: string }
export interface AutoEmails {
  enabled: boolean;
  enabled_at?: string | null; // set by the server when switched on; payments recorded before it get no receipt
  before_due: { on: boolean; days: number };
  on_due: { on: boolean };
  overdue: { on: boolean; every: number };
  monthly: { on: boolean; day: number };
  receipt: { on: boolean };
  renewal: { on: boolean; days: number };
}
/** The accounts@ sender sits at the top level (as before); services@ is under `services`. */
export interface EmailSettings extends Sender { relay_url?: string; services?: Sender; auto?: Partial<AutoEmails> }

export const AUTO_DEFAULTS: AutoEmails = {
  enabled: false,
  before_due: { on: true, days: 3 },
  on_due: { on: true },
  overdue: { on: true, every: 7 },
  monthly: { on: true, day: 1 },
  receipt: { on: true },
  renewal: { on: true, days: 30 },
};
export const autoSettings = (e?: EmailSettings): AutoEmails => ({ ...AUTO_DEFAULTS, ...(e?.auto ?? {}) });

export function senderOf(e: EmailSettings | undefined, box: MailboxId): Required<Sender> {
  const s: Sender = (box === 'accounts' ? e : e?.services) ?? {};
  const email = s.from_email || `${box}@zenthoz.com`;
  return {
    from_email: email,
    from_name: s.from_name || 'Zenthoz Technologies',
    reply_to: s.reply_to || email,
    signature: s.signature ?? (box === 'accounts' ? 'Best regards,\nAccounts Team\nZenthoz Technologies\nwww.zenthoz.com' : 'Best regards,\nZenthoz Technologies\nwww.zenthoz.com'),
  };
}
