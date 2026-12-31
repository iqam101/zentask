import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { AppEnv, Env } from './env';
import { HttpError, now } from './env';
import { google, redirectUri } from './drive';
import { deleteSecret, getSecret, setSecret } from './secrets';

/**
 * Ads and SEO tabs. The Google Sheet "Zenthoz Marketing Planner" is where everything is written (by the daily Claude
 * task or by hand). Its lists are read live and never copied to D1. Only posts are copied, so that what goes out is
 * exactly what an admin approved. Nothing here can spend money: there is no paid ads code at all.
 */
export const marketing = new Hono<AppEnv>();
/** Reached without signing in: only signed two-hour links to the media of a post that is going out (Facebook may fetch a video a little later). */
export const publicMedia = new Hono<AppEnv>();

const GRAPH = 'https://graph.facebook.com/v24.0';
const HOUR = 3600_000;
/** An approved post that could not go out within this time is marked missed, never posted late as a surprise. */
const LATE = 6 * HOUR;

interface Config { sheet?: string; page?: string; folder?: string; feedback?: string; ga?: string; site?: string }
interface Post {
  id: string; kind: string; title: string; caption: string; media: string; platforms: string; post_at: string; status: string;
  approved_by: string | null; approved_at: string | null; fb_id: string | null; ig_container: string | null; ig_id: string | null; error: string | null; updated_at: string;
}
interface Meta { page_id: string; page_name: string; token: string; ig_id?: string; ig_name?: string }

async function config(env: Env): Promise<Config> {
  const row = await env.DB.prepare(`SELECT value FROM settings WHERE key = 'marketing'`).first<{ value: string }>();
  return row ? JSON.parse(row.value) : {};
}
const meta = async (env: Env): Promise<Meta | null> => JSON.parse((await getSecret(env, 'meta')) || 'null');

marketing.use('*', async (c, next) => {
  if (c.get('user').role !== 'admin') throw new HttpError(403, 'Only admins can open this');
  await next();
});

// ───────────── The sheet ─────────────
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') cell += '"', i++;
      else quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') row.push(cell), (cell = '');
    else if (ch === '\n') row.push(cell.replace(/\r$/, '')), rows.push(row), (row = []), (cell = '');
    else cell += ch;
  }
  if (cell || row.length) row.push(cell), rows.push(row);
  return rows;
}

const TABS = ['Posts', 'Paid ads', 'Replies', 'Research', 'SEO fixes', 'Keywords', 'Blogs', 'Scores'];
const sheetCache = new Map<string, { at: number; rows: Record<string, string>[] }>();

async function sheetRows(env: Env, tab: string, fresh = false) {
  const { sheet } = await config(env);
  if (!sheet) throw new HttpError(409, 'Add the planner sheet first, under Connections.');
  const key = `${sheet}:${tab}`;
  const hit = sheetCache.get(key);
  if (!fresh && hit && Date.now() - hit.at < 60_000) return hit.rows;
  const res = await google(env, `https://docs.google.com/spreadsheets/d/${sheet}/gviz/tq?tqx=out:csv&headers=1&sheet=${encodeURIComponent(tab)}`);
  if (!(res.headers.get('Content-Type') ?? '').includes('csv')) throw new HttpError(502, 'Google did not return the planner sheet. Check that the connected Google account can open it.');
  const [head = [], ...body] = parseCsv(await res.text());
  const rows = body.filter((r) => r[0]?.trim()).map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? '').trim()]).filter(([h]) => h)));
  sheetCache.set(key, { at: Date.now(), rows });
  return rows;
}

marketing.get('/sheet/:tab', async (c) => {
  const tab = c.req.param('tab');
  if (!TABS.includes(tab)) throw new HttpError(404, 'Unknown list');
  return c.json(await sheetRows(c.env, tab, c.req.query('fresh') === '1'));
});

const KINDS: Record<string, string> = { image: 'image', static: 'image', motion: 'motion', video: 'video' };

/** Posts that nobody has said yes to: the sheet may still change them. */
const OPEN = ['waiting', 'rejected', 'meta'];

/** Copy new and changed posts from the sheet. Posts that are approved or already out are never touched. */
export async function syncPosts(env: Env) {
  const rows = await sheetRows(env, 'Posts', true);
  const since = new Date(Date.now() - 24 * HOUR).toISOString();
  const have = new Map((await env.DB.prepare('SELECT * FROM content_posts WHERE post_at >= ?').bind(since).all<Post>()).results.map((p) => [p.id, p]));
  const problems: string[] = [];
  const writes: D1PreparedStatement[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const id = r['ID'];
    const at = Date.parse(r['Post at (UTC)']?.replace(' ', 'T').replace(/(T\d\d:\d\d)$/, '$1:00').replace(/Z?$/, 'Z') ?? '');
    const kind = KINDS[(r['Type'] ?? '').toLowerCase()];
    const media = /[\w-]{20,}/.exec(r['Media file'] ?? '')?.[0];
    if (Number.isFinite(at) && at < Date.parse(since)) continue; // already past
    if (!Number.isFinite(at) || !kind || !media || !r['Caption']) {
      problems.push(`${id}: ${!Number.isFinite(at) ? 'the time' : !kind ? 'the type' : !media ? 'the media link' : 'the caption'} is missing or can't be read`);
      continue;
    }
    seen.add(id);
    // 'meta' goes out from Business Suite: it only shows in the calendar, and can't be approved here and posted twice.
    const status = /scheduled in meta/i.test(r['Where'] ?? '') ? 'meta' : 'waiting';
    const p = { kind, title: r['Title'] || id, caption: r['Caption'], media, platforms: ((status === 'meta' ? '' : r['Where']) || 'facebook, instagram').toLowerCase().replace(/[^a-z,]/g, ''), post_at: new Date(at).toISOString() };
    const old = have.get(id);
    const same = !!old && (Object.keys(p) as (keyof typeof p)[]).every((k) => old[k] === p[k]);
    // A rejected post comes back for approval only when its row was changed.
    if (old && (!OPEN.includes(old.status) || (same && (old.status === 'rejected' || old.status === status)))) continue;
    writes.push(
      env.DB.prepare(
        `INSERT INTO content_posts (id, kind, title, caption, media, platforms, post_at, status, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET kind = excluded.kind, title = excluded.title, caption = excluded.caption, media = excluded.media,
           platforms = excluded.platforms, post_at = excluded.post_at, status = excluded.status, updated_at = excluded.updated_at WHERE content_posts.status IN ('waiting','rejected','meta')`,
      ).bind(id, p.kind, p.title, p.caption, p.media, p.platforms, p.post_at, status, now()),
    );
  }
  for (const p of have.values()) if (OPEN.includes(p.status) && !seen.has(p.id)) writes.push(env.DB.prepare(`DELETE FROM content_posts WHERE id = ? AND status IN ('waiting','rejected','meta')`).bind(p.id));
  if (writes.length) await env.DB.batch(writes);
  return { changed: writes.length, problems };
}

// ───────────── Posts and approval ─────────────
marketing.get('/posts', async (c) => {
  const from = new Date(Date.now() - 45 * 24 * HOUR).toISOString();
  const { results } = await c.env.DB.prepare('SELECT * FROM content_posts WHERE post_at >= ? ORDER BY post_at LIMIT 150').bind(from).all<Post>();
  return c.json(results.map(({ ig_container: _, ...p }) => p));
});
marketing.post('/sync', async (c) => c.json(await syncPosts(c.env)));

marketing.post('/posts/approve', async (c) => {
  // `seen` is each post's updated_at on screen: a post that changed since then has to be looked at again.
  const { posts } = await c.req.json<{ posts: { id: string; seen: string }[] }>();
  if (!Array.isArray(posts) || !posts.length || posts.length > 30) throw new HttpError(400, 'Choose what to approve');
  const res = await c.env.DB.batch(
    posts.map((p) =>
      c.env.DB.prepare(`UPDATE content_posts SET status = 'approved', approved_by = ?, approved_at = ?, error = NULL WHERE id = ? AND updated_at = ? AND status = 'waiting' AND post_at > ?`)
        .bind(c.get('user').name, now(), String(p.id), String(p.seen), now()),
    ),
  );
  const approved = res.reduce((n, r) => n + (r.meta.changes ?? 0), 0);
  if (approved) c.executionCtx.waitUntil(shareFeedback(c.env));
  if (!approved) throw new HttpError(409, 'Nothing was approved. The posts changed or their time has passed. Check them again.');
  return c.json({ approved, skipped: posts.length - approved });
});
marketing.post('/posts/:id/unapprove', async (c) => {
  const r = await c.env.DB.prepare(`UPDATE content_posts SET status = 'waiting', approved_by = NULL, approved_at = NULL WHERE id = ? AND status IN ('approved','missed')`).bind(c.req.param('id')).run();
  if (!r.meta.changes) throw new HttpError(409, 'This post is already going out');
  return c.json({ ok: true });
});
marketing.post('/posts/:id/retry', async (c) => {
  const r = await c.env.DB.prepare(`UPDATE content_posts SET status = 'approved', post_at = ?, ig_container = NULL, error = NULL, approved_by = ?, approved_at = ? WHERE id = ? AND status IN ('failed','missed')`)
    .bind(now(), c.get('user').name, now(), c.req.param('id')).run();
  if (!r.meta.changes) throw new HttpError(409, 'This post is not waiting for another try');
  return c.json({ ok: true });
});

// ───────────── Rejecting, and telling Claude why ─────────────
interface Feedback { id: number; ref: string; title: string; kind: string; tags: string; reason: string; media: string | null; by_name: string; created_at: string }

/** Write everything that was turned down or approved to one text file in the marketing folder. Claude reads it before making anything new. */
async function shareFeedback(env: Env) {
  try {
    const cfg = await config(env);
    const parent = /folders\/([\w-]+)/.exec(cfg.folder ?? '')?.[1];
    if (!parent) return;
    const [no, yes] = await env.DB.batch<Record<string, string>>([
      env.DB.prepare('SELECT * FROM content_feedback ORDER BY id DESC LIMIT 200'),
      env.DB.prepare(`SELECT id, kind, title FROM content_posts WHERE post_at >= ? AND status IN ('approved','posting','posted') ORDER BY post_at DESC LIMIT 60`).bind(new Date(Date.now() - 60 * 24 * HOUR).toISOString()),
    ]);
    const text = [
      'FEEDBACK FROM ZEN TASK (written by the app, newest first)',
      '',
      'REJECTED, AND WHY',
      ...no.results.map((f) => `- ${f.created_at.slice(0, 10)} | ${f.ref} | ${f.kind} | ${f.title}\n  Problem: ${f.tags || 'not chosen'}\n  Reason from ${f.by_name}: ${f.reason.replace(/\s+/g, ' ') || 'none given'}`),
      '',
      'APPROVED OR POSTED (do more like these)',
      ...yes.results.map((p) => `- ${p.id} | ${p.kind} | ${p.title}`),
    ].join('\n');
    const send = (id: string) => google(env, `https://www.googleapis.com/upload/drive/v3/files/${id}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'text/plain; charset=utf-8' }, body: text });
    if (cfg.feedback) {
      try { await send(cfg.feedback); return; } catch (e) { if (!(e instanceof HttpError) || e.status !== 404) throw e; }
    }
    const made = await google(env, 'https://www.googleapis.com/drive/v3/files?fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Zen Task feedback.txt', mimeType: 'text/plain', parents: [parent] }) });
    const { id } = await made.json<{ id: string }>();
    await send(id);
    await env.DB.prepare(`UPDATE settings SET value = json_set(value, '$.feedback', ?), updated_at = ? WHERE key = 'marketing'`).bind(id, now()).run();
  } catch (e) {
    console.error('feedback file not saved', e); // kept in the database; the next one writes the whole list again
  }
}

marketing.get('/feedback', async (c) => c.json((await c.env.DB.prepare('SELECT * FROM content_feedback ORDER BY id DESC LIMIT 100').all<Feedback>()).results));

/** Turn down a post (by ID) or a paid ad (by its title). A post that is already going out can't be rejected. */
marketing.post('/feedback', async (c) => {
  const b = await c.req.json<{ post?: string; ad?: string; media?: string; tags?: string[]; reason?: string }>();
  const tags = (Array.isArray(b.tags) ? b.tags : []).map(String).slice(0, 10).join(', ').slice(0, 300);
  const reason = String(b.reason ?? '').trim().slice(0, 1000);
  if (!tags && !reason) throw new HttpError(400, 'Choose or write what is wrong with it');
  let f = { ref: String(b.ad ?? '').slice(0, 200), title: String(b.ad ?? '').slice(0, 200), kind: 'ad', media: b.media ? String(b.media).slice(0, 100) : null };
  if (b.post) {
    const p = await c.env.DB.prepare(`UPDATE content_posts SET status = 'rejected', approved_by = NULL, approved_at = NULL, updated_at = ? WHERE id = ? AND status IN ('waiting','approved','missed') RETURNING id, title, kind, media`).bind(now(), String(b.post)).first<Post>();
    if (!p) throw new HttpError(409, 'This post is already going out or was changed. Refresh the page.');
    f = { ref: p.id, title: p.title, kind: p.kind, media: p.media };
  } else if (!f.ref) throw new HttpError(400, 'Choose a post or an ad');
  await c.env.DB.prepare('INSERT INTO content_feedback (ref, title, kind, tags, reason, media, by_name) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(f.ref, f.title, f.kind, tags, reason, f.media, c.get('user').name).run();
  c.executionCtx.waitUntil(shareFeedback(c.env));
  return c.json({ ok: true });
});
marketing.post('/posts/:id/unreject', async (c) => {
  const r = await c.env.DB.prepare(`UPDATE content_posts SET status = 'waiting', updated_at = ? WHERE id = ? AND status = 'rejected'`).bind(now(), c.req.param('id')).run();
  if (!r.meta.changes) throw new HttpError(409, 'This post is not rejected any more');
  return c.json({ ok: true });
});

// ───────────── Publishing to Facebook and Instagram ─────────────
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
async function sign(env: Env, text: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(`zentask-media:${env.GOOGLE_CLIENT_SECRET}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text)));
}

publicMedia.get('/:id/:until/:sig', async (c) => {
  const { id, until, sig } = c.req.param();
  if (!c.env.GOOGLE_CLIENT_SECRET || Number(until) < Date.now() || sig !== (await sign(c.env, `${id}:${until}`))) return c.json({ error: 'Not found' }, 404);
  const p = await c.env.DB.prepare(`SELECT media, kind FROM content_posts WHERE id = ? AND status IN ('posting','posted')`).bind(id).first<Post>();
  if (!p) return c.json({ error: 'Not found' }, 404);
  const range = c.req.header('Range');
  const res = await google(c.env, `https://www.googleapis.com/drive/v3/files/${p.media}?alt=media`, { headers: range ? { Range: range } : undefined });
  const headers = new Headers({ 'Content-Type': p.kind === 'image' ? 'image/jpeg' : 'video/mp4', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' });
  for (const h of ['Content-Length', 'Content-Range', 'Accept-Ranges']) if (res.headers.get(h)) headers.set(h, res.headers.get(h)!);
  return new Response(res.body, { status: res.status, headers });
});

async function graph<T>(path: string, token: string, body?: Record<string, string>): Promise<T> {
  const res = await fetch(`${GRAPH}${path}`, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}` }, body: body ? new URLSearchParams(body) : undefined });
  const data = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!res.ok || data.error) throw new Error(data.error?.message || `Meta returned an error (${res.status})`);
  return data;
}

async function publish(env: Env, m: Meta, p: Post, origin: string) {
  const save = (sql: string, ...v: unknown[]) => env.DB.prepare(`UPDATE content_posts SET ${sql} WHERE id = ?`).bind(...v, p.id).run();
  const until = Date.now() + 2 * HOUR;
  const url = `${origin}/api/media/${encodeURIComponent(p.id)}/${until}/${await sign(env, `${p.id}:${until}`)}`;
  if (p.platforms.includes('facebook') && !p.fb_id) {
    const r = p.kind === 'image'
      ? await graph<{ id: string; post_id?: string }>(`/${m.page_id}/photos`, m.token, { url, message: p.caption })
      : await graph<{ id: string }>(`/${m.page_id}/videos`, m.token, { file_url: url, description: p.caption });
    await save('fb_id = ?', r.id);
  }
  if (p.platforms.includes('instagram') && !p.ig_id) {
    if (!m.ig_id) throw new Error('No Instagram account is linked to the Facebook page');
    let box = p.ig_container;
    if (!box) {
      box = (await graph<{ id: string }>(`/${m.ig_id}/media`, m.token, p.kind === 'image' ? { image_url: url, caption: p.caption } : { media_type: 'REELS', video_url: url, caption: p.caption, share_to_feed: 'true' })).id;
      await save('ig_container = ?', box);
    }
    for (let i = 0; ; i++) {
      const s = await graph<{ status_code: string; status?: string }>(`/${box}?fields=status_code,status`, m.token);
      if (s.status_code === 'FINISHED') break;
      if (s.status_code !== 'IN_PROGRESS') throw new Error(`Instagram could not use the file: ${s.status || s.status_code}`);
      if (i >= 8) return; // still being processed: the next run carries on
      await new Promise((r) => setTimeout(r, 8000));
    }
    await save('ig_id = ?', (await graph<{ id: string }>(`/${m.ig_id}/media_publish`, m.token, { creation_id: box })).id);
  }
  await save(`status = 'posted', error = NULL`);
}

/** Every 15 minutes: send out approved posts whose time has come. */
export async function publishDue(env: Env, origin: string) {
  const { results } = await env.DB.prepare(`SELECT * FROM content_posts WHERE status IN ('approved','posting') AND post_at <= ? ORDER BY post_at LIMIT 5`).bind(now()).all<Post>();
  if (!results.length) return 0;
  const m = await meta(env);
  for (const p of results) {
    if (p.status === 'approved') {
      if (Date.parse(p.post_at) < Date.now() - LATE) {
        await env.DB.prepare(`UPDATE content_posts SET status = 'missed', error = ? WHERE id = ?`).bind(m ? 'Its time passed before it could go out' : 'Facebook and Instagram are not connected yet', p.id).run();
        continue;
      }
      if (!m) continue;
      const claimed = await env.DB.prepare(`UPDATE content_posts SET status = 'posting' WHERE id = ? AND status = 'approved'`).bind(p.id).run();
      if (!claimed.meta.changes) continue;
    } else if (!m || !p.ig_container || p.ig_id) {
      // Stopped half way without knowing whether Meta took it: a person decides, so nothing is posted twice.
      await env.DB.prepare(`UPDATE content_posts SET status = 'failed', error = 'Stopped part way. Check Facebook and Instagram before trying again.' WHERE id = ? AND post_at < ?`).bind(p.id, new Date(Date.now() - 20 * 60_000).toISOString()).run();
      continue;
    }
    try {
      await publish(env, m, p, origin);
    } catch (e) {
      console.error('publishing failed', p.id, e);
      await env.DB.prepare(`UPDATE content_posts SET status = 'failed', error = ? WHERE id = ?`).bind((e as Error).message.slice(0, 400), p.id).run();
    }
  }
  return results.length;
}

// ───────────── Connections ─────────────
marketing.get('/status', async (c) => {
  const [cfg, m, stats] = await Promise.all([config(c.env), meta(c.env), getSecret(c.env, 'google_stats')]);
  return c.json({ ...cfg, meta: m ? { page: m.page_name, instagram: m.ig_name ?? null } : null, stats: !!stats });
});

marketing.put('/config', async (c) => {
  const b = await c.req.json<Record<string, string>>();
  const cfg = await config(c.env);
  const link = (v: string, hosts: RegExp) => {
    const u = URL.canParse(v) ? new URL(v) : null;
    if (!u || u.protocol !== 'https:' || !hosts.test(u.hostname)) throw new HttpError(400, 'Paste the full Google link');
    return u;
  };
  if (b.sheet !== undefined) {
    const id = /\/spreadsheets\/d\/([\w-]{20,})/.exec(link(b.sheet, /^docs\.google\.com$/).pathname)?.[1];
    if (!id) throw new HttpError(400, 'That is not a Google Sheet link');
    cfg.sheet = id;
  }
  if (b.page !== undefined) cfg.page = b.page ? link(b.page, /^script\.google\.com$/).href : undefined;
  if (b.folder !== undefined) cfg.folder = b.folder ? link(b.folder, /^drive\.google\.com$/).href : undefined;
  await c.env.DB.prepare(`INSERT INTO settings (key, value, updated_at) VALUES ('marketing', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`).bind(JSON.stringify(cfg), now()).run();
  return c.json(cfg);
});

marketing.put('/meta', async (c) => {
  const { token, page } = await c.req.json<{ token?: string; page?: string }>();
  if (!token?.trim()) throw new HttpError(400, 'Paste the access token');
  type P = { id: string; name: string; access_token: string; instagram_business_account?: { id: string; username: string } };
  let pages: P[];
  try {
    pages = (await graph<{ data: P[] }>('/me/accounts?limit=50&fields=id,name,access_token,instagram_business_account{id,username}', token.trim())).data ?? [];
  } catch (e) {
    throw new HttpError(400, `Meta did not accept the token: ${(e as Error).message}`);
  }
  if (!pages.length) throw new HttpError(400, 'This token has no Facebook page. Give it access to the Zenthoz page and try again.');
  const pick = page ? pages.find((p) => p.id === page) : pages.length === 1 ? pages[0] : null;
  if (!pick) return c.json({ choose: pages.map((p) => ({ id: p.id, name: p.name, instagram: p.instagram_business_account?.username ?? null })) });
  const m: Meta = { page_id: pick.id, page_name: pick.name, token: pick.access_token, ig_id: pick.instagram_business_account?.id, ig_name: pick.instagram_business_account?.username };
  await setSecret(c.env, 'meta', JSON.stringify(m), c.get('user').name);
  return c.json({ page: m.page_name, instagram: m.ig_name ?? null });
});
marketing.delete('/meta', async (c) => (await deleteSecret(c.env, 'meta'), c.json({ ok: true })));

// ───────────── Google Search Console and Analytics (read only) ─────────────
const STATS_COOKIE = 'zt_stats_state';
const STATS_SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly https://www.googleapis.com/auth/analytics.readonly';

marketing.get('/google/connect', (c) => {
  if (!c.env.GOOGLE_CLIENT_ID || !c.env.GOOGLE_CLIENT_SECRET) return c.redirect('/seo?result=keys');
  const state = crypto.randomUUID() + crypto.randomUUID();
  setCookie(c, STATS_COOKIE, state, { httpOnly: true, secure: new URL(c.req.url).protocol === 'https:', sameSite: 'Lax', path: '/api/drive', maxAge: 600 });
  return c.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ client_id: c.env.GOOGLE_CLIENT_ID, redirect_uri: redirectUri(c), response_type: 'code', scope: STATS_SCOPE, access_type: 'offline', prompt: 'consent select_account', state })}`);
});

/** Google returns to the Drive address (the only one registered); worker/drive.ts passes this sign-in on. */
export async function statsCallback(c: Context<AppEnv>) {
  const expected = getCookie(c, STATS_COOKIE);
  if (!expected || c.req.query('state') !== expected) return null;
  deleteCookie(c, STATS_COOKIE, { path: '/api/drive' });
  const code = c.req.query('code');
  if (!code) return c.redirect('/seo?result=cancelled');
  const res = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ code, client_id: c.env.GOOGLE_CLIENT_ID!, client_secret: c.env.GOOGLE_CLIENT_SECRET!, redirect_uri: redirectUri(c), grant_type: 'authorization_code' }) });
  const t = (await res.json().catch(() => ({}))) as { refresh_token?: string; scope?: string };
  if (!t.refresh_token) return c.redirect('/seo?result=failed');
  if (!STATS_SCOPE.split(' ').every((s) => t.scope?.includes(s))) return c.redirect('/seo?result=permission');
  await setSecret(c.env, 'google_stats', t.refresh_token, c.get('user').name);
  return c.redirect('/seo?result=connected');
}
marketing.delete('/google', async (c) => {
  const token = await getSecret(c.env, 'google_stats');
  if (token) await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', body: new URLSearchParams({ token }) }).catch(() => {});
  await deleteSecret(c.env, 'google_stats');
  statsCache = null;
  return c.json({ ok: true });
});

let statsCache: { at: number; data: unknown } | null = null;
marketing.get('/stats', async (c) => {
  if (statsCache && Date.now() - statsCache.at < HOUR && c.req.query('fresh') !== '1') return c.json(statsCache.data);
  const refresh = await getSecret(c.env, 'google_stats');
  if (!refresh) return c.json({ connected: false });
  const tr = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ client_id: c.env.GOOGLE_CLIENT_ID!, client_secret: c.env.GOOGLE_CLIENT_SECRET!, refresh_token: refresh, grant_type: 'refresh_token' }) });
  const { access_token } = (await tr.json().catch(() => ({}))) as { access_token?: string };
  if (!access_token) throw new HttpError(409, 'Google asked to sign in again. Connect Google stats once more.');
  const call = async <T>(url: string, body?: unknown): Promise<T> => {
    const r = await fetch(url, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${access_token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const d = (await r.json().catch(() => ({}))) as T & { error?: { message?: string } };
    if (!r.ok) throw new Error(d.error?.message || `Google returned an error (${r.status})`);
    return d;
  };
  const day = (n: number) => new Date(Date.now() - n * 24 * HOUR).toISOString().slice(0, 10);
  type Q = { rows?: { keys?: string[]; clicks: number; impressions: number; ctr: number; position: number }[] };
  const search = async () => {
    const { siteEntry = [] } = await call<{ siteEntry?: { siteUrl: string; permissionLevel: string }[] }>('https://www.googleapis.com/webmasters/v3/sites');
    const site = siteEntry.find((s) => s.siteUrl === 'sc-domain:zenthoz.com' && s.permissionLevel !== 'siteUnverifiedUser') ?? siteEntry.find((s) => /\/\/(www\.)?zenthoz\.com/.test(s.siteUrl) && s.permissionLevel !== 'siteUnverifiedUser');
    if (!site) throw new Error('zenthoz.com is not in this Google account’s Search Console yet');
    const q = (dimensions: string[]) => call<Q>(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(site.siteUrl)}/searchAnalytics/query`, { startDate: day(30), endDate: day(2), dimensions, rowLimit: 10 });
    const [total, queries, pages] = await Promise.all([q([]), q(['query']), q(['page'])]);
    return { total: total.rows?.[0] ?? { clicks: 0, impressions: 0, ctr: 0, position: 0 }, queries: queries.rows ?? [], pages: pages.rows ?? [] };
  };
  const visits = async () => {
    type A = { accountSummaries?: { propertySummaries?: { property: string; displayName: string }[] }[] };
    const props = (await call<A>('https://analyticsadmin.googleapis.com/v1beta/accountSummaries?pageSize=200')).accountSummaries?.flatMap((a) => a.propertySummaries ?? []) ?? [];
    const prop = props.find((p) => /zenthoz/i.test(p.displayName)) ?? (props.length === 1 ? props[0] : null);
    if (!prop) throw new Error('No Google Analytics property for Zenthoz was found in this account');
    const r = await call<{ rows?: { dimensionValues: { value: string }[]; metricValues: { value: string }[] }[] }>(`https://analyticsdata.googleapis.com/v1beta/${prop.property}:runReport`, {
      dateRanges: [{ startDate: '28daysAgo', endDate: 'yesterday' }], dimensions: [{ name: 'sessionDefaultChannelGroup' }], metrics: [{ name: 'sessions' }, { name: 'totalUsers' }], orderBys: [{ metric: { metricName: 'sessions' }, desc: true }],
    });
    return { property: prop.displayName, channels: (r.rows ?? []).map((x) => ({ name: x.dimensionValues[0].value, sessions: +x.metricValues[0].value, users: +x.metricValues[1].value })) };
  };
  const wrap = <T>(p: Promise<T>) => p.catch((e: Error) => ({ error: e.message }));
  const data = { connected: true, at: now(), search: await wrap(search()), visits: await wrap(visits()) };
  statsCache = { at: Date.now(), data };
  return c.json(data);
});
