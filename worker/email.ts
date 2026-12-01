import type { Env, SessionUser } from './env';
import { HttpError, now } from './env';
import { insertRow, updateRow, getRow } from './crud';

export interface SendEmailInput {
  to: string;
  cc?: string;
  subject: string;
  text: string;
  html?: string;
  client_id?: string | null;
  invoice_id?: string | null;
  attachment?: { filename: string; content: string; type?: string } | null; // base64
}

const splitAddresses = (s?: string) =>
  (s || '')
    .split(/[,;\s]+/)
    .map((x) => x.trim())
    .filter(Boolean);
const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function textToHtml(text: string, brandColor = '#66106f') {
  const body = escapeHtml(text)
    .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="color:' + brandColor + '">$1</a>')
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 14px">${p.replace(/\n/g, '<br>')}</p>`)
    .join('');
  return `<!doctype html><html><body style="margin:0;background:#f5f3f7;padding:24px 12px;font-family:Segoe UI,Helvetica,Arial,sans-serif;color:#1f1724">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center">
<table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:#fff;border-radius:12px;overflow:hidden;border:1px solid #ece6f0">
<tr><td style="background:${brandColor};height:6px"></td></tr>
<tr><td style="padding:28px 28px 12px;font-size:15px;line-height:1.6">${body}</td></tr>
<tr><td style="padding:0 28px 24px;font-size:12px;color:#8a7f91">Zenthoz Technologies · Consult. Craft. Conquer.</td></tr>
</table></td></tr></table></body></html>`;
}

export async function sendEmail(env: Env, user: SessionUser, input: SendEmailInput) {
  const to = splitAddresses(input.to);
  const cc = splitAddresses(input.cc);
  if (!to.length || ![...to, ...cc].every(isEmail)) throw new HttpError(400, 'Enter valid email address(es)');
  if (!input.subject?.trim()) throw new HttpError(400, 'Subject is required');
  if (!env.EMAIL) throw new HttpError(503, 'Email is not configured on this deployment (send_email binding missing)');

  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = 'email'").first<{ value: string }>();
  const cfg = row ? JSON.parse(row.value) : {};
  const brandRow = await env.DB.prepare("SELECT value FROM settings WHERE key = 'branding'").first<{ value: string }>();
  const brand = brandRow ? JSON.parse(brandRow.value) : {};
  const fromEmail = cfg.from_email || 'accounts@zenthoz.com';
  const fromName = cfg.from_name || 'Zenthoz Technologies';

  const message: Parameters<SendEmail['send']>[0] = {
    from: { email: fromEmail, name: fromName },
    to,
    subject: input.subject.trim(),
    text: input.text,
    html: input.html || textToHtml(input.text, brand.primary_color),
  } as Parameters<SendEmail['send']>[0];
  const m = message as unknown as Record<string, unknown>;
  if (cc.length) m.cc = cc;
  if (cfg.bcc_self) m.bcc = [fromEmail];
  if (cfg.reply_to) m.replyTo = cfg.reply_to;
  if (input.attachment?.content) {
    m.attachments = [
      {
        // Send binary bytes rather than a base64 string, so no provider-side decoding is assumed.
        content: Uint8Array.from(atob(input.attachment.content.replace(/^data:[^,]+,/, '')), (ch) => ch.charCodeAt(0)),
        filename: input.attachment.filename || 'invoice.pdf',
        type: input.attachment.type || 'application/pdf',
        disposition: 'attachment',
      },
    ];
  }

  try {
    const res = (await env.EMAIL.send(message)) as unknown as { messageId?: string } | undefined;
    await insertRow(env, 'message_log', {
      channel: 'email',
      client_id: input.client_id,
      invoice_id: input.invoice_id,
      recipient: [...to, ...cc].join(', '),
      subject: input.subject,
      body: input.text,
      status: 'sent',
      created_by: user.name,
    });
    if (input.invoice_id) {
      const inv = await getRow<{ status: string }>(env, 'invoices', input.invoice_id);
      if (inv) await updateRow(env, 'invoices', input.invoice_id, { sent_at: now(), ...(inv.status === 'draft' ? { status: 'sent' } : {}) });
    }
    return { ok: true, messageId: res?.messageId ?? null };
  } catch (err) {
    const e = err as Error & { code?: string };
    await insertRow(env, 'message_log', {
      channel: 'email',
      client_id: input.client_id,
      invoice_id: input.invoice_id,
      recipient: [...to, ...cc].join(', '),
      subject: input.subject,
      body: input.text,
      status: 'failed',
      error: `${e.code ?? ''} ${e.message}`.trim(),
      created_by: user.name,
    });
    const hint =
      e.code === 'E_SENDER_NOT_VERIFIED' || e.code === 'E_SENDER_DOMAIN_NOT_CONFIGURED' || e.code === 'E_SENDER_DOMAIN_NOT_AVAILABLE'
        ? ' — onboard zenthoz.com in Cloudflare Email Service first (see README).'
        : '';
    throw new HttpError(502, `Email not sent: ${e.message}${hint}`);
  }
}
