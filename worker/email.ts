// Email through the two Hostinger mailboxes: accounts@ for invoices and payments, services@ for everything else.
// Cloudflare can't connect to Hostinger's mail servers, so each email is posted, signed, to relay/zentask-mail.php
// on the Hostinger website, which sends it from the mailbox and keeps a copy in its Sent folder.
import { Hono } from 'hono';
import type { AppEnv, Env } from './env';
import { HttpError, now, uid } from './env';
import { deleteSecret, getSecret, setSecret } from './secrets';
import { senderOf, type EmailSettings, type MailboxId } from '../src/lib/mailText';
import relayTemplate from '../relay/zentask-mail.php';

export const RELAY_VERSION = relayTemplate.match(/MAIL_VERSION = '([\d.]+)'/)?.[1] ?? '0';
const MAX_ATTACHMENT = 10 * 1024 * 1024;

export interface SendEmailInput {
  mailbox?: MailboxId;
  to: string;
  cc?: string;
  subject: string;
  text: string;
  client_id?: string | null;
  invoice_id?: string | null;
  attachments?: { filename: string; content: string; type?: string }[]; // base64
  /** Invoices attached to an email that isn't about just one of them: they are marked as sent too */
  invoice_ids?: string[];
}

/** The email may or may not have gone out (the connection dropped at the wrong moment). Never retry these automatically. */
export class UnsureError extends HttpError {}

const splitAddresses = (s?: string) => (s || '').split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);
const isEmail = (s: string) => /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(s);
const isBox = (s: unknown): s is MailboxId => s === 'accounts' || s === 'services';
const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b as ArrayBuffer)].map((x) => x.toString(16).padStart(2, '0')).join('');
const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function textToHtml(text: string, brandColor?: string) {
  const color = /^#[0-9a-f]{3,8}$/i.test(brandColor ?? '') ? brandColor : '#66106f';
  const body = escapeHtml(text)
    .replace(/(https?:\/\/[^\s<]+)/g, `<a href="$1" style="color:${color}">$1</a>`)
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 14px">${p.replace(/\n/g, '<br>')}</p>`)
    .join('');
  return `<!doctype html><html><body style="margin:0;background:#f5f3f7;padding:24px 12px;font-family:Segoe UI,Helvetica,Arial,sans-serif;color:#1f1724">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center">
<table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:#fff;border-radius:12px;overflow:hidden;border:1px solid #ece6f0">
<tr><td style="background:${color};height:6px"></td></tr>
<tr><td style="padding:28px 28px 12px;font-size:15px;line-height:1.6">${body}</td></tr>
<tr><td style="padding:0 28px 24px;font-size:12px;color:#8a7f91">Zenthoz Technologies · Consult. Craft. Conquer.</td></tr>
</table></td></tr></table></body></html>`;
}

export async function mailSettings(env: Env) {
  const res = await env.DB.prepare(`SELECT key, value FROM settings WHERE key IN ('email','branding')`).all<{ key: string; value: string }>();
  const get = (k: string) => JSON.parse(res.results.find((r) => r.key === k)?.value ?? '{}');
  return { email: get('email') as EmailSettings, color: get('branding').primary_color as string | undefined };
}

export function checkRelayUrl(url: string) {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new HttpError(400, 'Enter the full address of the mail file, e.g. https://zenthoz.com/zentask-mail.php');
  }
  // Mailbox passwords travel to this address, so it must be encrypted (localhost is for testing).
  if (u.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(u.hostname)) throw new HttpError(400, 'The address must start with https://');
  return u.toString();
}

async function callRelay(env: Env, url: string | undefined, payload: Record<string, unknown>) {
  const secret = await getSecret(env, 'relay_key');
  if (!url || !secret) throw new HttpError(503, 'Email is not set up yet. Go to Settings → Email.');
  const body = JSON.stringify(payload);
  const ts = String(Math.floor(Date.now() / 1000));
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = hex(await crypto.subtle.sign('HMAC', key, enc.encode(`${ts}.${body}`)));
  let res: Response, text: string;
  try {
    // redirect: 'manual' so a password is never passed on to another address
    res = await fetch(checkRelayUrl(url), {
      method: 'POST', body, redirect: 'manual', signal: AbortSignal.timeout(60_000),
      headers: { 'Content-Type': 'application/json', 'X-Zentask-Timestamp': ts, 'X-Zentask-Signature': sig, 'User-Agent': 'zentask/1.0' },
    });
    text = await res.text();
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new UnsureError(502, 'Hostinger did not answer in time. The email may or may not have gone out: check the Sent folder before sending again.');
  }
  let data: { ok?: boolean; error?: string; unsure?: boolean; message?: string };
  try {
    data = JSON.parse(text);
  } catch {
    if (res.status === 504 || res.status === 524) throw new UnsureError(502, 'Hostinger took too long. Check the Sent folder before sending again.');
    throw new HttpError(502, `The mail file did not answer properly (HTTP ${res.status}). Check that it is uploaded at the address in Settings → Email.`);
  }
  if (res.status === 401) throw new HttpError(502, `The mail file refused the request (${data.error}). Download it again in Settings → Email and replace the one on Hostinger.`);
  if (!data.ok) {
    if (data.unsure) throw new UnsureError(502, `The connection dropped while sending (${data.error}). Check the Sent folder before sending again.`);
    throw new HttpError(502, data.error || 'Unknown error from Hostinger');
  }
  return data;
}

export async function sendEmail(env: Env, by: string, input: SendEmailInput, cfg?: Awaited<ReturnType<typeof mailSettings>>) {
  const box: MailboxId = isBox(input.mailbox) ? input.mailbox : input.invoice_id ? 'accounts' : 'services';
  const to = splitAddresses(input.to);
  const cc = splitAddresses(input.cc);
  if (!to.length || ![...to, ...cc].every(isEmail)) throw new HttpError(400, 'Enter valid email address(es)');
  if (!input.subject?.trim()) throw new HttpError(400, 'Subject is required');
  if (!input.text?.trim()) throw new HttpError(400, 'The message is empty');
  const attachments = (input.attachments ?? []).filter((a) => a?.content).slice(0, 10).map((a) => ({ filename: a.filename || 'document.pdf', type: a.type || 'application/pdf', content: a.content.replace(/^data:[^,]*,/, '') }));
  if (attachments.reduce((s, a) => s + a.content.length * 0.75, 0) > MAX_ATTACHMENT) throw new HttpError(400, 'The attachments are larger than 10 MB together');

  const { email, color } = cfg ?? (await mailSettings(env));
  const sender = senderOf(email, box);
  const password = await getSecret(env, `mailbox:${box}`);
  const log = (status: 'sent' | 'failed', error: string | null) =>
    env.DB.prepare(
      `INSERT INTO message_log (id, channel, client_id, invoice_id, recipient, subject, body, status, error, created_by, created_at, mailbox)
       VALUES (?, 'email', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(uid('msg_'), input.client_id ?? null, input.invoice_id ?? null, [...to, ...cc].join(', '), input.subject.trim(), input.text, status, error, by, now(), sender.from_email);

  try {
    if (!password) throw new HttpError(503, `No password is saved for ${sender.from_email}. Add it in Settings → Email.`);
    await callRelay(env, email.relay_url, {
      action: 'send', password, from: { name: sender.from_name, email: sender.from_email }, reply_to: sender.reply_to,
      to, cc, subject: input.subject.trim(), text: input.text, html: textToHtml(input.text, color),
      attachments,
    });
  } catch (err) {
    const message = (err as Error).message;
    await log('failed', message).run();
    if (err instanceof UnsureError) throw err;
    throw new HttpError(err instanceof HttpError ? err.status : 502, `Email not sent: ${message}`);
  }
  const done = [log('sent', null)];
  for (const id of new Set([input.invoice_id, ...(input.invoice_ids ?? []).slice(0, 10)]))
    if (id) done.push(env.DB.prepare(`UPDATE invoices SET sent_at = ?, status = CASE WHEN status = 'draft' THEN 'sent' ELSE status END, updated_at = ? WHERE id = ?`).bind(now(), now(), id));
  await env.DB.batch(done);
  return { ok: true };
}

// ───────────── Setup routes (/api/email/*) ─────────────
export const email = new Hono<AppEnv>();

email.post('/send', async (c) => c.json(await sendEmail(c.env, c.get('user').name, await c.req.json())));

email.get('/status', async (c) => {
  const [{ email: cfg }, saved] = await Promise.all([
    mailSettings(c.env),
    c.env.DB.prepare('SELECT name, updated_at FROM app_secrets').all<{ name: string; updated_at: string }>(),
  ]);
  const at = (n: string) => saved.results.find((r) => r.name === n)?.updated_at ?? null;
  return c.json({
    can_store: !!c.env.GOOGLE_CLIENT_SECRET,
    relay_url: cfg.relay_url ?? '',
    relay_downloaded: !!at('relay_key'),
    accounts: at('mailbox:accounts'),
    services: at('mailbox:services'),
    ready: !!(cfg.relay_url && at('relay_key') && at('mailbox:accounts') && at('mailbox:services')),
  });
});

/** The mail file with this app's key filled in. The key is made the first time and stays the same after that. */
email.get('/relay-file', async (c) => {
  let key = await getSecret(c.env, 'relay_key');
  if (!key) {
    key = hex(crypto.getRandomValues(new Uint8Array(32)));
    await setSecret(c.env, 'relay_key', key, c.get('user').name);
  }
  return new Response(relayTemplate.replace('__MAIL_KEY__', key), {
    headers: { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="zentask-mail.php"', 'Cache-Control': 'no-store' },
  });
});

email.put('/mailbox/:box', async (c) => {
  const box = c.req.param('box');
  if (!isBox(box)) throw new HttpError(404, 'Unknown mailbox');
  const { password } = await c.req.json<{ password?: string }>();
  if (!password) throw new HttpError(400, 'Enter the mailbox password');
  await setSecret(c.env, `mailbox:${box}`, password, c.get('user').name);
  return c.json({ ok: true });
});
email.delete('/mailbox/:box', async (c) => {
  const box = c.req.param('box');
  if (!isBox(box)) throw new HttpError(404, 'Unknown mailbox');
  await deleteSecret(c.env, `mailbox:${box}`);
  return c.json({ ok: true });
});

/** Signs in to the mailbox. With `to`, also sends a short test email there. */
email.post('/test/:box', async (c) => {
  const box = c.req.param('box');
  if (!isBox(box)) throw new HttpError(404, 'Unknown mailbox');
  const { to } = await c.req.json<{ to?: string }>();
  const cfg = await mailSettings(c.env);
  const sender = senderOf(cfg.email, box);
  if (to) {
    await sendEmail(c.env, c.get('user').name, { mailbox: box, to, subject: 'Test email from Zen Task', text: `This is a test email from Zen Task, sent from ${sender.from_email}.\n\n${sender.signature}` }, cfg);
    return c.json({ message: `Test email sent to ${to}` });
  }
  const password = await getSecret(c.env, `mailbox:${box}`);
  if (!password) throw new HttpError(400, `Save the password for ${sender.from_email} first`);
  await callRelay(c.env, cfg.email.relay_url, { action: 'verify', from: { email: sender.from_email }, password });
  return c.json({ message: `Signed in to ${sender.from_email}` });
});
