import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { HardDrive, KeyRound, Plus, Trash2, UserCheck, UserX } from 'lucide-react';
import { api } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import type { DriveStatus } from '@/lib/drive';
import { useAuth, type User } from '@/lib/auth';
import { fmtDate } from '@/lib/format';
import { saveSetting, useSettings } from '@/lib/settings';
import type { AppSettings } from '@/lib/types';
import { Badge, Button, Card, Field, Input, Modal, PageHeader, Spinner, Tabs, Textarea, Toggle, useAction } from '@/components/ui';

type Tab = 'account' | 'admins' | 'branding' | 'invoice' | 'email' | 'drive' | 'dashboard';

export default function SettingsPage() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'account';
  return (
    <div>
      <PageHeader title="Settings" />
      <Tabs<Tab> full
        className="mb-4"
        value={tab}
        onChange={(t) => setParams({ tab: t }, { replace: true })}
        tabs={[
          { value: 'account', label: 'My account' },
          { value: 'admins', label: 'Admins' },
          { value: 'branding', label: 'Branding & bank' },
          { value: 'invoice', label: 'Invoices' },
          { value: 'email', label: 'Email' },
          { value: 'drive', label: 'Google Drive' },
          { value: 'dashboard', label: 'Dashboard' },
        ]}
      />
      {tab === 'account' && <Account />}
      {tab === 'admins' && <Admins />}
      {tab === 'branding' && <BrandingSettings />}
      {tab === 'invoice' && <InvoiceSettingsForm />}
      {tab === 'email' && <EmailSettingsForm />}
      {tab === 'drive' && <DriveSettings />}
      {tab === 'dashboard' && <DashboardSettingsForm />}
    </div>
  );
}

function Account() {
  const { user, setUser } = useAuth();
  const [name, setName] = useState(user?.name ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const { busy, run } = useAction();

  const save = () =>
    run(async () => {
      if (next && next !== confirm) throw new Error('New passwords do not match');
      const r = await api<{ user: User }>('/auth/me', { method: 'PATCH', body: { name, email, current_password: current || undefined, new_password: next || undefined } });
      setUser(r.user);
      setCurrent('');
      setNext('');
      setConfirm('');
    }, 'Account updated');

  const changingSecret = email.trim().toLowerCase() !== user?.email.toLowerCase() || !!next;
  return (
    <Card className="max-w-xl p-4 md:p-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Login email"><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="New password" hint="At least 8 characters. Leave empty to keep the current one."><Input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} /></Field>
        <Field label="Confirm new password"><Input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} /></Field>
        {changingSecret && (
          <Field label="Current password" hint="Needed to change your email or password" className="sm:col-span-2"><Input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} /></Field>
        )}
      </div>
      <div className="mt-4 flex justify-end"><Button loading={busy} onClick={save}>Save changes</Button></div>
    </Card>
  );
}

interface AdminRow { id: string; email: string; name: string; is_active: number; last_login_at: string | null; created_at: string }

function Admins() {
  const { user } = useAuth();
  const [rows, setRows] = useState<AdminRow[] | null>(null);
  const [editing, setEditing] = useState<{ id?: string; name: string; email: string; password: string } | null>(null);
  const { busy, run } = useAction();
  const load = async () => setRows(await api<AdminRow[]>('/users'));
  useEffect(() => {
    load();
  }, []);

  const save = () =>
    run(async () => {
      const e = editing!;
      if (e.id) await api(`/users/${e.id}`, { method: 'PATCH', body: { name: e.name, email: e.email, password: e.password || undefined } });
      else await api('/users', { body: e });
      setEditing(null);
      load();
    }, 'Saved');

  if (!rows) return <Spinner />;
  return (
    <div className="max-w-2xl">
      <div className="mb-3 flex items-center justify-between">
        <p className="text-sm text-ink-soft">Admins can see and change everything, and can reset each other's login.</p>
        <Button icon={<Plus className="h-4 w-4" />} onClick={() => setEditing({ name: '', email: '', password: '' })}>Add admin</Button>
      </div>
      <Card className="divide-y divide-[#efecf1]">
        {rows.map((r) => (
          <div key={r.id} className="flex items-center gap-3 px-4 py-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-100 font-semibold text-brand-800">{r.name[0]?.toUpperCase()}</div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 font-medium">{r.name}{r.id === user?.id && <Badge tone="brand">You</Badge>}{!r.is_active && <Badge>Disabled</Badge>}</div>
              <div className="truncate text-xs text-ink-faint">{r.email} · last sign-in {r.last_login_at ? fmtDate(r.last_login_at) : 'never'}</div>
            </div>
            <Button size="icon" variant="ghost" title="Edit / reset password" onClick={() => setEditing({ id: r.id, name: r.name, email: r.email, password: '' })}><KeyRound className="h-4 w-4" /></Button>
            {r.id !== user?.id && (
              <>
                <Button size="icon" variant="ghost" title={r.is_active ? 'Disable login' : 'Enable login'} onClick={() => run(async () => { await api(`/users/${r.id}`, { method: 'PATCH', body: { is_active: !r.is_active } }); load(); })}>
                  {r.is_active ? <UserX className="h-4 w-4" /> : <UserCheck className="h-4 w-4" />}
                </Button>
                <Button size="icon" variant="ghost" title="Delete" onClick={() => window.confirm(`Delete ${r.name}'s login?`) && run(async () => { await api(`/users/${r.id}`, { method: 'DELETE' }); load(); }, 'Deleted')}><Trash2 className="h-4 w-4 text-red-500" /></Button>
              </>
            )}
          </div>
        ))}
      </Card>
      <Modal open={!!editing} onClose={() => setEditing(null)} title={editing?.id ? 'Edit admin' : 'Add admin'} footer={<><Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button><Button loading={busy} onClick={save}>Save</Button></>}>
        {editing && (
          <div className="space-y-3">
            <Field label="Name"><Input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></Field>
            <Field label="Email"><Input type="email" value={editing.email} onChange={(e) => setEditing({ ...editing, email: e.target.value })} /></Field>
            <Field label={editing.id ? 'New password' : 'Password'} hint={editing.id ? 'Leave empty to keep the current password. Setting one signs them out everywhere.' : 'At least 8 characters'}>
              <Input type="password" autoComplete="new-password" value={editing.password} onChange={(e) => setEditing({ ...editing, password: e.target.value })} />
            </Field>
          </div>
        )}
      </Modal>
    </div>
  );
}

function useSection<K extends keyof AppSettings>(key: K) {
  const s = useSettings();
  const [v, setV] = useState<AppSettings[K] | null>(null);
  useEffect(() => {
    if (s && !v) setV(s[key]);
  }, [s, key, v]);
  return [v, setV] as const;
}

function BrandingSettings() {
  const [b, setB] = useSection('branding');
  const [bank, setBank] = useSection('bank');
  const { busy, run } = useAction();
  if (!b || !bank) return <Spinner />;
  const f = (k: keyof typeof b, label: string, opts: { area?: boolean; hint?: string } = {}) => (
    <Field label={label} hint={opts.hint} className={opts.area ? 'sm:col-span-2' : ''}>
      {opts.area ? <Textarea rows={3} value={b[k] ?? ''} onChange={(e) => setB({ ...b, [k]: e.target.value })} /> : <Input value={b[k] ?? ''} onChange={(e) => setB({ ...b, [k]: e.target.value })} />}
    </Field>
  );
  return (
    <div className="max-w-3xl space-y-4">
      <Card className="p-4 md:p-5">
        <h3 className="mb-3 font-semibold">Company details (invoice “From”)</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          {f('company_name', 'Company name')}
          {f('company_registration', 'Registration no.')}
          {f('company_email', 'Email')}
          {f('company_phone', 'Phone')}
          {f('company_website', 'Website')}
          <Field label="Brand colour"><div className="flex gap-2"><input type="color" value={b.primary_color || '#66106f'} onChange={(e) => setB({ ...b, primary_color: e.target.value })} className="h-10 w-12 rounded border border-[#e2dce7]" /><Input value={b.primary_color ?? ''} onChange={(e) => setB({ ...b, primary_color: e.target.value })} /></div></Field>
          {f('company_address', 'Address', { area: true })}
        </div>
      </Card>
      <Card className="p-4 md:p-5">
        <h3 className="mb-3 font-semibold">Header, footer & signature</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          {f('header_image_url', 'Header image URL', { hint: 'Default: /brand/header.jpg (the Zenthoz letterhead)' })}
          {f('footer_image_url', 'Footer image URL', { hint: 'Default: /brand/footer.jpg' })}
          {f('signature_image_url', 'Signature image URL', { hint: 'Optional transparent PNG' })}
          {f('logo_url', 'Logo URL')}
          {f('signatory_name', 'Signatory name')}
          {f('signatory_title', 'Signatory title')}
        </div>
        {b.header_image_url && <img src={b.header_image_url} alt="Header preview" className="mt-3 w-full rounded border" />}
        {b.footer_image_url && <img src={b.footer_image_url} alt="Footer preview" className="mt-2 w-full rounded border" />}
      </Card>
      <Card className="p-4 md:p-5">
        <h3 className="mb-3 font-semibold">Bank details (printed on invoices)</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          {(['bank', 'account_name', 'account_number', 'branch', 'swift'] as const).map((k) => (
            <Field key={k} label={{ bank: 'Bank', account_name: 'Account name', account_number: 'Account number', branch: 'Branch', swift: 'SWIFT (optional)' }[k]}>
              <Input value={bank[k] ?? ''} onChange={(e) => setBank({ ...bank, [k]: e.target.value })} />
            </Field>
          ))}
        </div>
      </Card>
      <div className="flex justify-end">
        <Button loading={busy} onClick={() => run(async () => { await saveSetting('branding', b); await saveSetting('bank', bank); }, 'Branding & bank saved')}>Save</Button>
      </div>
    </div>
  );
}

function InvoiceSettingsForm() {
  const [v, setV] = useSection('invoice');
  const { busy, run } = useAction();
  if (!v) return <Spinner />;
  return (
    <Card className="max-w-2xl p-4 md:p-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Invoice number prefix" hint={`Next: ${v.prefix || 'INV'}-${new Date().getFullYear()}-${String(v.next_number || 1).padStart(4, '0')}`}><Input value={v.prefix ?? ''} onChange={(e) => setV({ ...v, prefix: e.target.value })} /></Field>
        <Field label="Next invoice number"><Input type="number" value={v.next_number ?? 1} onChange={(e) => setV({ ...v, next_number: Number(e.target.value) })} /></Field>
        <Field label="Quotation prefix"><Input value={v.quote_prefix ?? ''} onChange={(e) => setV({ ...v, quote_prefix: e.target.value })} /></Field>
        <Field label="Next quotation number"><Input type="number" value={v.next_quote_number ?? 1} onChange={(e) => setV({ ...v, next_quote_number: Number(e.target.value) })} /></Field>
        <Field label="Days until due"><Input type="number" value={v.default_due_days ?? 7} onChange={(e) => setV({ ...v, default_due_days: Number(e.target.value) })} /></Field>
        <Field label="Currency"><Input value={v.currency ?? 'LKR'} onChange={(e) => setV({ ...v, currency: e.target.value.toUpperCase() })} /></Field>
        <Field label="Thank-you line" className="sm:col-span-2"><Input value={v.thank_you_note ?? ''} onChange={(e) => setV({ ...v, thank_you_note: e.target.value })} /></Field>
        <Field label="Default notes / terms" className="sm:col-span-2"><Textarea rows={4} value={v.terms ?? ''} onChange={(e) => setV({ ...v, terms: e.target.value })} /></Field>
      </div>
      <div className="mt-4 flex justify-end"><Button loading={busy} onClick={() => run(() => saveSetting('invoice', v), 'Invoice settings saved')}>Save</Button></div>
    </Card>
  );
}

function EmailSettingsForm() {
  const [v, setV] = useSection('email');
  const { busy, run } = useAction();
  if (!v) return <Spinner />;
  return (
    <div className="max-w-2xl space-y-4">
      <Card className="p-4 md:p-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Send from" hint="Must be on a domain onboarded to Cloudflare Email Service"><Input value={v.from_email ?? ''} onChange={(e) => setV({ ...v, from_email: e.target.value })} /></Field>
          <Field label="Sender name"><Input value={v.from_name ?? ''} onChange={(e) => setV({ ...v, from_name: e.target.value })} /></Field>
          <Field label="Replies go to"><Input value={v.reply_to ?? ''} onChange={(e) => setV({ ...v, reply_to: e.target.value })} /></Field>
          <div className="flex items-end pb-2"><Toggle checked={!!v.bcc_self} onChange={(x) => setV({ ...v, bcc_self: x })} label="BCC a copy to the sender address" /></div>
          <Field label="Signature" className="sm:col-span-2"><Textarea rows={5} value={v.signature ?? ''} onChange={(e) => setV({ ...v, signature: e.target.value })} /></Field>
        </div>
        <div className="mt-4 flex justify-end"><Button loading={busy} onClick={() => run(() => saveSetting('email', v), 'Email settings saved')}>Save</Button></div>
      </Card>
      <Card className="p-4 text-sm text-ink-soft">
        Emails are sent by Cloudflare Email Service. Before the first send, zenthoz.com must be onboarded:
        <code className="mt-2 block rounded bg-[#f5f3f6] p-2 text-xs">npx wrangler email sending enable zenthoz.com</code>
        If zenthoz.com's DNS is not on Cloudflare yet, move it there first (keep the Hostinger MX records so the accounts@ mailbox keeps receiving).
      </Card>
    </div>
  );
}

const DRIVE_RESULT: Record<string, string> = {
  connected: 'Google Drive is connected.',
  cancelled: 'Connecting was cancelled. Nothing was changed.',
  expired: 'That sign-in took too long or was opened twice. Please try again.',
  permission: 'Google Drive access was not ticked on the Google screen. Try again and allow it.',
  failed: 'Google did not accept the sign-in. Check that both Google keys in Cloudflare are correct, then try again.',
  keys: 'The two Google keys are not saved in Cloudflare yet.',
};

function DriveSettings() {
  const [params] = useSearchParams();
  const { data, error, reload } = useApi<DriveStatus>('/drive/status');
  const { busy, run } = useAction();
  const result = params.get('result');
  if (error) return <Card className="max-w-2xl p-4 text-sm text-red-600">{error}</Card>;
  if (!data) return <Spinner />;
  const connect = () => window.location.assign('/api/drive/connect');
  const disconnect = () =>
    window.confirm('Disconnect Google Drive? Your files stay in Google Drive, but Zen Task can no longer open them.') &&
    run(async () => {
      await api('/drive/connection', { method: 'DELETE' });
      reload();
    }, 'Google Drive disconnected');
  return (
    <Card className="max-w-2xl p-4 md:p-5">
      {result && DRIVE_RESULT[result] && (result !== 'connected' || data.connected) && (
        <p role="status" className={`mb-4 rounded-lg px-3 py-2 text-sm ${result === 'connected' ? 'bg-green-50 text-green-800' : 'bg-amber-50 text-amber-800'}`}>{DRIVE_RESULT[result]}</p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <HardDrive className="h-6 w-6 text-brand-500" />
        <div className="min-w-[200px] flex-1">
          <div className="flex items-center gap-2 font-medium">Google Drive <Badge tone={data.connected ? 'green' : 'gray'}>{data.connected ? 'Connected' : 'Not connected'}</Badge></div>
          <div className="truncate text-sm text-ink-soft">
            {data.connected ? `${data.email} · connected by ${data.connected_by} on ${fmtDate(data.connected_at)}` : 'Save invoices to Drive and manage your files in Zen Task.'}
          </div>
        </div>
        {data.connected ? (
          <>
            <Button variant="secondary" onClick={connect}>Change account</Button>
            <Button variant="danger" loading={busy} onClick={disconnect}>Disconnect</Button>
          </>
        ) : (
          <Button disabled={!data.configured} onClick={connect}>Connect Google Drive</Button>
        )}
      </div>
      {!data.configured && (
        <p className="mt-4 text-sm text-ink-soft">
          First add two secrets to the zentask worker in Cloudflare: <code>GOOGLE_CLIENT_ID</code> and <code>GOOGLE_CLIENT_SECRET</code>. Then refresh this page.
        </p>
      )}
      <p className="mt-4 text-xs text-ink-faint">All admins can see and change every file in the connected Drive.</p>
    </Card>
  );
}

function DashboardSettingsForm() {
  const settings = useSettings();
  const [currencies, setCurrencies] = useState('');
  const [clocks, setClocks] = useState('');
  const { busy, run } = useAction();
  useEffect(() => {
    if (!settings) return;
    setCurrencies((settings.dashboard?.currencies ?? ['USD', 'GBP', 'AED', 'EUR']).join(', '));
    setClocks((settings.dashboard?.clocks ?? ['America/Los_Angeles', 'Asia/Dubai', 'Europe/London', 'Europe/Berlin']).join(', '));
  }, [settings]);
  if (!settings) return <Spinner />;
  const list = (s: string) => s.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean);
  const save = () =>
    run(async () => {
      const zones = list(clocks);
      for (const z of zones) {
        try {
          new Intl.DateTimeFormat('en-US', { timeZone: z });
        } catch {
          throw new Error(`"${z}" is not a time zone. Use names like Asia/Dubai or Europe/London.`);
        }
      }
      await saveSetting('dashboard', { currencies: list(currencies).map((c) => c.toUpperCase()), clocks: zones });
    }, 'Dashboard updated');
  return (
    <Card className="max-w-2xl space-y-4 p-4">
      <Field label="Live rates — currencies" hint="Currency codes, shown as 1 USD = … LKR. Example: USD, GBP, AED, EUR">
        <Input value={currencies} onChange={(e) => setCurrencies(e.target.value)} />
      </Field>
      <Field label="World clocks — time zones" hint="Example: America/Los_Angeles, Asia/Dubai, Europe/London, Europe/Berlin. Leave empty to hide.">
        <Input value={clocks} onChange={(e) => setClocks(e.target.value)} />
      </Field>
      <Button loading={busy} onClick={save}>Save</Button>
    </Card>
  );
}
