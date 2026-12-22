import { useEffect, useState } from 'react';
import { Copy, ExternalLink, Paperclip, Send } from 'lucide-react';
import { api, db } from '@/lib/api';
import { waNumber } from '@/lib/format';
import { useSettings } from '@/lib/settings';
import { senderOf, type MailboxId } from '@/lib/mailText';
import { Button, Field, Input, Modal, Select, Textarea, Toggle, useAction, useToast } from './ui';

export interface EmailDraft {
  to: string;
  cc?: string;
  subject: string;
  body: string;
  mailbox?: MailboxId;
}
export interface EmailTemplate { label: string; make: () => { subject: string; body: string; mailbox: MailboxId } }

/** Draft → preview → send from the accounts@ or services@ mailbox. `getAttachment` renders the PDF when sending. */
export function EmailDialog({
  open,
  onClose,
  initial,
  clientId,
  invoiceId,
  templates,
  attachmentName,
  getAttachment,
  onSent,
}: {
  open: boolean;
  onClose: () => void;
  initial: EmailDraft;
  clientId?: string | null;
  invoiceId?: string | null;
  /** Ready-made texts to start from */
  templates?: EmailTemplate[];
  attachmentName?: string;
  getAttachment?: () => Promise<string>;
  onSent?: () => void;
}) {
  const settings = useSettings();
  const [draft, setDraft] = useState(initial);
  const [attach, setAttach] = useState(!!getAttachment);
  const [preview, setPreview] = useState(false);
  const { busy, run } = useAction();

  useEffect(() => {
    if (open) {
      setDraft(initial);
      setAttach(!!getAttachment);
      setPreview(false);
      setTemplate('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const [template, setTemplate] = useState('');
  const box: MailboxId = draft.mailbox ?? 'services';
  const { from_email: from, from_name: fromName } = senderOf(settings?.email, box);
  const pickTemplate = (label: string) => {
    setTemplate(label);
    const t = templates?.find((x) => x.label === label);
    setDraft({ ...draft, ...(t ? t.make() : { subject: initial.subject, body: initial.body, mailbox: initial.mailbox }) });
  };

  const send = () =>
    run(async () => {
      const attachment = attach && getAttachment ? { filename: attachmentName || 'document.pdf', content: await getAttachment(), type: 'application/pdf' } : null;
      await api('/email/send', {
        body: { mailbox: box, to: draft.to, cc: draft.cc, subject: draft.subject, text: draft.body, client_id: clientId, invoice_id: invoiceId, attachment },
      });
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
            <Field label="Start from" hint="Choosing another one replaces the subject and message">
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
          <Field label="Message">
            <Textarea rows={12} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} />
          </Field>
          {getAttachment && <Toggle checked={attach} onChange={setAttach} label={<span className="inline-flex items-center gap-1"><Paperclip className="h-3.5 w-3.5" />Attach {attachmentName}</span>} />}
        </div>
      ) : (
        <div className="space-y-3">
          <dl className="grid grid-cols-[70px_1fr] gap-y-1 text-sm">
            <dt className="text-ink-faint">From</dt><dd>{fromName} &lt;{from}&gt;</dd>
            <dt className="text-ink-faint">To</dt><dd className="break-all">{draft.to}</dd>
            {draft.cc && (<><dt className="text-ink-faint">CC</dt><dd className="break-all">{draft.cc}</dd></>)}
            <dt className="text-ink-faint">Subject</dt><dd className="font-medium">{draft.subject}</dd>
            {attach && getAttachment && (<><dt className="text-ink-faint">Attached</dt><dd className="inline-flex items-center gap-1"><Paperclip className="h-3.5 w-3.5" />{attachmentName}</dd></>)}
          </dl>
          <div className="rounded-xl border border-[#e6e1e9] bg-[#f5f3f7] p-3">
            <div className="overflow-hidden rounded-lg border border-[#e6e1e9] bg-white">
              <div className="h-1.5" style={{ background: settings?.branding.primary_color || '#66106f' }} />
              <div className="whitespace-pre-wrap break-words px-4 py-4 text-sm leading-relaxed">{draft.body}</div>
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
