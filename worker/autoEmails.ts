// Automatic emails to clients: payment reminders, a monthly summary, receipts and contract renewals.
// Off until an admin switches them on in Settings → Email. Runs each morning (see `scheduled` in index.ts).
import type { Env } from './env';
import { monthEnd, now, today } from './env';
import { addDays, bankText, COLLECTABLE, setting } from './billing';
import type { ReceiptLine } from '../src/lib/receive';
import { mailSettings, sendEmail, UnsureError } from './email';
import { autoSettings, monthlySummaryEmail, paymentReminderEmail, receiptEmail, renewalEmail, senderOf, type ContractInfo, type DueRow, type EmailSettings, type MailboxId, type PayLink } from '../src/lib/mailText';

const PER_RUN = 8; // keeps one run within Cloudflare's limits; the next run picks up the rest

export interface PlannedEmail {
  keys: string[];
  client_id: string;
  client: string;
  to: string;
  cc?: string;
  mailbox: MailboxId;
  reason: string;
  subject: string;
  body: string;
}

/** The emails that would go out now. Nothing is sent or saved. */
export async function planAutoEmails(env: Env, email: EmailSettings) {
  const auto = autoSettings(email);
  const day = today();
  const soonEnd = auto.before_due.on ? addDays(day, auto.before_due.days) : day;
  const until = [soonEnd, monthEnd()].sort().pop()!;
  const receiptsFrom = [auto.enabled_at ?? now(), `${addDays(day, -3)}T00:00:00Z`].sort().pop()!;
  const [bank, clients, dues, links, contracts, receipts, lumps, logged] = await Promise.all([
    setting<Record<string, string>>(env, 'bank'),
    env.DB.prepare(`SELECT id, client_name, business_name, COALESCE(NULLIF(email_to,''), email) AS email, email_cc, email_greeting FROM clients WHERE client_status = 'active' AND auto_emails = 1 ORDER BY client_name`).all<{ id: string; client_name: string; business_name: string | null; email: string | null; email_cc: string | null; email_greeting: string | null }>(),
    env.DB.prepare(
      `SELECT p.id, p.amount, p.amount_paid, p.due_date, p.payment_month, c.contract_type, c.client_id
       FROM payments p JOIN contracts c ON c.id = p.contract_id JOIN clients cl ON cl.id = c.client_id
       WHERE ${COLLECTABLE} AND p.amount > COALESCE(p.amount_paid,0) AND substr(p.due_date,1,10) <= ? ORDER BY p.due_date`,
    ).bind(until).all<DueRow & { id: string; client_id: string }>(),
    env.DB.prepare(
      `SELECT csl.client_id, csl.custom_url, sl.name, sl.amount, sl.currency, sl.url FROM client_stripe_links csl JOIN stripe_links sl ON sl.id = csl.stripe_link_id ORDER BY sl.sort_order`,
    ).all<PayLink & { client_id: string }>(),
    env.DB.prepare(
      `SELECT * FROM contracts WHERE is_active = 1 AND COALESCE(is_ongoing,0) = 0 AND COALESCE(billing_frequency,'') NOT IN ('','one_time') AND substr(expiry_date,1,10) BETWEEN ? AND ?`,
    ).bind(day, addDays(day, auto.renewal.days)).all<ContractInfo & { id: string; client_id: string }>(),
    env.DB.prepare(
      `SELECT ip.id, ip.amount, ip.paid_date, i.invoice_number, i.currency, COALESCE(ip.client_id, i.client_id) AS client_id
       FROM invoice_payments ip JOIN invoices i ON i.id = ip.invoice_id WHERE ip.created_at >= ? AND ip.receipt_id IS NULL ORDER BY ip.paid_date`,
    ).bind(receiptsFrom).all<{ id: string; amount: number; paid_date: string; invoice_number: string | null; currency: string; client_id: string }>(),
    env.DB.prepare('SELECT id, client_id, amount, paid_date, breakdown FROM client_receipts WHERE created_at >= ? ORDER BY paid_date').bind(receiptsFrom).all<{ id: string; client_id: string; amount: number; paid_date: string; breakdown: string }>(),
    env.DB.prepare('SELECT key FROM email_auto_log WHERE created_at >= ?').bind(`${addDays(day, -400)}`).all<{ key: string }>(),
  ]);
  const done = new Set(logged.results.map((r) => r.key));
  const received: (Parameters<typeof receiptEmail>[0][number] & { id: string; client_id: string })[] = [
    ...receipts.results,
    ...lumps.results.map((r) => ({ ...r, covers: JSON.parse(r.breakdown) as ReceiptLine[] })),
  ];
  const emails: PlannedEmail[] = [];
  const missing: string[] = [];

  for (const cl of clients.results) {
    const mine = <T extends { client_id: string }>(rows: T[]) => rows.filter((r) => r.client_id === cl.id);
    const label = cl.business_name || cl.client_name;
    const parts = (box: MailboxId) => ({ name: cl.client_name, greeting: cl.email_greeting, links: mine(links.results), bank: bankText(bank), signature: senderOf(email, box).signature });
    const planned: Omit<PlannedEmail, 'client_id' | 'client' | 'to'>[] = [];

    // ── Payments: at most one email per client per day ──
    const rows = mine(dues.results).map((r) => ({ ...r, day: r.due_date.slice(0, 10) }));
    const late = rows.filter((r) => r.day < day);
    const due = auto.on_due.on ? rows.filter((r) => r.day === day) : [];
    const soon = rows.filter((r) => r.day > day && r.day <= soonEnd);
    const soonKeys = soon.map((r) => `soon:${r.id}:${r.day}`);
    const dueKeys = due.map((r) => `due:${r.id}:${r.day}`);
    const lateKey = `late:${cl.id}:${day}`;
    const lastLate = [...done].filter((k) => k.startsWith(`late:${cl.id}:`)).sort().pop()?.slice(-10);
    const lateNow = auto.overdue.on && late.length > 0 && (!lastLate || addDays(lastLate, auto.overdue.every) <= day);
    const month = rows.filter((r) => r.day <= monthEnd());
    const monthKey = `month:${cl.id}:${day.slice(0, 7)}`;
    const dayOfMonth = Number(day.slice(8, 10));
    // Two spare days, in case a run fails on the chosen day
    const monthNow = auto.monthly.on && month.length > 0 && dayOfMonth >= auto.monthly.day && dayOfMonth <= auto.monthly.day + 2 && !done.has(monthKey);
    const covered = [...soonKeys, ...dueKeys, ...(late.length ? [lateKey] : [])];
    if (monthNow) {
      planned.push({ keys: [monthKey, ...covered], mailbox: 'accounts', reason: 'Monthly summary', ...monthlySummaryEmail(month, day, parts('accounts')) });
    } else if (lateNow || [...soonKeys, ...dueKeys].some((k) => !done.has(k))) {
      const reason = lateNow ? 'Overdue' : dueKeys.some((k) => !done.has(k)) ? 'Due today' : 'Due soon';
      planned.push({ keys: covered.filter((k) => !done.has(k)), mailbox: 'accounts', reason, ...paymentReminderEmail([...late, ...due, ...soon], day, parts('accounts')) });
    }

    const paid = auto.receipt.on ? mine(received).filter((r) => !done.has(`paid:${r.id}`)) : [];
    if (paid.length) planned.push({ keys: paid.map((r) => `paid:${r.id}`), mailbox: 'accounts', reason: 'Payment received', ...receiptEmail(paid, parts('accounts')) });

    if (auto.renewal.on)
      for (const k of mine(contracts.results)) {
        const key = `renew:${k.id}:${k.expiry_date!.slice(0, 10)}`;
        if (!done.has(key)) planned.push({ keys: [key], mailbox: 'services', reason: 'Contract ending', ...renewalEmail(k, parts('services')) });
      }

    if (!planned.length) continue;
    if (!cl.email?.trim()) missing.push(label);
    else emails.push(...planned.map((p) => ({ ...p, client_id: cl.id, client: label, to: cl.email!.trim(), cc: cl.email_cc?.trim() || undefined })));
  }
  return { emails, missing };
}

export async function runAutoEmails(env: Env) {
  const cfg = await mailSettings(env);
  if (!autoSettings(cfg.email).enabled || !cfg.email.relay_url) return { skipped: 'off' };
  const { emails } = await planAutoEmails(env, cfg.email);
  let sent = 0, failed = 0;
  for (const m of emails.slice(0, PER_RUN)) {
    // Claim it first, so two runs can never send the same email.
    const claim = await env.DB.batch(m.keys.map((k) => env.DB.prepare('INSERT OR IGNORE INTO email_auto_log (key, client_id, created_at) VALUES (?, ?, ?)').bind(k, m.client_id, now())));
    const claimed = m.keys.filter((_, i) => claim[i].meta.changes > 0);
    if (!claimed.length) continue;
    try {
      await sendEmail(env, 'Automatic', { mailbox: m.mailbox, to: m.to, cc: m.cc, subject: m.subject, text: m.body, client_id: m.client_id }, cfg);
      sent++;
    } catch (e) {
      failed++;
      // Definitely not sent: release it for the next run. If unsure, leave it, so the client never gets it twice.
      if (!(e instanceof UnsureError)) await env.DB.batch(claimed.map((k) => env.DB.prepare('DELETE FROM email_auto_log WHERE key = ?').bind(k)));
    }
  }
  return { sent, failed, waiting: Math.max(0, emails.length - PER_RUN) };
}

/** Clean up what the settings page sends: sensible numbers, and the moment automatic emails were switched on. */
export function cleanEmailSettings(value: EmailSettings, before: EmailSettings): EmailSettings {
  const a = autoSettings(value);
  const int = (n: unknown, min: number, max: number, fallback: number) => (Number.isFinite(Number(n)) && Number(n) > 0 ? Math.min(max, Math.max(min, Math.round(Number(n)))) : fallback);
  const was = autoSettings(before);
  return {
    ...value,
    auto: {
      ...a,
      enabled_at: a.enabled ? (was.enabled && was.enabled_at) || now() : null,
      before_due: { on: !!a.before_due.on, days: int(a.before_due.days, 1, 30, 3) },
      overdue: { on: !!a.overdue.on, every: int(a.overdue.every, 1, 60, 7) },
      monthly: { on: !!a.monthly.on, day: int(a.monthly.day, 1, 28, 1) },
      renewal: { on: !!a.renewal.on, days: int(a.renewal.days, 1, 120, 30) },
    },
  };
}
