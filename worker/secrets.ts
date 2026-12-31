import type { Env } from './env';
import { HttpError, now } from './env';

// Values stored encrypted in D1 (AES-GCM). The key comes from the GOOGLE_CLIENT_SECRET Worker secret,
// so if that secret is changed, Drive must be connected again and the saved passwords entered again.
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function cipherKey(env: Env) {
  if (!env.GOOGLE_CLIENT_SECRET) throw new HttpError(503, 'The GOOGLE_CLIENT_SECRET secret is missing in Cloudflare, so nothing can be stored safely.');
  const raw = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`zentask-drive:${env.GOOGLE_CLIENT_SECRET}`));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
export async function encrypt(env: Env, text: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await cipherKey(env), new TextEncoder().encode(text));
  return `${b64(iv)}.${b64(new Uint8Array(data))}`;
}
export async function decrypt(env: Env, value: string) {
  const [iv, data] = value.split('.');
  const out = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await cipherKey(env), unb64(data));
  return new TextDecoder().decode(out);
}

export type SecretName = 'relay_key' | 'mailbox:accounts' | 'mailbox:services' | 'cloudflare_token' | 'openrouter_key' | 'demo_password' | 'meta' | 'google_stats';

/** The saved value, or '' when it is not set or can no longer be read. */
export async function getSecret(env: Env, name: SecretName) {
  const row = await env.DB.prepare('SELECT value FROM app_secrets WHERE name = ?').bind(name).first<{ value: string }>();
  if (!row) return '';
  try {
    return await decrypt(env, row.value);
  } catch {
    return '';
  }
}

export async function setSecret(env: Env, name: SecretName, value: string, by: string) {
  await env.DB.prepare(
    `INSERT INTO app_secrets (name, value, updated_by, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(name) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
  )
    .bind(name, await encrypt(env, value), by, now())
    .run();
}

export const deleteSecret = (env: Env, name: SecretName) => env.DB.prepare('DELETE FROM app_secrets WHERE name = ?').bind(name).run();
