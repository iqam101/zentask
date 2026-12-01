export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  EMAIL?: SendEmail;
  APP_NAME: string;
  CRM_URL: string;
}

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: string;
}

export type AppEnv = { Bindings: Env; Variables: { user: SessionUser } };

export const now = () => new Date().toISOString();
export const today = () => new Date().toISOString().slice(0, 10);
export const uid = (prefix = '') =>
  prefix + crypto.randomUUID().replace(/-/g, '').slice(0, 20);

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
