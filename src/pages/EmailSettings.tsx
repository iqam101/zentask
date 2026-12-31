import { useEffect, useState, type ReactNode } from 'react';
import { CheckCircle2, Circle, Download, Send } from 'lucide-react';
import { api } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { fmtDate } from '@/lib/format';
import { autoSettings, senderOf, type AutoEmails, type EmailSettings, type MailboxId, type Sender } from '@/lib/mailText';
import { saveSetting, useSettings } from '@/lib/settings';
import { ask, Badge, Button, Card, Field, Input, Modal, Spinner, Textarea, Toggle, useAction, useToast } from '@/components/ui';

interface Status { can_store: boolean; relay_url: string; relay_downloaded: boolean; accounts: string | null; services: string | null; ready: boolean }
interface Planned { client: string; to: string; cc?: string; mailbox: MailboxId; reason: string; subject: string; body: string }

const BOXES: { id: MailboxId; title: string; use: string }[] = [
  { id: 'accounts', title: 'Accounts mailbox', use: 'Invoices, payment reminders, payment links, monthly summaries and receipts' },
  { id: 'services', title: 'Services mailbox', use: 'Contracts, quotations and everything else' },
];

export default function EmailSettingsPage() {
  const settings = useSettings();
  const [v, setV] = useState<EmailSettings | null>(null);
  const { data: status, error, reload } = useApi<Status>('/email/status');
  useEffect(() => {
    if (settings && !v) setV(settings.email);
  }, [settings, v]);
  if (error) return <Card className="max-w-3xl p-4 text-sm text-red-600">{error}</Card>;
  if (!v || !status) return <Spinner />;
  const save = async (next: EmailSettings) => {
    setV(next);
    await saveSetting('email', next);
    reload();
  };
  return (
    <div className="max-w-3xl space-y-4">
      <Connection v={v} setV={setV} save={save} status={status} reload={reload} />
      {BOXES.map((b) => <Mailbox key={b.id} box={b} v={v} setV={setV} save={save} status={status} reload={reload} />)}
      <Automatic v={v} setV={setV} save={save} ready={status.ready} />
    </div>
  );
}

interface Part { v: EmailSettings; setV: (v: EmailSettings) => void; save: (v: EmailSettings) => Promise<void>; status: Status; reload: () => void }

const Step = ({ done, children }: { done: boolean; children: ReactNode }) => (
  <li className="flex gap-2">{done ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-label="Done" /> : <Circle className="mt-0.5 h-4 w-4 shrink-0 text-ink-faint" aria-label="To do" />}<div className="min-w-0 flex-1">{children}</div></li>
);

function Connection({ v, setV, save, status, reload }: Part) {
  const { busy, run } = useAction();
  return (
    <Card className="p-4 md:p-5">
      <div className="mb-1 flex items-center gap-2 font-semibold">Hostinger connection <Badge tone={status.ready ? 'green' : 'amber'}>{status.ready ? 'Set up' : 'Not finished'}</Badge></div>
      <p className="mb-4 text-sm text-ink-soft">Emails go out from your own Hostinger mailboxes, and a copy is kept in each mailbox's Sent folder. Cloudflare can't reach Hostinger's mail servers directly, so a small file on your Hostinger website passes them on.</p>
      {!status.can_store && <p role="alert" className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">The GOOGLE_CLIENT_SECRET secret is missing in Cloudflare. It is needed to store the mailbox passwords safely.</p>}
      <ol className="space-y-4 text-sm">
        <Step done={status.relay_downloaded}>
          <div className="mb-2">Download the mail file. It holds a private key, so don't share it.</div>
          <Button size="sm" variant="secondary" disabled={!status.can_store} icon={<Download className="h-4 w-4" />} onClick={() => { window.location.assign('/api/email/relay-file'); setTimeout(reload, 1500); }}>Download zentask-mail.php</Button>
        </Step>
        <Step done={!!status.relay_url}>
          <div className="mb-2">In Hostinger, open <b>Websites → zenthoz.com → File Manager</b> and upload it to the <b>public_html</b> folder. Then save its address here.</div>
          <div className="flex flex-wrap gap-2">
            <Input className="min-w-[220px] flex-1" aria-label="Address of the mail file" value={v.relay_url ?? ''} placeholder="https://zenthoz.com/zentask-mail.php" onChange={(e) => setV({ ...v, relay_url: e.target.value.trim() })} />
            <Button loading={busy} disabled={!v.relay_url} onClick={() => run(() => save(v), 'Address saved')}>Save</Button>
          </div>
        </Step>
        <Step done={!!status.accounts && !!status.services}>Save the password of both mailboxes below, then click <b>Test sign-in</b> on each.</Step>
      </ol>
    </Card>
  );
}

function Mailbox({ box, v, setV, save, status, reload }: Part & { box: (typeof BOXES)[number] }) {
  const { user } = useAuth();
  const toast = useToast();
  const [password, setPassword] = useState('');
  const [to, setTo] = useState(user?.email ?? '');
  const { busy, run } = useAction();
  const s = senderOf(v, box.id);
  const own: Sender = (box.id === 'accounts' ? v : v.services) ?? {};
  const set = (patch: Sender) => setV(box.id === 'accounts' ? { ...v, ...patch } : { ...v, services: { ...v.services, ...patch } });
  const savedAt = status[box.id];
  const test = (address?: string) => run(async () => toast((await api<{ message: string }>(`/email/test/${box.id}`, { body: { to: address } })).message));
  return (
    <Card className="p-4 md:p-5">
      <div className="flex items-center gap-2 font-semibold">{box.title} <Badge tone={savedAt ? 'green' : 'gray'}>{savedAt ? 'Password saved' : 'No password yet'}</Badge></div>
      <p className="mb-3 text-sm text-ink-soft">{box.use}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Send from"><Input type="email" value={own.from_email ?? s.from_email} onChange={(e) => set({ from_email: e.target.value.trim() })} /></Field>
        <Field label="Sender name"><Input value={own.from_name ?? s.from_name} onChange={(e) => set({ from_name: e.target.value })} /></Field>
        <Field label="Replies go to"><Input type="email" value={own.reply_to ?? s.reply_to} onChange={(e) => set({ reply_to: e.target.value.trim() })} /></Field>
        <Field label="Signature" className="sm:col-span-2"><Textarea rows={4} value={own.signature ?? s.signature} onChange={(e) => set({ signature: e.target.value })} /></Field>
      </div>
      <div className="mt-3 flex justify-end"><Button loading={busy} onClick={() => run(() => save(v), 'Mailbox details saved')}>Save details</Button></div>
      <div className="mt-4 grid gap-3 border-t border-[#efecf1] pt-4 sm:grid-cols-2">
        <Field label="Mailbox password" hint={savedAt ? `Saved ${fmtDate(savedAt)}. Enter a new one only if you changed it in Hostinger.` : 'The password you use for this mailbox in Hostinger webmail. Stored encrypted.'}>
          <div className="flex gap-2">
            <Input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            <Button variant="secondary" loading={busy} disabled={!password} onClick={() => run(async () => { await api(`/email/mailbox/${box.id}`, { method: 'PUT', body: { password } }); setPassword(''); reload(); }, 'Password saved')}>Save</Button>
          </div>
        </Field>
        <Field label="Send a test email to">
          <div className="flex gap-2">
            <Input type="email" value={to} onChange={(e) => setTo(e.target.value)} />
            <Button variant="secondary" loading={busy} disabled={!savedAt || !to} onClick={() => test(to)}>Send</Button>
          </div>
        </Field>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" loading={busy} disabled={!savedAt} onClick={() => test()}>Test sign-in</Button>
        {savedAt && <Button size="sm" variant="ghost" onClick={async () => (await ask(`Remove the saved password for ${s.from_email}? Zen Task can't send from it until you add it again.`)) && run(async () => { await api(`/email/mailbox/${box.id}`, { method: 'DELETE' }); reload(); }, 'Password removed')}>Remove password</Button>}
      </div>
    </Card>
  );
}

function Automatic({ v, setV, save, ready }: Pick<Part, 'v' | 'setV' | 'save'> & { ready: boolean }) {
  const { busy, run } = useAction();
  const [plan, setPlan] = useState<{ emails: Planned[]; missing: string[] } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const saved = useSettings();
  const live = autoSettings(saved?.email).enabled;
  const a = autoSettings(v);
  const set = (patch: Partial<AutoEmails>) => setV({ ...v, auto: { ...a, ...patch } });
  const preview = (turnOn: boolean) =>
    run(async () => {
      setPlan(await api('/email/auto/preview', { body: v }));
      setConfirming(turnOn);
    });
  const num = (value: number, onChange: (n: number) => void, label: string, max: number) => (
    <input type="number" min={1} max={max} aria-label={label} className="input inline-block w-16 px-2 py-1 text-center" value={value || ''} onChange={(e) => onChange(Number(e.target.value))} />
  );
  const row = (key: 'before_due' | 'on_due' | 'overdue' | 'monthly' | 'receipt' | 'renewal', title: string, detail: ReactNode, from: MailboxId) => (
    <div className="flex items-start gap-3 py-3">
      <Toggle checked={a[key].on} onChange={(on) => set({ [key]: { ...a[key], on } } as Partial<AutoEmails>)} label={<span className="sr-only">{title}</span>} />
      <div className="min-w-0 flex-1 text-sm"><div className="font-medium">{title}</div><div className="text-ink-soft">{detail}</div></div>
      <Badge>{from}@</Badge>
    </div>
  );
  return (
    <Card className="p-4 md:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-1 items-center gap-2 font-semibold">Automatic emails <Badge tone={live ? 'green' : 'gray'}>{live ? 'On' : 'Off'}</Badge></div>
        {live ? (
          <Button variant="danger" loading={busy} onClick={() => run(() => save({ ...v, auto: { ...a, enabled: false } }), 'Automatic emails are off')}>Turn off</Button>
        ) : (
          <Button loading={busy} disabled={!ready} onClick={() => preview(true)}>Turn on</Button>
        )}
      </div>
      <p className="mt-1 text-sm text-ink-soft">Sent each morning at about 9:00 Sri Lanka time, to active clients with an email address. A client gets at most one payment reminder a day.{!ready && ' Finish the setup above to turn these on.'}</p>
      <div className="mt-2 divide-y divide-[#efecf1]">
        {row('before_due', 'Before the due date', <>{num(a.before_due.days, (days) => set({ before_due: { ...a.before_due, days } }), 'Days before the due date', 30)} days before a payment is due</>, 'accounts')}
        {row('on_due', 'On the due date', 'The morning a payment is due', 'accounts')}
        {row('overdue', 'Overdue payments', <>Every {num(a.overdue.every, (every) => set({ overdue: { ...a.overdue, every } }), 'Days between overdue reminders', 60)} days until it is paid</>, 'accounts')}
        {row('monthly', 'Monthly summary', <>On day {num(a.monthly.day, (day) => set({ monthly: { ...a.monthly, day } }), 'Day of the month', 28)} of each month: this month's charges and anything still open</>, 'accounts')}
        {row('receipt', 'Payment received', 'A thank-you the morning after you record a payment on an invoice', 'accounts')}
        {row('renewal', 'Contract ending', <>{num(a.renewal.days, (days) => set({ renewal: { ...a.renewal, days } }), 'Days before the contract ends', 120)} days before a fixed-term contract ends</>, 'services')}
      </div>
      <p className="mt-2 text-xs text-ink-faint">Automatic emails list the amounts, payment links and bank details, without a PDF. To leave a client out, open the client, click Edit and switch off Automatic emails.</p>
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        <Button variant="secondary" loading={busy} onClick={() => preview(false)}>Preview today's emails</Button>
        <Button loading={busy} onClick={() => run(() => save({ ...v, auto: { ...a, enabled: live } }), 'Automatic emails saved')}>Save</Button>
      </div>
      <Modal
        open={!!plan}
        onClose={() => setPlan(null)}
        size="lg"
        title={confirming ? 'Turn on automatic emails?' : 'What would go out now'}
        footer={
          confirming ? (
            <>
              <Button variant="secondary" onClick={() => setPlan(null)}>Cancel</Button>
              <Button loading={busy} icon={<Send className="h-4 w-4" />} onClick={() => run(async () => { await save({ ...v, auto: { ...a, enabled: true } }); setPlan(null); }, 'Automatic emails are on')}>Turn on</Button>
            </>
          ) : (
            <Button variant="secondary" onClick={() => setPlan(null)}>Close</Button>
          )
        }
      >
        {plan && (
          <div className="space-y-3 text-sm">
            <p className="text-ink-soft">{plan.emails.length ? `${confirming ? 'As things stand, the next morning run will send' : 'With these settings, today would send'} ${plan.emails.length} email${plan.emails.length === 1 ? '' : 's'}. Nothing has been sent.` : 'Nothing is due to be sent today.'}</p>
            {plan.emails.map((e, i) => (
              <details key={i} className="rounded-lg border border-[#e6e1e9] px-3 py-2">
                <summary className="cursor-pointer"><span className="font-medium">{e.client}</span> <Badge>{e.reason}</Badge><div className="break-all text-xs text-ink-faint">{e.subject} · to {e.to}{e.cc && `, CC ${e.cc}`} · from {e.mailbox}@</div></summary>
                <div className="mt-2 whitespace-pre-wrap break-words rounded bg-[#f5f3f6] p-3 text-ink-soft">{e.body}</div>
              </details>
            ))}
            {!!plan.missing.length && <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-800">No email address saved for: {plan.missing.join(', ')}. They won't get anything.</p>}
          </div>
        )}
      </Modal>
    </Card>
  );
}
