// OpenRouter: the key is stored encrypted (worker/secrets.ts); used only when someone clicks an AI button.
import { Hono } from 'hono';
import type { AppEnv, Env } from './env';
import { HttpError, now } from './env';
import { deleteSecret, getSecret, setSecret } from './secrets';

const API = 'https://openrouter.ai/api/v1';
export const DEFAULT_MODEL = 'openrouter/auto';
export const ai = new Hono<AppEnv>();

async function call<T>(key: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, {
      method: body ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(60_000),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    });
  } catch {
    throw new HttpError(502, 'OpenRouter did not answer in time. Try again.');
  }
  const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
  // Never pass 401 on: the app would treat it as being signed out of Zen Task.
  if (res.status === 401) throw new HttpError(400, 'OpenRouter did not accept this key. Check it, or make a new one.');
  if (res.status === 402) throw new HttpError(400, 'Your OpenRouter account is out of credit.');
  if (res.status === 429) throw new HttpError(429, 'OpenRouter is busy or your limit is reached. Try again in a moment.');
  if (!res.ok || data.error) throw new HttpError(502, `OpenRouter: ${data.error?.message ?? `error ${res.status}`}`);
  return data as T;
}
const keyInfo = async (key: string) => {
  const { data } = await call<{ data: { usage?: number; limit?: number | null; limit_remaining?: number | null } }>(key, '/key');
  return { usage: data.usage ?? 0, limit: data.limit ?? null, remaining: data.limit_remaining ?? null };
};
const model = async (env: Env) => {
  const row = await env.DB.prepare(`SELECT value FROM settings WHERE key = 'ai'`).first<{ value: string }>();
  return (row && (JSON.parse(row.value).model as string)) || DEFAULT_MODEL;
};

ai.get('/status', async (c) => {
  const [m, key] = await Promise.all([model(c.env), getSecret(c.env, 'openrouter_key')]);
  if (!key) return c.json({ connected: false, model: m });
  try {
    return c.json({ connected: true, model: m, ...(await keyInfo(key)) });
  } catch (e) {
    return c.json({ connected: true, model: m, error: (e as Error).message });
  }
});
ai.put('/key', async (c) => {
  const { key } = await c.req.json<{ key?: string }>();
  const k = (key ?? '').trim();
  if (!/^[\x21-\x7e]{10,300}$/.test(k)) throw new HttpError(400, 'Paste the whole OpenRouter key');
  await keyInfo(k); // only a working key is saved
  await setSecret(c.env, 'openrouter_key', k, c.get('user').name);
  return c.json({ ok: true });
});
ai.delete('/key', async (c) => {
  await deleteSecret(c.env, 'openrouter_key');
  return c.json({ ok: true });
});
ai.put('/model', async (c) => {
  const { model: m } = await c.req.json<{ model?: string }>();
  if (!/^[\w~./:-]{3,120}$/.test(m ?? '')) throw new HttpError(400, 'Choose a model');
  await c.env.DB.prepare(`INSERT INTO settings (key, value, updated_at) VALUES ('ai', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`).bind(JSON.stringify({ model: m }), now()).run();
  return c.json({ ok: true });
});
ai.get('/models', async (c) => {
  const res = await fetch(`${API}/models`, { cf: { cacheTtl: 3600, cacheEverything: true } });
  if (!res.ok) throw new HttpError(502, 'Could not load the list of models');
  const { data } = (await res.json()) as { data: { id: string; name: string; pricing?: { prompt?: string; completion?: string } }[] };
  return c.json(data.map((m) => ({ id: m.id, name: m.name, input: Number(m.pricing?.prompt) * 1e6, output: Number(m.pricing?.completion) * 1e6 })), 200, { 'Cache-Control': 'private, max-age=3600' });
});

/** Drafts a plan from its title and notes. Nothing is saved: the person checks and edits it first. */
ai.post('/plan', async (c) => {
  const b = await c.req.json<{ title?: string; details?: string }>();
  const title = (b.title ?? '').trim().slice(0, 300);
  if (!title) throw new HttpError(400, 'Write a title first');
  const key = await getSecret(c.env, 'openrouter_key');
  if (!key) throw new HttpError(400, 'Add your OpenRouter key in Settings → AI first');
  const r = await call<{ choices?: { message?: { content?: string } }[] }>(key, '/chat/completions', {
    model: await model(c.env),
    max_tokens: 3000,
    messages: [
      { role: 'system', content: 'You help Zenthoz Technologies, a small web and digital marketing agency, plan its own work. Reply with only a JSON object: {"details": string, "outcome": string, "steps": string[]}. details: what needs to be done, 1 to 3 plain sentences that keep every fact the user gave. outcome: one sentence saying what is true when it is finished; do not invent numbers. steps: 3 to 7 short, concrete actions in order. Simple English.' },
      { role: 'user', content: `Title: ${title}\nNotes: ${(b.details ?? '').slice(0, 3000) || '(none)'}` },
    ],
  });
  const text = r.choices?.[0]?.message?.content ?? '';
  try {
    const p = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
    const str = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, 2000) : '');
    return c.json({ details: str(p.details), outcome: str(p.outcome), steps: (Array.isArray(p.steps) ? p.steps : []).map(str).filter(Boolean).slice(0, 10) });
  } catch {
    throw new HttpError(502, 'The AI answer could not be read. Try again, or pick another model in Settings → AI.');
  }
});
