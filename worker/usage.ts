// Today's Cloudflare use against the free plan's limits, read from Cloudflare's analytics (costs no database rows).
// Needs an API token with only "Account Analytics: Read", saved encrypted from Settings → Cloudflare usage.
import { Hono } from 'hono';
import type { AppEnv, Env } from './env';
import { HttpError } from './env';
import { deleteSecret, getSecret, setSecret } from './secrets';

/** Workers Free plan, for the whole account. Everything but the size resets at 00:00 UTC. */
const LIMITS = { rowsWritten: 100_000, rowsRead: 5_000_000, requests: 100_000, neurons: 10_000, storage: 5 * 1024 ** 3 };

// Which part of Zen Task a query belongs to: the first match wins
const PARTS: [string, RegExp][] = [
  ['Sign-in checks', /\bsessions\b|\busers\b|login_attempts/],
  ['Email & messages', /message_log|email_auto_log|app_secrets/],
  ['Google Drive', /drive_connection/],
  ['Payments & monthly billing', /\bpayments\b/],
  ['Invoices', /\binvoices\b|invoice_payments|client_receipts/],
  ['Accounts & ledger', /company_ledger|company_owner_loans|company_client_credits|company_expenses|ledger/],
  ['Stripe links', /stripe_links/],
  ['Clients & contracts', /\bclients\b|\bcontracts\b|client_/],
  ['Team', /employee/],
  ['Plan Board', /\bplans\b/],
  ['Ads & posts', /content_posts|content_feedback/],
  ['Tasks & notes', /\btasks\b|sticky_/],
  ['Company', /demo_sites|quotation_packages|important_links|company_|platform_reviews/],
  ['Settings', /\bsettings\b/],
  ['Database updates & checks', /pragma|sqlite_|d1_migrations|create table|alter table/],
];
const partOf = (sql: string) => PARTS.find(([, re]) => re.test(sql.toLowerCase()))?.[0] ?? 'Other';

const GQL = `query($acc: String!, $db: String!, $script: String!, $from: Date!, $since: Time!) {
  viewer { accounts(filter: { accountTag: $acc }) {
    d1: d1AnalyticsAdaptiveGroups(limit: 10, filter: { date_geq: $from }, orderBy: [date_ASC]) { sum { rowsRead rowsWritten } dimensions { date } }
    size: d1StorageAdaptiveGroups(limit: 1, filter: { date_geq: $from, databaseId: $db }, orderBy: [date_DESC]) { max { databaseSizeBytes } dimensions { date } }
    app: workersInvocationsAdaptive(limit: 10, filter: { date_geq: $from, scriptName: $script }, orderBy: [date_ASC]) { sum { requests } dimensions { date } }
    all: workersInvocationsAdaptive(limit: 10, filter: { date_geq: $from }, orderBy: [date_ASC]) { sum { requests } dimensions { date } }
    ai: aiInferenceAdaptiveGroups(limit: 10, filter: { date_geq: $from }, orderBy: [date_ASC]) { sum { totalNeurons } dimensions { date } }
    queries: d1QueriesAdaptiveGroups(limit: 2000, filter: { datetime_geq: $since, databaseId: $db }, orderBy: [sum_rowsRead_DESC]) { count sum { rowsRead rowsWritten } dimensions { query } }
  } }
}`;

type Row = { sum: Record<string, number>; dimensions: { date: string } };
interface Analytics {
  d1: Row[]; app: Row[]; all: Row[]; ai: Row[];
  size: { max: { databaseSizeBytes: number } }[];
  queries: { count: number; sum: { rowsRead: number; rowsWritten: number }; dimensions: { query: string } }[];
}

const day = (t: number) => new Date(t).toISOString().slice(0, 10);

async function load(env: Env, token: string) {
  const at = Date.now();
  const today = day(at);
  const res = await fetch('https://api.cloudflare.com/client/v4/graphql', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: GQL, variables: { acc: env.CF_ACCOUNT_ID, db: env.D1_DATABASE_ID, script: 'zentask', from: day(at - 6 * 86400_000), since: `${today}T00:00:00Z` } }),
    signal: AbortSignal.timeout(20_000),
  });
  const j = (await res.json().catch(() => null)) as { data?: { viewer?: { accounts?: Analytics[] } }; errors?: { message: string }[] | null } | null;
  const problem = j?.errors?.[0]?.message;
  if (!res.ok || !j || problem) {
    if (res.status === 400 || res.status === 401 || res.status === 403 || /auth|permission/i.test(problem ?? ''))
      throw new HttpError(400, 'Cloudflare refused the token. It needs the permission Account → Account Analytics → Read, for the account that runs Zen Task.');
    throw new HttpError(502, problem || `Cloudflare answered ${res.status}`);
  }
  const a = j.data?.viewer?.accounts?.[0];
  if (!a) throw new HttpError(400, 'This token cannot see the account that runs Zen Task. Choose that account under Account Resources.');

  const pick = (rows: Row[] | undefined, date: string, field: string) => Math.round((rows ?? []).filter((r) => r.dimensions.date === date).reduce((s, r) => s + (r.sum[field] || 0), 0));
  const days = Array.from({ length: 7 }, (_, i) => day(at - i * 86400_000)).map((date) => ({
    date,
    rowsWritten: pick(a.d1, date, 'rowsWritten'),
    rowsRead: pick(a.d1, date, 'rowsRead'),
    requests: pick(a.all, date, 'requests'),
    appRequests: pick(a.app, date, 'requests'),
    neurons: pick(a.ai, date, 'totalNeurons'),
  }));
  const parts = new Map<string, { part: string; rowsWritten: number; rowsRead: number; queries: number }>();
  for (const q of a.queries ?? []) {
    const part = partOf(q.dimensions.query);
    const p = parts.get(part) ?? { part, rowsWritten: 0, rowsRead: 0, queries: 0 };
    p.rowsWritten += q.sum.rowsWritten;
    p.rowsRead += q.sum.rowsRead;
    p.queries += q.count;
    parts.set(part, p);
  }
  const share = (p: { rowsWritten: number; rowsRead: number }) => Math.max(p.rowsWritten / LIMITS.rowsWritten, p.rowsRead / LIMITS.rowsRead);
  return {
    connected: true as const,
    checkedAt: new Date(at).toISOString(),
    resetsAt: `${day(at + 86400_000)}T00:00:00Z`,
    limits: LIMITS,
    today: { ...days[0], storage: a.size?.[0]?.max?.databaseSizeBytes ?? 0 },
    days,
    parts: [...parts.values()].sort((x, y) => share(y) - share(x)),
  };
}

export const usage = new Hono<AppEnv>();

usage.get('/', async (c) => {
  const token = await getSecret(c.env, 'cloudflare_token');
  return c.json(token ? await load(c.env, token) : { connected: false });
});
// The token is tried first, so a wrong one is never saved.
usage.put('/token', async (c) => {
  const token = (await c.req.json<{ token?: string }>()).token?.trim();
  if (!token) throw new HttpError(400, 'Paste the token first');
  await load(c.env, token);
  await setSecret(c.env, 'cloudflare_token', token, c.get('user').name);
  return c.json({ ok: true });
});
usage.delete('/token', async (c) => {
  await deleteSecret(c.env, 'cloudflare_token');
  return c.json({ ok: true });
});
