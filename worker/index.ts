import { Hono } from 'hono';
import type { AppEnv } from './env';
import { HttpError, now, monthEnd, today, uid } from './env';
import { createSession, destroySession, hashPassword, login, sessionUser, validatePassword, verifyPassword } from './auth';
import { TABLES, deleteRow, getRow, insertRow, listRows, updateRow, decodeRow } from './crud';
import {
  createBalanceInvoice,
  createInvoice,
  deleteInvoice,
  deleteInvoicePayment,
  ensurePeriod,
  generateDues,
  markPeriodPaid,
  prepareMonthlyInvoices,
  recordPayment,
  runMonthlyBilling,
  saveInvoice,
  syncPaymentRows,
  CLIENT_TYPE,
  COLLECTABLE,
  OUT_OF_TERM,
} from './billing';
import { checkRelayUrl, email, mailSettings } from './email';
import { cleanEmailSettings, planAutoEmails, runAutoEmails } from './autoEmails';
import { usage } from './usage';
import { drive } from './drive';
import { alerts } from './alerts';
import { marketing, publicMedia, publishDue, syncPosts } from './marketing';
import { ai } from './ai';
import { demos } from './demos';
import { checkLogo, logoFromSite } from './logo';
import { receivePayment, undoReceipt } from './receipts';

const app = new Hono<AppEnv>().basePath('/api');

app.onError((err, c) => {
  if (err instanceof HttpError) return c.json({ error: err.message }, err.status as 400);
  console.error(err);
  return c.json({ error: err instanceof Error ? err.message : 'Server error' }, 500);
});

app.get('/health', (c) => c.json({ ok: true, time: now() }));

// ───────────── Auth ─────────────
app.post('/auth/login', async (c) => {
  const { email, password } = await c.req.json<{ email?: string; password?: string }>();
  if (!email || !password) throw new HttpError(400, 'Email and password are required');
  const userId = await login(c.env, email, password);
  if (!userId) throw new HttpError(401, 'Wrong email or password');
  await createSession(c, userId);
  const user = await c.env.DB.prepare('SELECT id, email, name, role FROM users WHERE id = ?').bind(userId).first();
  return c.json({ user });
});

app.post('/auth/logout', async (c) => {
  await destroySession(c);
  return c.json({ ok: true });
});

app.route('/media', publicMedia);

// Everything below needs a signed-in user.
app.use('*', async (c, next) => {
  const user = await sessionUser(c);
  if (!user) return c.json({ error: 'Not signed in' }, 401);
  c.set('user', user);
  await next();
});

app.get('/auth/me', (c) => c.json({ user: c.get('user'), crm_url: c.env.CRM_URL }));

app.patch('/auth/me', async (c) => {
  const me = c.get('user');
  const body = await c.req.json<{ name?: string; email?: string; current_password?: string; new_password?: string }>();
  const row = await c.env.DB.prepare('SELECT password_hash FROM users WHERE id = ?').bind(me.id).first<{ password_hash: string }>();
  const changingSecret = (body.email && body.email.trim().toLowerCase() !== me.email.toLowerCase()) || body.new_password;
  if (changingSecret) {
    if (!body.current_password || !row || !(await verifyPassword(body.current_password, row.password_hash)))
      throw new HttpError(400, 'Your current password is incorrect');
  }
  const sets: string[] = [];
  const binds: unknown[] = [];
  if (body.name?.trim()) sets.push('name = ?'), binds.push(body.name.trim());
  if (body.email?.trim()) {
    const email = body.email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Enter a valid email');
    const taken = await c.env.DB.prepare('SELECT id FROM users WHERE email = ? AND id != ?').bind(email, me.id).first();
    if (taken) throw new HttpError(400, 'That email is already used by another login');
    sets.push('email = ?'), binds.push(email);
  }
  if (body.new_password) sets.push('password_hash = ?'), binds.push(await hashPassword(validatePassword(body.new_password)));
  if (sets.length) {
    sets.push('updated_at = ?'), binds.push(now());
    await c.env.DB.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).bind(...binds, me.id).run();
  }
  const user = await c.env.DB.prepare('SELECT id, email, name, role FROM users WHERE id = ?').bind(me.id).first();
  return c.json({ user });
});

app.get('/alerts', async (c) => c.json(await alerts(c.env)));
app.route('/drive', drive);

// ───────────── Admin logins ─────────────
app.get('/users', async (c) => {
  const res = await c.env.DB.prepare('SELECT id, email, name, role, is_active, last_login_at, created_at FROM users ORDER BY created_at').all();
  return c.json(res.results);
});

app.post('/users', async (c) => {
  const b = await c.req.json<{ name?: string; email?: string; password?: string }>();
  if (!b.name?.trim() || !b.email?.trim()) throw new HttpError(400, 'Name and email are required');
  const email = b.email.trim().toLowerCase();
  if (await c.env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first()) throw new HttpError(400, 'A login with this email already exists');
  const id = uid('usr_');
  await c.env.DB.prepare('INSERT INTO users (id, email, name, password_hash, role) VALUES (?, ?, ?, ?, ?)')
    .bind(id, email, b.name.trim(), await hashPassword(validatePassword(b.password)), 'admin')
    .run();
  return c.json({ id });
});

app.patch('/users/:id', async (c) => {
  const id = c.req.param('id');
  const b = await c.req.json<{ name?: string; email?: string; password?: string; is_active?: boolean }>();
  const sets: string[] = [];
  const binds: unknown[] = [];
  if (b.name?.trim()) sets.push('name = ?'), binds.push(b.name.trim());
  if (b.email?.trim()) {
    const email = b.email.trim().toLowerCase();
    const taken = await c.env.DB.prepare('SELECT id FROM users WHERE email = ? AND id != ?').bind(email, id).first();
    if (taken) throw new HttpError(400, 'That email is already used by another login');
    sets.push('email = ?'), binds.push(email);
  }
  if (b.password) sets.push('password_hash = ?'), binds.push(await hashPassword(validatePassword(b.password)));
  if (typeof b.is_active === 'boolean') {
    if (!b.is_active && id === c.get('user').id) throw new HttpError(400, "You can't disable your own login");
    sets.push('is_active = ?'), binds.push(b.is_active ? 1 : 0);
  }
  if (sets.length) {
    sets.push('updated_at = ?'), binds.push(now());
    await c.env.DB.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).bind(...binds, id).run();
    if (b.password || b.is_active === false) await c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id).run();
  }
  return c.json({ ok: true });
});

app.delete('/users/:id', async (c) => {
  const id = c.req.param('id');
  if (id === c.get('user').id) throw new HttpError(400, "You can't delete your own login");
  const count = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM users WHERE is_active = 1 AND id != ?').bind(id).first<{ n: number }>();
  if (!count?.n) throw new HttpError(400, 'At least one active admin is required');
  await c.env.DB.prepare('DELETE FROM users WHERE id = ?').bind(id).run();
  return c.json({ ok: true });
});

// ───────────── Settings ─────────────
app.get('/settings', async (c) => {
  const res = await c.env.DB.prepare('SELECT key, value FROM settings').all<{ key: string; value: string }>();
  const out: Record<string, unknown> = {};
  for (const r of res.results) out[r.key] = JSON.parse(r.value);
  return c.json(out);
});

app.put('/settings/:key', async (c) => {
  const key = c.req.param('key');
  if (!['branding', 'bank', 'invoice', 'email', 'dashboard'].includes(key)) throw new HttpError(404, 'Unknown setting');
  let value = await c.req.json();
  if (key === 'email') {
    if (value.relay_url) value.relay_url = checkRelayUrl(value.relay_url);
    value = cleanEmailSettings(value, (await mailSettings(c.env)).email);
  }
  await c.env.DB.prepare(
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  )
    .bind(key, JSON.stringify(value), now())
    .run();
  return c.json(value);
});

// ───────────── Dashboard ─────────────
app.get('/dashboard', async (c) => {
  const db = c.env.DB;
  const t = today();
  const monthStart = t.slice(0, 7) + '-01';
  const in14 = new Date(Date.now() + 14 * 86400_000).toISOString().slice(0, 10);
  const in7 = new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10);
  const in30 = new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10);
  const weekAgo = new Date(Date.now() - 7 * 86400_000).toISOString().slice(0, 10);
  const [clients, outstanding, due, upcoming, ledgerAll, ledgerMonth, tasks, posts, received, drafts, contractReminders, bills] = await db.batch([
    db.prepare(`SELECT client_status, type AS client_type, COUNT(*) AS n FROM (SELECT cl.client_status, ${CLIENT_TYPE} AS type FROM clients cl) GROUP BY client_status, type`).bind(t),
    db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(total - amount_paid),0) AS amount FROM invoices WHERE doc_type='invoice' AND status IN ('draft','sent','partial')`),
    db.prepare(`SELECT p.id, p.amount, p.amount_paid, p.due_date, p.payment_month, p.status, p.invoice_id, c.contract_type, cl.id AS client_id, cl.client_name, cl.business_name, cl.phone_whatsapp, cl.phone_number, cl.email
                FROM payments p JOIN contracts c ON c.id = p.contract_id JOIN clients cl ON cl.id = c.client_id
                WHERE ${COLLECTABLE} AND p.due_date <= ? ORDER BY p.due_date LIMIT 500`).bind(monthEnd()),
    db.prepare(`SELECT p.id, p.amount, p.amount_paid, p.due_date, p.payment_month, p.status, p.invoice_id, c.contract_type, cl.id AS client_id, cl.client_name, cl.business_name, cl.phone_whatsapp, cl.phone_number, cl.email
                FROM payments p JOIN contracts c ON c.id = p.contract_id JOIN clients cl ON cl.id = c.client_id
                WHERE ${COLLECTABLE} AND p.due_date > ? AND p.due_date <= ? ORDER BY p.due_date LIMIT 50`).bind(monthEnd(), in30),
    db.prepare(`SELECT entry_date, income, expense, is_bbf FROM company_ledger
                WHERE entry_date >= COALESCE((SELECT entry_date FROM company_ledger WHERE is_bbf = 1 ORDER BY entry_date DESC LIMIT 1), '')
                ORDER BY entry_date, is_bbf DESC, created_at`),
    db.prepare(`SELECT COALESCE(SUM(CASE WHEN is_bbf=0 THEN income ELSE 0 END),0) AS income, COALESCE(SUM(expense),0) AS expense FROM company_ledger WHERE entry_date >= ?`).bind(monthStart),
    db.prepare(`SELECT t.*, cl.client_name FROM tasks t LEFT JOIN clients cl ON cl.id = t.client_id WHERE t.is_completed = 0 AND (t.due_date IS NULL OR t.due_date <= ?) ORDER BY t.due_date IS NULL, t.due_date LIMIT 10`).bind(in7),
    db.prepare(`SELECT p.*, cl.client_name, cl.business_name FROM client_post_dates p JOIN clients cl ON cl.id = p.client_id WHERE cl.client_status = 'active' AND p.post_date BETWEEN ? AND ? ORDER BY p.post_date LIMIT 10`).bind(t, in7),
    db.prepare(`SELECT ip.*, i.invoice_number, cl.client_name, cl.business_name FROM invoice_payments ip JOIN invoices i ON i.id = ip.invoice_id LEFT JOIN clients cl ON cl.id = ip.client_id ORDER BY ip.paid_date DESC, ip.created_at DESC LIMIT 6`),
    // Reminders: invoices prepared but not sent yet, contract reminder dates, company bills coming due
    db.prepare(`SELECT i.id, i.invoice_number, i.title, i.total, i.due_date, i.created_by, cl.client_name, cl.business_name FROM invoices i LEFT JOIN clients cl ON cl.id = i.client_id
                WHERE i.doc_type = 'invoice' AND i.status = 'draft' ORDER BY i.invoice_date DESC LIMIT 10`),
    db.prepare(`SELECT c.id, c.contract_type, c.reminder_date, c.notes, cl.id AS client_id, cl.client_name, cl.business_name FROM contracts c JOIN clients cl ON cl.id = c.client_id
                WHERE cl.client_status = 'active' AND c.reminder_date IS NOT NULL AND c.reminder_date BETWEEN ? AND ? ORDER BY c.reminder_date LIMIT 10`).bind(weekAgo, in14),
    db.prepare(`SELECT id, name, amount, currency, due_date, frequency, category FROM company_expenses WHERE is_paid = 0 AND due_date IS NOT NULL AND due_date <= ? ORDER BY due_date LIMIT 10`).bind(in30),
  ]);
  let balance = 0;
  for (const r of ledgerAll.results as { income: number; expense: number; is_bbf: number }[]) {
    balance = r.is_bbf ? Number(r.income) : balance + Number(r.income) - Number(r.expense);
  }
  return c.json({
    clients: clients.results,
    outstanding: outstanding.results[0],
    due: due.results,
    upcoming: upcoming.results,
    ledger: { balance, ...(ledgerMonth.results[0] as object) },
    tasks: tasks.results,
    posts: posts.results,
    received: received.results,
    drafts: drafts.results,
    reminders: contractReminders.results,
    bills: bills.results,
  });
});

// ───────────── Client overview (one round trip for the client page) ─────────────
app.get('/clients/:id/overview', async (c) => {
  const id = c.req.param('id');
  const db = c.env.DB;
  const row = await getRow<{ id: string }>(c.env, 'clients', id);
  if (!row) throw new HttpError(404, 'Client not found');
  const [client] = await withClientType(c.env, [row]);
  const [biz, contracts, payments, invoices, tasks, notes, resources, posts, links, messages, invPayments, receipts] = await db.batch([
    db.prepare('SELECT * FROM client_businesses WHERE client_id = ? ORDER BY business_name').bind(id),
    db.prepare('SELECT * FROM contracts WHERE client_id = ? ORDER BY is_active DESC, contract_date DESC').bind(id),
    db.prepare(`SELECT p.*, c.contract_type, ${OUT_OF_TERM} AS out_of_term FROM payments p JOIN contracts c ON c.id = p.contract_id WHERE c.client_id = ? ORDER BY COALESCE(p.payment_month, p.due_date) DESC`).bind(id),
    db.prepare(`SELECT * FROM invoices WHERE client_id = ? ORDER BY invoice_date DESC, created_at DESC`).bind(id),
    db.prepare('SELECT * FROM tasks WHERE client_id = ? ORDER BY is_completed, due_date IS NULL, due_date').bind(id),
    db.prepare('SELECT * FROM client_notes WHERE client_id = ? ORDER BY updated_at DESC').bind(id),
    db.prepare('SELECT * FROM client_resources WHERE client_id = ? ORDER BY category, title').bind(id),
    db.prepare('SELECT * FROM client_post_dates WHERE client_id = ? ORDER BY post_date DESC LIMIT 60').bind(id),
    db.prepare(`SELECT csl.id AS assignment_id, csl.custom_url, csl.notes AS assignment_notes, sl.* FROM client_stripe_links csl JOIN stripe_links sl ON sl.id = csl.stripe_link_id WHERE csl.client_id = ? ORDER BY sl.sort_order`).bind(id),
    db.prepare('SELECT * FROM message_log WHERE client_id = ? ORDER BY created_at DESC LIMIT 30').bind(id),
    db.prepare('SELECT * FROM invoice_payments WHERE client_id = ? ORDER BY paid_date DESC').bind(id),
    db.prepare('SELECT * FROM client_receipts WHERE client_id = ? ORDER BY paid_date DESC, created_at DESC').bind(id),
  ]);
  return c.json({
    client,
    businesses: biz.results,
    contracts: contracts.results.map((r) => decodeRow('contracts', r as Record<string, unknown>)),
    payments: payments.results,
    invoices: invoices.results.map((r) => decodeRow('invoices', r as Record<string, unknown>)),
    tasks: tasks.results,
    notes: notes.results,
    resources: resources.results,
    posts: posts.results,
    stripe_links: links.results,
    messages: messages.results,
    invoice_payments: invPayments.results,
    receipts: receipts.results.map((r) => decodeRow('client_receipts', r as Record<string, unknown>)),
  });
});

// One amount from a client, spread over their open bills oldest first.
app.post('/clients/:id/receive', async (c) => c.json(await receivePayment(c.env, c.get('user'), c.req.param('id'), await c.req.json())));
app.delete('/receipts/:id', async (c) => {
  await undoReceipt(c.env, c.req.param('id'));
  return c.json({ ok: true });
});
app.post('/logo-from-site', async (c) => c.json(await logoFromSite((await c.req.json<{ url?: string }>()).url ?? '')));

// ───────────── Receivables (contract billing periods) ─────────────
app.get('/receivables', async (c) => {
  const status = c.req.query('status');
  const where = status === 'open' ? `WHERE ${COLLECTABLE} AND p.due_date <= ?` : status ? `WHERE p.status = ?` : '';
  const stmt = c.env.DB.prepare(
    `SELECT p.*, c.contract_type, c.client_id, cl.client_name, cl.business_name, cl.phone_whatsapp, cl.phone_number, cl.email
     FROM payments p JOIN contracts c ON c.id = p.contract_id JOIN clients cl ON cl.id = c.client_id
     ${where} ORDER BY p.due_date DESC LIMIT 1000`,
  );
  const res = await (status === 'open' ? stmt.bind(monthEnd()) : status ? stmt.bind(status) : stmt).all();
  return c.json(res.results);
});

// Billing period of one service for one month (created if missing) — used by "New invoice".
app.post('/contracts/:id/period', async (c) => {
  const { month } = await c.req.json<{ month?: string }>();
  return c.json(await ensurePeriod(c.env, c.req.param('id'), month ?? ''));
});

app.post('/payments/generate', async (c) => {
  const { through_month } = await c.req.json<{ through_month?: string }>();
  const month = /^\d{4}-\d{2}$/.test(through_month ?? '') ? through_month! : today().slice(0, 7);
  const created = await generateDues(c.env, month);
  // Draft invoices for social-media style contracts ("Prepare invoice each month"), for the current month only.
  const invoices = month >= today().slice(0, 7) ? await prepareMonthlyInvoices(c.env, today().slice(0, 7)) : 0;
  return c.json({ created, invoices });
});

app.post('/payments/:id/mark-paid', async (c) => {
  return c.json(await markPeriodPaid(c.env, c.req.param('id'), await c.req.json()));
});

app.post('/payments/:id/reset', async (c) => {
  const id = c.req.param('id');
  await c.env.DB.prepare('UPDATE payments SET manual_paid = 0, is_free = 0, free_reason = NULL WHERE id = ?').bind(id).run();
  await syncPaymentRows(c.env, [id]);
  return c.json(await getRow(c.env, 'payments', id));
});

// ───────────── Invoices ─────────────
app.get('/invoices', async (c) => {
  const res = await c.env.DB.prepare(
    `SELECT i.*, cl.client_name AS c_client_name, cl.business_name AS c_business_name FROM invoices i
     LEFT JOIN clients cl ON cl.id = i.client_id ORDER BY i.invoice_date DESC, i.created_at DESC LIMIT 2000`,
  ).all<Record<string, unknown>>();
  return c.json(res.results.map((r) => decodeRow('invoices', r)));
});

app.get('/invoices/:id', async (c) => {
  const inv = await getRow(c.env, 'invoices', c.req.param('id'));
  if (!inv) throw new HttpError(404, 'Invoice not found');
  const pays = await c.env.DB.prepare('SELECT * FROM invoice_payments WHERE invoice_id = ? ORDER BY paid_date').bind(c.req.param('id')).all();
  const messages = await c.env.DB.prepare('SELECT * FROM message_log WHERE invoice_id = ? ORDER BY created_at DESC').bind(c.req.param('id')).all();
  return c.json({ invoice: inv, payments: pays.results, messages: messages.results });
});

app.post('/invoices', async (c) => c.json(await createInvoice(c.env, c.get('user'), await c.req.json())));
app.patch('/invoices/:id', async (c) => c.json(await saveInvoice(c.env, c.req.param('id'), await c.req.json())));
app.delete('/invoices/:id', async (c) => {
  await deleteInvoice(c.env, c.req.param('id'));
  return c.json({ ok: true });
});
app.post('/invoices/:id/payments', async (c) => c.json(await recordPayment(c.env, c.get('user'), c.req.param('id'), await c.req.json())));
app.post('/invoices/:id/balance', async (c) => c.json(await createBalanceInvoice(c.env, c.get('user'), c.req.param('id'))));
app.delete('/invoice-payments/:id', async (c) => {
  await deleteInvoicePayment(c.env, c.req.param('id'));
  return c.json({ ok: true });
});

// ───────────── Messaging ─────────────
// What automatic emails would send right now, using the settings on screen. Nothing is sent.
app.post('/email/auto/preview', async (c) => c.json(await planAutoEmails(c.env, cleanEmailSettings(await c.req.json(), {}))));
app.route('/email', email);
app.route('/usage', usage);
app.route('/ai', ai);
app.route('/demos', demos);
app.route('/marketing', marketing);

// ───────────── Generic table CRUD ─────────────
const guard = (table: string, write = false) => {
  const def = TABLES[table];
  if (!def) throw new HttpError(404, 'Unknown resource');
  if (write && def.readOnly) throw new HttpError(405, 'Read-only resource');
  if (write && table === 'invoices') throw new HttpError(405, 'Use /api/invoices');
};

/** Replace the stored client_type with the one worked out from the client's contracts. */
async function withClientType<T extends { id: string }>(env: AppEnv['Bindings'], rows: T[]) {
  const res = await env.DB.prepare(`SELECT cl.id, ${CLIENT_TYPE} AS type FROM clients cl`).bind(today()).all<{ id: string; type: string }>();
  const types = new Map(res.results.map((r) => [r.id, r.type]));
  return rows.map((r) => ({ ...r, client_type: types.get(r.id) }));
}

app.get('/t/:table', async (c) => {
  guard(c.req.param('table'));
  const rows = await listRows(c.env, c.req.param('table'), new URL(c.req.url).searchParams);
  return c.json(c.req.param('table') === 'clients' ? await withClientType(c.env, rows as { id: string }[]) : rows);
});
app.get('/t/:table/:id', async (c) => {
  guard(c.req.param('table'));
  const row = await getRow(c.env, c.req.param('table'), c.req.param('id'));
  if (!row) throw new HttpError(404, 'Not found');
  return c.json(row);
});
// Web development is a one-off project, never a monthly bill (only its Maintenance recurs).
const isOneOffService = (type: unknown) => typeof type === 'string' && /web\s*dev/i.test(type);
function normalize(table: string, body: Record<string, unknown>) {
  if (table === 'contracts' && isOneOffService(body.contract_type)) {
    Object.assign(body, { billing_frequency: 'one_time', is_ongoing: 0, auto_bill: 0, auto_invoice: 0 });
  }
  if (table === 'clients') checkLogo(body.logo_url);
  // The daily job marks unpaid months overdue. When a due date is edited, set it right away.
  if (table === 'payments' && typeof body.due_date === 'string' && ['pending', 'overdue'].includes(String(body.status))) {
    body.status = body.due_date.slice(0, 10) < today() ? 'overdue' : 'pending';
  }
  return body;
}

app.post('/t/:table', async (c) => {
  const table = c.req.param('table');
  guard(table, true);
  return c.json(await insertRow(c.env, table, normalize(table, await c.req.json())));
});
app.patch('/t/:table/:id', async (c) => {
  const table = c.req.param('table');
  guard(table, true);
  const id = c.req.param('id');
  const body = normalize(table, await c.req.json<Record<string, unknown>>());
  // Remember when a client is activated or deactivated: billing resumes from that month.
  if (table === 'clients') {
    delete body.status_changed_at;
    if (body.client_status) {
      const before = await getRow<{ client_status: string }>(c.env, 'clients', id);
      if (before && before.client_status !== body.client_status) body.status_changed_at = now();
    }
  }
  return c.json(await updateRow(c.env, table, id, body));
});
app.delete('/t/:table/:id', async (c) => {
  guard(c.req.param('table'), true);
  await deleteRow(c.env, c.req.param('table'), c.req.param('id'));
  return c.json({ ok: true });
});

app.all('*', (c) => c.json({ error: 'Not found' }, 404));

export default {
  fetch: app.fetch,
  // Daily (see "triggers" in wrangler.jsonc): create recurring dues and the new month's draft invoices.
  // Every 15 minutes: approved social posts that are due; each hour, new posts from the planner sheet.
  // At 03:30, 03:45 and 04:00 UTC: automatic emails, where the later runs pick up anything that failed or didn't fit.
  async scheduled(event, env, ctx) {
    if (event.cron !== '30 0 * * *') {
      const at = new Date(event.scheduledTime).toISOString().slice(11, 16);
      const job = (name: string, p: Promise<unknown>) => ctx.waitUntil(p.then((r) => r && console.log(name, r), (e) => console.error(`${name} failed`, e)));
      job('posts', publishDue(env, env.APP_URL));
      if (at.endsWith(':00')) job('planner sheet', syncPosts(env).catch((e) => { if (e?.status !== 409) throw e; }));
      if (['03:30', '03:45', '04:00'].includes(at)) job('automatic emails', runAutoEmails(env));
      return;
    }
    ctx.waitUntil(
      runMonthlyBilling(env).then(
        (r) => console.log('monthly billing', r),
        (e) => console.error('monthly billing failed', e),
      ),
    );
  },
} satisfies ExportedHandler<AppEnv['Bindings']>;
