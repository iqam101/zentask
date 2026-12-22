// Generic, whitelisted CRUD over D1 tables. Columns are read from the schema at runtime,
// so only real columns can be written or filtered on.
import type { Env } from './env';
import { HttpError, now, uid } from './env';

export const TABLES: Record<string, { prefix: string; order: string; json?: string[]; readOnly?: boolean }> = {
  clients: { prefix: 'cl_', order: 'client_name COLLATE NOCASE ASC' },
  client_businesses: { prefix: 'cb_', order: 'business_name ASC' },
  client_notes: { prefix: 'cn_', order: 'updated_at DESC' },
  client_resources: { prefix: 'cr_', order: 'category ASC, title ASC' },
  client_post_dates: { prefix: 'cp_', order: 'post_date ASC' },
  contracts: { prefix: 'ct_', order: 'contract_date DESC', json: ['business_ids'] },
  payments: { prefix: 'pm_', order: 'due_date DESC' },
  invoices: { prefix: 'inv_', order: 'invoice_date DESC, created_at DESC', json: ['client_snapshot', 'line_items', 'branding_override'] },
  invoice_payments: { prefix: 'ip_', order: 'paid_date DESC', readOnly: true },
  stripe_links: { prefix: 'sl_', order: 'sort_order ASC, name ASC' },
  client_stripe_links: { prefix: 'csl_', order: 'created_at ASC' },
  message_log: { prefix: 'msg_', order: 'created_at DESC' },
  company_ledger: { prefix: 'led_', order: 'entry_date ASC, is_bbf DESC, created_at ASC' },
  company_owner_loans: { prefix: 'ol_', order: 'month_start ASC, created_at ASC' },
  company_client_credits: { prefix: 'cc_', order: 'month_start ASC' },
  company_expenses: { prefix: 'ex_', order: 'due_date ASC' },
  employees: { prefix: 'em_', order: 'employee_name ASC' },
  employee_payments: { prefix: 'ep_', order: 'payment_date DESC' },
  employee_projects: { prefix: 'epj_', order: 'is_completed ASC, deadline ASC' },
  client_receipts: { prefix: 'rc_', order: 'paid_date DESC, created_at DESC', json: ['breakdown'], readOnly: true },
  plans: { prefix: 'pl_', order: 'created_at ASC', json: ['steps'] },
  tasks: { prefix: 'tk_', order: 'is_completed ASC, due_date IS NULL, due_date ASC, created_at DESC' },
  quotation_packages: { prefix: 'pk_', order: 'category ASC, name ASC', json: ['included_items'] },
  important_links: { prefix: 'lk_', order: 'category ASC, title ASC' },
  company_goals: { prefix: 'gl_', order: 'period_end ASC' },
  platform_reviews: { prefix: 'rv_', order: 'review_date DESC' },
  company_documents: { prefix: 'doc_', order: 'name ASC' },
  sticky_notepads: { prefix: 'np_', order: 'position ASC, created_at ASC' },
  sticky_notes: { prefix: 'sn_', order: 'completed ASC, position ASC, created_at ASC' },
};

const columnCache = new Map<string, Set<string>>();

export async function columns(env: Env, table: string) {
  let cols = columnCache.get(table);
  if (!cols) {
    const res = await env.DB.prepare(`PRAGMA table_info("${table}")`).all<{ name: string }>();
    cols = new Set(res.results.map((r) => r.name));
    columnCache.set(table, cols);
  }
  return cols;
}

export function tableDef(table: string) {
  const def = TABLES[table];
  if (!def) throw new HttpError(404, `Unknown table ${table}`);
  return def;
}

export function decodeRow<T = Record<string, unknown>>(table: string, row: Record<string, unknown> | null): T | null {
  if (!row) return null;
  const def = TABLES[table];
  for (const col of def?.json ?? []) {
    const v = row[col];
    if (typeof v === 'string') {
      try {
        row[col] = JSON.parse(v);
      } catch {
        /* leave as text */
      }
    }
  }
  return row as T;
}

function encodeValue(table: string, col: string, v: unknown) {
  if (v === undefined) return undefined;
  if (TABLES[table]?.json?.includes(col)) return v === null ? null : typeof v === 'string' ? v : JSON.stringify(v);
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v !== null && typeof v === 'object') return JSON.stringify(v);
  // Empty form inputs for dates and numbers mean "not set".
  if (v === '' && /(date|_at|deadline|amount|rate|price|_id|_start|_end|month)$/.test(col)) return null;
  return v as string | number | null;
}

export async function listRows(env: Env, table: string, params: URLSearchParams) {
  const def = tableDef(table);
  const cols = await columns(env, table);
  const where: string[] = [];
  const binds: unknown[] = [];
  for (const [k, v] of params) {
    if (k === 'order' || k === 'limit') continue;
    if (!cols.has(k)) continue;
    if (v === 'null') where.push(`"${k}" IS NULL`);
    else {
      where.push(`"${k}" = ?`);
      binds.push(v);
    }
  }
  let order = def.order;
  const o = params.get('order');
  if (o) {
    const [col, dir] = o.split('.');
    if (cols.has(col)) order = `"${col}" ${dir === 'desc' ? 'DESC' : 'ASC'}`;
  }
  const limit = Math.min(Number(params.get('limit')) || 2000, 5000);
  const sql = `SELECT * FROM "${table}" ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${order} LIMIT ${limit}`;
  const res = await env.DB.prepare(sql).bind(...binds).all<Record<string, unknown>>();
  return res.results.map((r) => decodeRow(table, r));
}

export async function getRow<T = Record<string, unknown>>(env: Env, table: string, id: string) {
  tableDef(table);
  const row = await env.DB.prepare(`SELECT * FROM "${table}" WHERE id = ?`).bind(id).first<Record<string, unknown>>();
  return decodeRow<T>(table, row);
}

export async function insertRow(env: Env, table: string, data: Record<string, unknown>) {
  const def = tableDef(table);
  const cols = await columns(env, table);
  const row: Record<string, unknown> = { ...data, id: (data.id as string) || uid(def.prefix) };
  if (cols.has('created_at')) row.created_at = now();
  if (cols.has('updated_at')) row.updated_at = now();
  const keys = Object.keys(row).filter((k) => cols.has(k) && row[k] !== undefined);
  const vals = keys.map((k) => encodeValue(table, k, row[k]));
  await env.DB.prepare(
    `INSERT INTO "${table}" (${keys.map((k) => `"${k}"`).join(',')}) VALUES (${keys.map(() => '?').join(',')})`,
  )
    .bind(...vals)
    .run();
  return getRow(env, table, row.id as string);
}

export async function updateRow(env: Env, table: string, id: string, data: Record<string, unknown>) {
  tableDef(table);
  const cols = await columns(env, table);
  const patch: Record<string, unknown> = { ...data };
  delete patch.id;
  delete patch.created_at;
  if (cols.has('updated_at')) patch.updated_at = now();
  const keys = Object.keys(patch).filter((k) => cols.has(k) && patch[k] !== undefined);
  if (keys.length) {
    await env.DB.prepare(`UPDATE "${table}" SET ${keys.map((k) => `"${k}" = ?`).join(', ')} WHERE id = ?`)
      .bind(...keys.map((k) => encodeValue(table, k, patch[k])), id)
      .run();
  }
  const row = await getRow(env, table, id);
  if (!row) throw new HttpError(404, 'Not found');
  return row;
}

export async function deleteRow(env: Env, table: string, id: string) {
  tableDef(table);
  await env.DB.prepare(`DELETE FROM "${table}" WHERE id = ?`).bind(id).run();
}
