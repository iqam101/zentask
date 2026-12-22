export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

let onUnauthorized: (() => void) | null = null;
export const setUnauthorizedHandler = (fn: () => void) => (onUnauthorized = fn);

// Pages opened again within a minute reuse what they just loaded, which saves database reads.
// Any change made here clears it, and an explicit reload always asks the server.
const KEEP_MS = 60_000;
const cache = new Map<string, { at: number; text: string }>();
let generation = 0;
const KEEP = /^\/(dashboard|receivables|invoices$|t\/|clients\/[^/]+\/overview$)/;

export function recent<T>(path: string): T | null {
  const hit = cache.get(path);
  return hit && Date.now() - hit.at < KEEP_MS ? (JSON.parse(hit.text) as T) : null;
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const write = !!opts.method && opts.method !== 'GET' ? true : opts.body !== undefined;
  const clear = () => { generation++; cache.clear(); };
  if (write) clear();
  const started = generation;
  const res = await fetch(`/api${path}`, {
    method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
    headers: opts.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    credentials: 'same-origin',
  });
  const text = await res.text().catch(() => '');
  if (write) clear();
  let data: unknown = {};
  try {
    data = JSON.parse(text);
    if (res.ok && !write && started === generation && KEEP.test(path)) cache.set(path, { at: Date.now(), text });
  } catch {
    /* not JSON */
  }
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/auth/login')) onUnauthorized?.();
    throw new ApiError(res.status, (data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

/** Generic table helpers (see worker/crud.ts for the allowed tables). */
export const db = {
  list: <T = any>(table: string, filters: Record<string, string | number | undefined> = {}) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(filters)) if (v !== undefined) q.set(k, String(v));
    const qs = q.toString();
    return api<T[]>(`/t/${table}${qs ? `?${qs}` : ''}`);
  },
  get: <T = any>(table: string, id: string) => api<T>(`/t/${table}/${id}`),
  create: <T = any>(table: string, body: Record<string, unknown>) => api<T>(`/t/${table}`, { body }),
  update: <T = any>(table: string, id: string, body: Record<string, unknown>) => api<T>(`/t/${table}/${id}`, { method: 'PATCH', body }),
  remove: (table: string, id: string) => api(`/t/${table}/${id}`, { method: 'DELETE' }),
};
