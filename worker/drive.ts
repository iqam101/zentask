import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { AppEnv, Env } from './env';
import { HttpError, now } from './env';
import { getRow } from './crud';
import type { Invoice } from './billing';

/**
 * Google Drive, connected once by an admin (Settings → Google Drive) and shared by all admins.
 * Needs two Worker secrets: GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.
 * Files are only ever moved to Google's trash; nothing here deletes permanently.
 */
const SCOPE = 'https://www.googleapis.com/auth/drive';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const FOLDER = 'application/vnd.google-apps.folder';
const STATE_COOKIE = 'zt_drive_state';
const FIELDS =
  'id,name,mimeType,size,modifiedTime,webViewLink,parents,trashed,ownedByMe,shortcutDetails(targetId,targetMimeType),capabilities(canRename,canTrash,canUntrash,canMoveItemWithinDrive,canDownload,canCopy,canAddChildren)';

interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  parents?: string[];
  webViewLink?: string;
  modifiedTime?: string;
}
interface Connection {
  email: string;
  refresh_token: string;
  connected_by: string | null;
  connected_at: string;
}

// ───────────── Token storage ─────────────
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function cipherKey(env: Env) {
  const raw = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`zentask-drive:${env.GOOGLE_CLIENT_SECRET}`));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
async function encrypt(env: Env, text: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await cipherKey(env), new TextEncoder().encode(text));
  return `${b64(iv)}.${b64(new Uint8Array(data))}`;
}
async function decrypt(env: Env, value: string) {
  const [iv, data] = value.split('.');
  const out = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await cipherKey(env), unb64(data));
  return new TextDecoder().decode(out);
}

const configured = (env: Env) => !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
const connection = (env: Env) => env.DB.prepare(`SELECT * FROM drive_connection WHERE id = 'main'`).first<Connection>();
const RECONNECT = 'Google Drive needs to be connected again. Go to Settings → Google Drive.';

/** Access tokens last an hour; keep them in memory only. */
const tokens = new Map<string, { token: string; expires: number }>();

async function accessToken(env: Env): Promise<string> {
  const conn = configured(env) ? await connection(env) : null;
  if (!conn) throw new HttpError(409, 'Google Drive is not connected. Go to Settings → Google Drive.');
  const hit = tokens.get(conn.refresh_token);
  if (hit && hit.expires > Date.now()) return hit.token;
  let refresh: string;
  try {
    refresh = await decrypt(env, conn.refresh_token);
  } catch {
    throw new HttpError(409, RECONNECT); // the client secret was changed
  }
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID!, client_secret: env.GOOGLE_CLIENT_SECRET!, refresh_token: refresh, grant_type: 'refresh_token' }),
  });
  const data = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string };
  if (!res.ok || !data.access_token) {
    if (data.error === 'invalid_grant') throw new HttpError(409, RECONNECT);
    console.error('Google token refresh failed', res.status, data.error);
    throw new HttpError(502, 'Google did not accept the Drive sign-in. Check the two Google keys in Cloudflare.');
  }
  tokens.clear();
  tokens.set(conn.refresh_token, { token: data.access_token, expires: Date.now() + ((data.expires_in ?? 3600) - 120) * 1000 });
  return data.access_token;
}

// ───────────── Google requests ─────────────
async function google(env: Env, url: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${await accessToken(env)}`);
  const res = await fetch(url, { ...init, headers });
  if (res.ok) return res;
  const err = (await res.json().catch(() => ({}))) as { error?: { message?: string; errors?: { reason?: string }[] } };
  const reason = err.error?.errors?.[0]?.reason ?? '';
  // Never pass Google's 401 on: the app would treat it as being signed out of Zen Task.
  if (res.status === 401) {
    tokens.clear();
    throw new HttpError(409, 'Google asked to sign in again. Try once more; if it keeps happening, reconnect in Settings → Google Drive.');
  }
  if (res.status === 404) throw new HttpError(404, 'That file or folder is no longer in Google Drive');
  if (res.status === 429 || /rateLimit/i.test(reason)) throw new HttpError(429, 'Google Drive is busy. Try again in a moment.');
  if (reason === 'storageQuotaExceeded') throw new HttpError(400, 'Google Drive is full. Free up some space and try again.');
  if (res.status === 403) throw new HttpError(403, err.error?.message || "You don't have permission to do that in Google Drive");
  console.error('Google Drive error', res.status, reason, err.error?.message);
  throw new HttpError(res.status >= 500 ? 502 : 400, err.error?.message || 'Google Drive returned an error');
}

const json = async <T>(env: Env, path: string, init: { method?: string; body?: unknown } = {}) =>
  (await (
    await google(env, `${API}${path}`, {
      method: init.method,
      headers: init.body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    })
  ).json()) as T;

const safeId = (id: string | undefined | null) => {
  if (!id || !/^[\w-]{1,200}$/.test(id)) throw new HttpError(400, 'Unknown file');
  return id;
};
const cleanName = (v: unknown) => {
  const name = typeof v === 'string' ? v.trim() : '';
  if (!name) throw new HttpError(400, 'Enter a name');
  if (name.length > 250) throw new HttpError(400, 'That name is too long');
  return name;
};
/** Quote a value for Drive's search syntax. */
const quote = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
const list = (env: Env, params: Record<string, string>) =>
  json<{ files: DriveFile[]; nextPageToken?: string }>(env, `/files?${new URLSearchParams({ fields: `nextPageToken,files(${FIELDS})`, pageSize: '100', ...params })}`);

/** Create a file, or replace the content of `fileId`, streaming the request body to Google. */
async function putFile(c: Context<AppEnv>, meta: Record<string, unknown>, type: string, fileId?: string) {
  const start = await google(c.env, `${UPLOAD}${fileId ? `/${fileId}` : ''}?uploadType=resumable&fields=${encodeURIComponent(FIELDS)}`, {
    method: fileId ? 'PATCH' : 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': type },
    body: JSON.stringify(meta),
  });
  const session = start.headers.get('Location');
  if (!session) throw new HttpError(502, 'Google Drive did not accept the upload');
  const res = await google(c.env, session, { method: 'PUT', headers: { 'Content-Type': type }, body: c.req.raw.body ?? '' });
  return (await res.json()) as DriveFile;
}

/** Find one of Zen Task's folders (by its hidden marker, so renaming it is fine, or by name), or create it. */
async function ensureFolder(env: Env, marker: string, name: string, parent: string) {
  const byMarker = await list(env, { q: `appProperties has { key='zentask_folder' and value=${quote(marker)} } and trashed = false`, pageSize: '1' });
  if (byMarker.files[0]) return byMarker.files[0].id;
  const byName = await list(env, { q: `name = ${quote(name)} and mimeType = '${FOLDER}' and ${quote(parent)} in parents and trashed = false`, pageSize: '1' });
  if (byName.files[0]) return byName.files[0].id;
  const made = await json<DriveFile>(env, '/files?fields=id', { method: 'POST', body: { name, mimeType: FOLDER, parents: [parent], appProperties: { zentask_folder: marker } } });
  return made.id;
}

const invoiceFile = async (env: Env, id: string) =>
  (await list(env, { q: `appProperties has { key='zentask_invoice' and value=${quote(id)} } and trashed = false`, pageSize: '1' })).files[0] ?? null;

// ───────────── Routes (mounted at /api/drive, signed-in users only) ─────────────
export const drive = new Hono<AppEnv>();

drive.use('*', async (c, next) => {
  if (c.get('user').role !== 'admin') throw new HttpError(403, 'Only admins can use Google Drive');
  await next();
});

drive.get('/status', async (c) => {
  const conn = configured(c.env) ? await connection(c.env) : null;
  return c.json({ configured: configured(c.env), connected: !!conn, email: conn?.email ?? null, connected_at: conn?.connected_at ?? null, connected_by: conn?.connected_by ?? null });
});

const redirectUri = (c: Context<AppEnv>) => `${new URL(c.req.url).origin}/api/drive/callback`;
const cookiePath = '/api/drive';

drive.get('/connect', (c) => {
  if (!configured(c.env)) return c.redirect('/settings?tab=drive&result=keys');
  const state = b64(crypto.getRandomValues(new Uint8Array(24))).replace(/\W/g, '');
  setCookie(c, STATE_COOKIE, state, { httpOnly: true, secure: new URL(c.req.url).protocol === 'https:', sameSite: 'Lax', path: cookiePath, maxAge: 600 });
  const q = new URLSearchParams({
    client_id: c.env.GOOGLE_CLIENT_ID!,
    redirect_uri: redirectUri(c),
    response_type: 'code',
    scope: SCOPE,
    access_type: 'offline',
    prompt: 'consent select_account',
    state,
  });
  return c.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${q}`);
});

drive.get('/callback', async (c) => {
  const done = (result: string) => c.redirect(`/settings?tab=drive&result=${result}`);
  const expected = getCookie(c, STATE_COOKIE);
  deleteCookie(c, STATE_COOKIE, { path: cookiePath });
  if (!configured(c.env)) return done('keys');
  if (!expected || c.req.query('state') !== expected) return done('expired');
  const code = c.req.query('code');
  if (!code) return done('cancelled');
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({ code, client_id: c.env.GOOGLE_CLIENT_ID!, client_secret: c.env.GOOGLE_CLIENT_SECRET!, redirect_uri: redirectUri(c), grant_type: 'authorization_code' }),
  });
  const t = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; scope?: string; error?: string };
  if (!res.ok || !t.access_token || !t.refresh_token) {
    console.error('Google sign-in failed', res.status, t.error);
    return done('failed');
  }
  if (!(t.scope ?? '').split(' ').includes(SCOPE)) return done('permission');
  const about = await fetch(`${API}/about?fields=user(emailAddress)`, { headers: { Authorization: `Bearer ${t.access_token}` } });
  if (!about.ok) {
    console.error('Google Drive check failed', about.status, await about.text());
    return done('failed');
  }
  const { user } = (await about.json()) as { user: { emailAddress: string } };
  await c.env.DB.prepare(
    `INSERT INTO drive_connection (id, email, refresh_token, connected_by, connected_at) VALUES ('main', ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET email = excluded.email, refresh_token = excluded.refresh_token, connected_by = excluded.connected_by, connected_at = excluded.connected_at`,
  )
    .bind(user.emailAddress, await encrypt(c.env, t.refresh_token), c.get('user').name, now())
    .run();
  return done('connected');
});

drive.delete('/connection', async (c) => {
  const conn = await connection(c.env);
  if (conn) {
    // Also withdraw the permission at Google. If that fails, the token is still forgotten here.
    try {
      await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', body: new URLSearchParams({ token: await decrypt(c.env, conn.refresh_token) }) });
    } catch (e) {
      console.error('Could not revoke the Google token', e);
    }
    await c.env.DB.prepare(`DELETE FROM drive_connection WHERE id = 'main'`).run();
    tokens.clear();
  }
  return c.json({ ok: true });
});

const SORT: Record<string, string> = { name: 'folder,name_natural', newest: 'folder,modifiedTime desc', oldest: 'folder,modifiedTime', largest: 'folder,quotaBytesUsed desc' };
const TYPE: Record<string, string> = {
  folder: `mimeType = '${FOLDER}'`,
  pdf: "mimeType = 'application/pdf'",
  image: "mimeType contains 'image/'",
  video: "mimeType contains 'video/'",
  document: "(mimeType = 'application/vnd.google-apps.document' or mimeType = 'application/msword' or mimeType contains 'application/vnd.openxmlformats-officedocument.wordprocessingml' or mimeType = 'text/plain')",
  sheet: "(mimeType = 'application/vnd.google-apps.spreadsheet' or mimeType = 'application/vnd.ms-excel' or mimeType contains 'application/vnd.openxmlformats-officedocument.spreadsheetml' or mimeType = 'text/csv')",
  slides: "(mimeType = 'application/vnd.google-apps.presentation' or mimeType = 'application/vnd.ms-powerpoint' or mimeType contains 'application/vnd.openxmlformats-officedocument.presentationml')",
};

drive.get('/files', async (c) => {
  const { folder, view, q, page, folders, type, sort } = c.req.query();
  const search = q?.trim();
  const params: Record<string, string> = { orderBy: 'folder,name_natural' };
  if (search) params.q = `name contains ${quote(search)} and trashed = false`;
  else if (view === 'all') Object.assign(params, { q: `mimeType != '${FOLDER}' and trashed = false`, orderBy: 'modifiedTime desc' });
  else if (view === 'shared') params.q = 'sharedWithMe = true and trashed = false';
  else if (view === 'trash') Object.assign(params, { q: 'trashed = true', orderBy: 'modifiedTime desc' });
  else params.q = `${quote(safeId(folder || 'root'))} in parents and trashed = false`;
  if (folders) params.q += ` and mimeType = '${FOLDER}'`;
  else if (type && Object.hasOwn(TYPE, type)) params.q += ` and ${TYPE[type]}`;
  if (sort && Object.hasOwn(SORT, sort)) params.orderBy = SORT[sort];
  if (page) params.pageToken = page;
  const r = await list(c.env, params);
  return c.json({ files: r.files, next: r.nextPageToken ?? null });
});

/** The folders above (and including) a folder, top first. */
drive.get('/path/:id', async (c) => {
  const path: { id: string; name: string }[] = [];
  let id: string | undefined = safeId(c.req.param('id'));
  for (let i = 0; id && i < 25; i++) {
    const f: DriveFile = await json<DriveFile>(c.env, `/files/${id}?fields=id,name,parents`).catch((e) => {
      if (path.length) return { id: '', name: '', mimeType: '' }; // a parent we can't see (shared folder)
      throw e;
    });
    if (!f.id) break;
    path.unshift({ id: f.id, name: f.name });
    id = f.parents?.[0];
  }
  return c.json(path);
});

drive.post('/folders', async (c) => {
  const b = await c.req.json<{ name?: string; parent?: string }>();
  return c.json(await json(c.env, `/files?fields=${encodeURIComponent(FIELDS)}`, { method: 'POST', body: { name: cleanName(b.name), mimeType: FOLDER, parents: [safeId(b.parent || 'root')] } }));
});

drive.post('/upload', async (c) => {
  const type = c.req.header('Content-Type') || 'application/octet-stream';
  return c.json(await putFile(c, { name: cleanName(c.req.query('name')), parents: [safeId(c.req.query('folder') || 'root')] }, type));
});

drive.patch('/files/:id', async (c) => {
  const id = safeId(c.req.param('id'));
  const b = await c.req.json<{ name?: string; parent?: string }>();
  const q = new URLSearchParams({ fields: FIELDS });
  if (b.parent) {
    const current = await json<DriveFile>(c.env, `/files/${id}?fields=parents`);
    q.set('addParents', safeId(b.parent));
    if (current.parents?.length) q.set('removeParents', current.parents.join(','));
  }
  return c.json(await json(c.env, `/files/${id}?${q}`, { method: 'PATCH', body: b.name === undefined ? {} : { name: cleanName(b.name) } }));
});

for (const [path, trashed] of [['trash', true], ['restore', false]] as const) {
  drive.post(`/files/:id/${path}`, async (c) => c.json(await json(c.env, `/files/${safeId(c.req.param('id'))}?fields=id,name,trashed`, { method: 'PATCH', body: { trashed } })));
}

drive.post('/files/:id/copy', async (c) => {
  const id = safeId(c.req.param('id'));
  const f = await json<DriveFile>(c.env, `/files/${id}?fields=name`);
  return c.json(await json(c.env, `/files/${id}/copy?fields=${encodeURIComponent(FIELDS)}`, { method: 'POST', body: { name: `Copy of ${f.name}`.slice(0, 250) } }));
});

const GOOGLE_TYPE = 'application/vnd.google-apps.';
const OFFICE = 'application/vnd.openxmlformats-officedocument.';
/** Google's own files have no bytes of their own: they download as the matching Office file, as in Google Drive. */
const EXPORT: Record<string, { type: string; ext: string }> = {
  document: { type: `${OFFICE}wordprocessingml.document`, ext: 'docx' },
  spreadsheet: { type: `${OFFICE}spreadsheetml.sheet`, ext: 'xlsx' },
  presentation: { type: `${OFFICE}presentationml.presentation`, ext: 'pptx' },
  drawing: { type: 'application/pdf', ext: 'pdf' },
};
const exportOf = (f: DriveFile) => {
  const e = EXPORT[f.mimeType.slice(GOOGLE_TYPE.length)];
  if (!e) throw new HttpError(400, 'This can only be opened in Google Drive');
  return e;
};
const exportUrl = (id: string, type: string) => `${API}/files/${id}/export?mimeType=${encodeURIComponent(type)}`;

drive.get('/files/:id/download', async (c) => {
  const id = safeId(c.req.param('id'));
  const f = await json<DriveFile>(c.env, `/files/${id}?fields=id,name,mimeType`);
  if (f.mimeType === FOLDER) throw new HttpError(400, 'Folders can be downloaded in Google Drive');
  const ex = f.mimeType.startsWith(GOOGLE_TYPE) ? exportOf(f) : null;
  const res = await google(c.env, ex ? exportUrl(id, ex.type) : `${API}/files/${id}?alt=media`);
  const name = ex ? `${f.name}.${ex.ext}` : f.name;
  // Always an attachment, so an HTML or SVG file can't run inside Zen Task.
  return new Response(res.body, {
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${name.replace(/[^\x20-\x7e]|["\\%]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (x) => `%${x.charCodeAt(0).toString(16)}`)}`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    },
  });
});

/**
 * A file's content for the preview. Only types that can't run code in Zen Task are served: text is always sent as
 * plain text, and everything except PDF is sandboxed (Chrome's PDF viewer doesn't work in a sandbox).
 */
drive.get('/files/:id/view', async (c) => {
  const id = safeId(c.req.param('id'));
  const f = await json<DriveFile>(c.env, `/files/${id}?fields=id,name,mimeType`);
  const native = f.mimeType.startsWith(GOOGLE_TYPE);
  if (native) exportOf(f);
  const type = native || f.mimeType === 'application/pdf'
    ? 'application/pdf'
    : /^(image|video|audio)\/[\w.+-]+$/.test(f.mimeType)
      ? f.mimeType
      : /^text\/|^application\/(json|xml|javascript|x-javascript|sql|x-sh|x-yaml)$/.test(f.mimeType)
        ? 'text/plain; charset=utf-8'
        : null;
  if (!type) throw new HttpError(415, "This type of file can't be previewed here");
  const range = native ? undefined : c.req.header('Range');
  const res = await google(c.env, native ? exportUrl(id, type) : `${API}/files/${id}?alt=media`, { headers: range ? { Range: range } : undefined });
  const headers = new Headers({ 'Content-Type': type, 'Content-Disposition': 'inline', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' });
  if (type !== 'application/pdf') headers.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src data:; media-src 'self'; sandbox");
  for (const h of ['Content-Length', 'Content-Range', 'Accept-Ranges']) if (res.headers.get(h)) headers.set(h, res.headers.get(h)!);
  return new Response(res.body, { status: res.status, headers });
});

/** Google's own picture of the first page, for files a browser can't show (Word, Excel, HEIC photos…). */
drive.get('/files/:id/thumb', async (c) => {
  const f = await json<{ thumbnailLink?: string }>(c.env, `/files/${safeId(c.req.param('id'))}?fields=thumbnailLink`);
  const url = f.thumbnailLink ? new URL(f.thumbnailLink.replace(/=s\d+$/, '=s1600')) : null;
  if (!url || url.protocol !== 'https:' || !/(^|\.)(google|googleusercontent)\.com$/.test(url.hostname)) throw new HttpError(404, 'No preview');
  const res = await google(c.env, url.href);
  const type = res.headers.get('Content-Type') ?? '';
  if (!/^image\/(png|jpeg|webp|gif)/.test(type)) throw new HttpError(404, 'No preview');
  return new Response(res.body, { headers: { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' } });
});

// ───────────── Invoices ─────────────
drive.get('/invoices/:id', async (c) => {
  if (!configured(c.env) || !(await connection(c.env))) return c.json({ connected: false, file: null });
  return c.json({ connected: true, file: await invoiceFile(c.env, safeId(c.req.param('id'))) });
});

/** Save the PDF in the request body to Invoices / <client> / <year> in My Drive. Saving again replaces the same file. */
drive.post('/invoices/:id', async (c) => {
  const inv = await getRow<Invoice & { invoice_date: string }>(c.env, 'invoices', safeId(c.req.param('id')));
  if (!inv) throw new HttpError(404, 'Invoice not found');
  const snap = (inv.client_snapshot ?? {}) as Record<string, string>;
  const client = (snap.business_name || snap.client_name || 'No client').trim();
  const name = `${inv.invoice_number || 'Invoice'} - ${client}.pdf`;
  const existing = await invoiceFile(c.env, inv.id);
  if (existing) return c.json(await putFile(c, { name }, 'application/pdf', existing.id));
  const key = inv.client_id || 'none';
  const year = inv.invoice_date.slice(0, 4);
  const invoices = await ensureFolder(c.env, 'invoices', 'Invoices', 'root');
  const clientFolder = await ensureFolder(c.env, `client:${key}`, client, invoices);
  const folder = await ensureFolder(c.env, `year:${key}:${year}`, year, clientFolder);
  return c.json(await putFile(c, { name, parents: [folder], appProperties: { zentask_invoice: inv.id } }, 'application/pdf'));
});
