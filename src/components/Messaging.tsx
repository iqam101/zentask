import { useEffect, useRef, useState } from 'react';
import { Copy, ExternalLink, Paperclip, Send, X } from 'lucide-react';
import { api, db } from '@/lib/api';
import { waNumber } from '@/lib/format';
import { useSettings } from '@/lib/settings';
import type { Client } from '@/lib/types';
import { senderOf, type MailboxId } from '@/lib/mailText';
import { Button, Field, Input, Modal, Select, Textarea, Toggle, useAction, useToast } from './ui';

export interface EmailDraft {
  to: string;
  cc?: string;
  subject: string;
  body: string;
  mailbox?: MailboxId;
}
export interface EmailTemplate { label: string; withInvoices?: boolean; make: () => { subject: string; body: string; mailbox: MailboxId } }

/** A file offered on the email. `get` makes its contents (base64) only when the email is sent. */
export interface EmailFile { id: string; filename: string; on: boolean; get: () => Promise<string>; invoiceId?: string }
const MAX_FILES = 10 * 1024 * 1024;

const readFile = (f: File) =>
  new Promise<string>((ok, fail) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).slice(String(r.result).indexOf(',') + 1));
    r.onerror = () => fail(new Error(`Could not read ${f.name}`));
    r.readAsDataURL(f);
  });

/** The first line of a message ("Dear …,") and the rest of it. */
function splitGreeting(text: string) {
  const i = text.indexOf('\n');
  return i < 0 ? { greeting: text, rest: '' } : { greeting: text.slice(0, i).trim(), rest: text.slice(i).replace(/^\n{1,2}/, '') };
}

/** Draft → preview → send from the accounts@ or services@ mailbox. */
export function EmailDialog({
  open,
  onClose,
  initial,
  client,
  clientId,
  invoiceId,
  templates,
  files,
  onSent,
}: {
  open: boolean;
  onClose: () => void;
  initial: EmailDraft;
  /** Gives the address, CC and greeting saved for this client, and lets them be saved */
  client?: Client | null;
  clientId?: string | null;
  invoiceId?: string | null;
  /** Ready-made texts to start from */
  templates?: EmailTemplate[];
  /** Files that can go with it, e.g. invoice PDFs */
  files?: EmailFile[];
  onSent?: () => void;
}) {
  const settings = useSettings();
  const start = () => {
    const { greeting, rest } = splitGreeting(initial.body);
    return { ...initial, to: client?.email_to || initial.to, cc: client?.email_cc || initial.cc || '', greeting: client?.email_greeting || greeting, body: rest };
  };
  const [draft, setDraft] = useState(start);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [uploads, setUploads] = useState<File[]>([]);
  const [remember, setRemember] = useState(false);
  const [preview, setPreview] = useState(false);
  const [template, setTemplate] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const { busy, run } = useAction();
  const toast = useToast();

  useEffect(() => {
    if (open) {
      setDraft(start());
      setPicked(new Set((files ?? []).filter((f) => f.on).map((f) => f.id)));
      setUploads([]);
      setRemember(false);
      setPreview(false);
      setTemplate('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const box: MailboxId = draft.mailbox ?? 'services';
  const { from_email: from, from_name: fromName } = senderOf(settings?.email, box);
  const pickTemplate = (label: string) => {
    setTemplate(label);
    const t = templates?.find((x) => x.label === label);
    const next = t ? t.make() : initial;
    setDraft({ ...draft, subject: next.subject, mailbox: next.mailbox, body: splitGreeting(next.body).rest });
    // Payment emails normally go with the invoices they ask for
    if (t) setPicked(new Set(t.withInvoices ? (files ?? []).map((f) => f.id) : []));
  };
  const text = `${draft.greeting.trim()}\n\n${draft.body}`.trim();
  const chosen = (files ?? []).filter((f) => picked.has(f.id));
  const names = [...chosen.map((f) => f.filename), ...uploads.map((f) => f.name)];
  const changed = !!client && (draft.to.trim() !== (client.email_to || client.email || '') || (draft.cc ?? '').trim() !== (client.email_cc || '') || draft.greeting.trim() !== (client.email_greeting || splitGreeting(initial.body).greeting));

  const addFiles = (list: FileList | null) =>
    run(async () => {
      const next = [...uploads, ...Array.from(list ?? [])];
      if (next.reduce((n, f) => n + f.size, 0) > MAX_FILES) throw new Error('The files are larger than 10 MB together. Share a Drive link instead.');
      if (next.length + chosen.length > 10) throw new Error('An email can have up to 10 files');
      setUploads(next);
    });

  const send = () =>
    run(async () => {
      const attachments: { filename: string; type: string; content: string }[] = [];
      for (const f of chosen) attachments.push({ filename: f.filename, type: 'application/pdf', content: await f.get() });
      for (const f of uploads) attachments.push({ filename: f.name, type: f.type || 'application/octet-stream', content: await readFile(f) });
      await api('/email/send', {
        body: { mailbox: box, to: draft.to, cc: draft.cc, subject: draft.subject, text, client_id: clientId, invoice_id: invoiceId, invoice_ids: chosen.map((f) => f.invoiceId).filter(Boolean), attachments },
      });
      // The email has gone: a problem saving the defaults must not look like a failed send.
      if (remember && client) {
        const to = draft.to.trim();
        await db.update('clients', client.id, { email_to: to === (client.email || '') ? null : to, email_cc: draft.cc?.trim() || null, email_greeting: draft.greeting.trim() || null }).catch(() => toast('Email sent, but the defaults were not saved', 'err'));
      }
      onSent?.();
      onClose();
    }, `Email sent to ${draft.to}`);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={preview ? 'Check before sending' : 'Email client'}
      size="lg"
      footer={
        preview ? (
          <>
            <Button variant="secondary" onClick={() => setPreview(false)}>Back to edit</Button>
            <Button loading={busy} onClick={send} icon={<Send className="h-4 w-4" />}>Send email</Button>
          </>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
            <Button onClick={() => setPreview(true)} disabled={!draft.to.trim() || !draft.subject.trim()}>Preview</Button>
          </>
        )
      }
    >
      {!preview ? (
        <div className="space-y-3">
          {!!templates?.length && (
            <Field label="Start from" hint="Choosing another one replaces the subject, message and attached invoices">
              <Select value={template} onChange={(e) => pickTemplate(e.target.value)} placeholder="Blank email" options={templates.map((t) => ({ value: t.label, label: t.label }))} />
            </Field>
          )}
          <Field label="From">
            <Select value={box} onChange={(e) => setDraft({ ...draft, mailbox: e.target.value as MailboxId })} options={(['accounts', 'services'] as const).map((b) => ({ value: b, label: `${senderOf(settings?.email, b).from_name} <${senderOf(settings?.email, b).from_email}>` }))} />
          </Field>
          <Field label="To" hint="Separate several addresses with commas">
            <Input type="text" inputMode="email" value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} placeholder="client@example.com" />
          </Field>
          <Field label="CC">
            <Input value={draft.cc ?? ''} onChange={(e) => setDraft({ ...draft, cc: e.target.value })} />
          </Field>
          <Field label="Subject">
            <Input value={draft.subject} onChange={(e) => setDraft({ ...draft, subject: e.target.value })} />
          </Field>
          <Field label="Greeting" hint="How the email addresses the client, e.g. Dear Ms Perera,">
            <Input value={draft.greeting} onChange={(e) => setDraft({ ...draft, greeting: e.target.value })} />
          </Field>
          {changed && <Toggle checked={remember} onChange={setRemember} label={<span className="text-sm">Use this address, CC and greeting for {client!.client_name} from now on</span>} />}
          <Field label="Message">
            <Textarea rows={12} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} />
          </Field>
          <div>
            <span className="label">Attachments</span>
            <div className="space-y-2">
              {(files ?? []).map((f) => (
                <Toggle key={f.id} checked={picked.has(f.id)} onChange={(on) => setPicked((s) => { const n = new Set(s); on ? n.add(f.id) : n.delete(f.id); return n; })} label={<span className="inline-flex min-w-0 items-center gap-1 break-all text-sm"><Paperclip className="h-3.5 w-3.5 shrink-0" />{f.filename}</span>} />
              ))}
              {uploads.map((f, i) => (
                <div key={i} className="flex items-center gap-2 text-sm"><Paperclip className="h-3.5 w-3.5 shrink-0" /><span className="break-all">{f.name}</span><button onClick={() => setUploads(uploads.filter((_, k) => k !== i))} aria-label={`Remove ${f.name}`} className="rounded p-1 text-ink-faint hover:bg-red-50 hover:text-red-600"><X className="h-3.5 w-3.5" /></button></div>
              ))}
              <Button size="sm" variant="secondary" icon={<Paperclip className="h-3.5 w-3.5" />} onClick={() => fileInput.current?.click()}>Attach a file</Button>
              <input ref={fileInput} type="file" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <dl className="grid grid-cols-[70px_1fr] gap-y-1 text-sm">
            <dt className="text-ink-faint">From</dt><dd>{fromName} &lt;{from}&gt;</dd>
            <dt className="text-ink-faint">To</dt><dd className="break-all">{draft.to}</dd>
            {draft.cc && (<><dt className="text-ink-faint">CC</dt><dd className="break-all">{draft.cc}</dd></>)}
            <dt className="text-ink-faint">Subject</dt><dd className="font-medium">{draft.subject}</dd>
            {names.length > 0 && (<><dt className="text-ink-faint">Attached</dt><dd>{names.map((n, i) => <span key={i} className="flex items-center gap-1 break-all"><Paperclip className="h-3.5 w-3.5 shrink-0" />{n}</span>)}</dd></>)}
          </dl>
          <div className="rounded-xl border border-[#e6e1e9] bg-[#f5f3f7] p-3">
            <div className="overflow-hidden rounded-lg border border-[#e6e1e9] bg-white">
              <div className="h-1.5" style={{ background: settings?.branding.primary_color || '#66106f' }} />
              <div className="whitespace-pre-wrap break-words px-4 py-4 text-sm leading-relaxed">{text}</div>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}

/** Prepare a WhatsApp message: edit, copy, or open it in WhatsApp (web or app). */
export function WhatsAppDialog({
  open,
  onClose,
  phone,
  initial,
  clientId,
  invoiceId,
  onOpened,
}: {
  open: boolean;
  onClose: () => void;
  phone?: string | null;
  initial: string;
  clientId?: string | null;
  invoiceId?: string | null;
  onOpened?: () => void;
}) {
  const [text, setText] = useState(initial);
  const [number, setNumber] = useState(waNumber(phone));
  const toast = useToast();

  useEffect(() => {
    if (open) {
      setText(initial);
      setNumber(waNumber(phone));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const log = () => db.create('message_log', { channel: 'whatsapp', client_id: clientId, invoice_id: invoiceId, recipient: number, body: text, status: 'prepared' }).catch(() => {});

  const copy = async () => {
    await navigator.clipboard.writeText(text);
    toast('Message copied');
  };

  const openWa = () => {
    log();
    window.open(`https://wa.me/${waNumber(number)}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
    onOpened?.();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="WhatsApp message"
      size="lg"
      footer={
        <>
          <Button variant="secondary" icon={<Copy className="h-4 w-4" />} onClick={copy}>Copy</Button>
          <Button variant="success" icon={<ExternalLink className="h-4 w-4" />} onClick={openWa} disabled={!waNumber(number)}>Open in WhatsApp</Button>
        </>
      }
    >
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-3">
          <Field label="WhatsApp number" hint="Country code + number, e.g. 94771234567">
            <Input value={number} onChange={(e) => setNumber(e.target.value)} inputMode="tel" />
          </Field>
          <Field label="Message">
            <Textarea rows={14} value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
        </div>
        <div>
          <span className="label">Preview</span>
          <div className="rounded-xl bg-[#e5ddd5] p-3">
            <div className="ml-auto max-w-[95%] whitespace-pre-wrap break-words rounded-lg rounded-tr-none bg-[#dcf8c6] px-3 py-2 text-[13px] leading-snug text-[#111] shadow-sm">
              {renderWa(text)}
            </div>
          </div>
          <p className="mt-2 text-xs text-ink-faint">Attach the invoice PDF in WhatsApp after it opens (download it first from the invoice page).</p>
        </div>
      </div>
    </Modal>
  );
}

/** Render WhatsApp *bold* and _italic_ markers. */
function renderWa(text: string) {
  const parts = text.split(/(\*[^*\n]+\*|_[^_\n]+_)/g);
  return parts.map((p, i) =>
    p.startsWith('*') && p.endsWith('*') && p.length > 2 ? <strong key={i}>{p.slice(1, -1)}</strong> : p.startsWith('_') && p.endsWith('_') && p.length > 2 ? <em key={i}>{p.slice(1, -1)}</em> : p,
  );
}
