export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  APP_NAME: string;
  APP_URL: string;
  CRM_URL: string;
  /** For Settings → Cloudflare usage */
  CF_ACCOUNT_ID: string;
  D1_DATABASE_ID: string;
  /** Google Drive sign-in: Worker secrets, set in the Cloudflare dashboard. */
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
}

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: string;
}

export type AppEnv = { Bindings: Env; Variables: { user: SessionUser } };

export const now = () => new Date().toISOString();
/** Today's date in Sri Lanka (UTC+5:30), so dues turn overdue at local midnight. */
export const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
/** Upper bound for due dates in the current month. The whole month counts as due. */
export const monthEnd = () => `${today().slice(0, 7)}-31`;
export const uid = (prefix = '') =>
  prefix + crypto.randomUUID().replace(/-/g, '').slice(0, 20);

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
