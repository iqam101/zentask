// Websites and systems we built, with demo logins. Passwords are encrypted (worker/secrets.ts), so this
// table must stay out of TABLES in crud.ts: only these routes may read or write it.
import { Hono } from 'hono';
import type { AppEnv, Env } from './env';
import { HttpError, now, uid } from './env';
import { decrypt, deleteSecret, encrypt, getSecret, setSecret } from './secrets';

interface Stored { id: string; label: string; url: string; username: string; common: boolean; password: string }
interface Row { id: string; kind: string; name: string; niche: string | null; url: string | null; notes: string | null; logins: string }

export const demos = new Hono<AppEnv>();

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
function link(v: unknown) {
  const s = text(v, 1000);
  if (!s) return '';
  try {
    const u = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(s) ? s : `https://${s}`);
    if (/^https?:$/.test(u.protocol)) return u.href;
  } catch {
    /* fall through */
  }
  throw new HttpError(400, `This link doesn't look right: ${s.slice(0, 80)}`);
}

async function clean(env: Env, b: Record<string, unknown>, before: Stored[] = []) {
  if (b.kind !== 'website' && b.kind !== 'system') throw new HttpError(400, 'Choose website or system');
  const name = text(b.name, 200);
  if (!name) throw new HttpError(400, 'Give it a name');
  const logins: Stored[] = [];
  for (const l of (Array.isArray(b.logins) ? b.logins : []).slice(0, 12) as Record<string, unknown>[]) {
    // Passwords are kept exactly as typed.
    const typed = typeof l.password === 'string' ? l.password.slice(0, 500) : '';
    const old = before.find((x) => x.id === l.id);
    const common = l.common === true;
    let password = '';
    if (!common && typed) password = await encrypt(env, typed);
    // The form could not show this password, so an empty box does not mean "remove it".
    else if (!common && l.unreadable === true && old) password = old.password;
    const row = { id: old?.id ?? uid('lg_'), label: text(l.label, 100), url: link(l.url), username: text(l.username, 200), common, password };
    if (row.label || row.url || row.username || row.common || row.password) logins.push(row);
  }
  return [b.kind, name, text(b.niche, 100) || null, link(b.url) || null, text(b.notes, 5000) || null, JSON.stringify(logins)];
}

async function show(env: Env, r: Row) {
  const logins = await Promise.all((JSON.parse(r.logins) as Stored[]).map(async (l) => {
    if (!l.password) return { ...l, unreadable: false };
    try {
      return { ...l, password: await decrypt(env, l.password), unreadable: false };
    } catch {
      return { ...l, password: '', unreadable: true };
    }
  }));
  return { ...r, logins };
}

demos.get('/', async (c) => {
  const [rows, common] = await Promise.all([
    c.env.DB.prepare('SELECT id, kind, name, niche, url, notes, logins FROM demo_sites ORDER BY name COLLATE NOCASE').all<Row>(),
    getSecret(c.env, 'demo_password'),
  ]);
  return c.json({ items: await Promise.all(rows.results.map((r) => show(c.env, r))), common_password: common }, 200, { 'Cache-Control': 'no-store' });
});
demos.put('/common-password', async (c) => {
  const { password } = await c.req.json<{ password?: string }>();
  if (password) await setSecret(c.env, 'demo_password', String(password).slice(0, 500), c.get('user').name);
  else await deleteSecret(c.env, 'demo_password');
  return c.json({ ok: true });
});
demos.post('/', async (c) => {
  const values = await clean(c.env, await c.req.json());
  const id = uid('dm_');
  await c.env.DB.prepare('INSERT INTO demo_sites (id, kind, name, niche, url, notes, logins, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(id, ...values, now(), now()).run();
  return c.json({ id });
});
demos.put('/:id', async (c) => {
  const id = c.req.param('id');
  const old = await c.env.DB.prepare('SELECT logins FROM demo_sites WHERE id = ?').bind(id).first<{ logins: string }>();
  if (!old) throw new HttpError(404, 'This entry was deleted');
  const values = await clean(c.env, await c.req.json(), JSON.parse(old.logins));
  await c.env.DB.prepare('UPDATE demo_sites SET kind = ?, name = ?, niche = ?, url = ?, notes = ?, logins = ?, updated_at = ? WHERE id = ?').bind(...values, now(), id).run();
  return c.json({ ok: true });
});
demos.delete('/:id', async (c) => {
  await c.env.DB.prepare('DELETE FROM demo_sites WHERE id = ?').bind(c.req.param('id')).run();
  return c.json({ ok: true });
});
