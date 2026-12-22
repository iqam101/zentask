import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Building2, ChevronRight, Plus, Search } from 'lucide-react';
import { db } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { money, todayISO } from '@/lib/format';
import type { Client, Contract, Payment } from '@/lib/types';
import { ClientLogo, LogoField } from '@/components/ClientLogo';
import { ClientStatusButton } from '@/components/ClientStatus';
import { Badge, Button, Card, Empty, Input, Modal, PageHeader, Spinner, Tabs, cx, useAction } from '@/components/ui';
import { RecordForm, type FieldDef } from '@/components/CrudList';

export const CLIENT_FIELDS: FieldDef[] = [
  { key: 'client_name', label: 'Contact name', required: true },
  { key: 'business_name', label: 'Business name' },
  { key: 'designation', label: 'Designation' },
  { key: 'nature_of_business', label: 'Nature of business' },
  { key: 'phone_number', label: 'Phone' },
  { key: 'phone_whatsapp', label: 'WhatsApp number', hint: 'With country code, e.g. 94771234567' },
  { key: 'email', label: 'Email (for invoices)', type: 'email' },
  { key: 'email_to', label: 'Send emails to (if different)', hint: 'Used instead of the email above. Separate several with commas' },
  { key: 'email_cc', label: 'Always CC', hint: 'Separate several with commas' },
  { key: 'email_greeting', label: 'Email greeting', placeholder: 'Dear Ms Perera,', hint: 'First line of every email. Empty uses the contact name' },
  { key: 'website', label: 'Website', type: 'url' },
  { key: 'client_type', label: 'Client type', type: 'select', required: true, hint: 'Always Recurring while they have Maintenance or another automatic contract', options: [{ value: 'recurring', label: 'Recurring' }, { value: 'one_time', label: 'One-time' }] },
  { key: 'auto_emails', label: 'Automatic emails', type: 'toggle', placeholder: 'Reminders and monthly summaries, when they are on in Settings' },
  { key: 'client_status', label: 'Status', type: 'select', required: true, options: [{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }] },
  { key: 'initial_meeting_date', label: 'First meeting', type: 'date' },
  { key: 'client_info_drive', label: 'Drive folder link', type: 'url' },
  { key: 'business_address', label: 'Billing address', type: 'textarea' },
  { key: 'products_services', label: 'Products / services', type: 'textarea' },
  { key: 'about', label: 'Notes about the client', type: 'textarea' },
  { key: 'facebook', label: 'Facebook' },
  { key: 'instagram', label: 'Instagram' },
  { key: 'linkedin', label: 'LinkedIn' },
  { key: 'gmb', label: 'Google Business' },
  { key: 'tiktok', label: 'TikTok' },
  { key: 'youtube', label: 'YouTube' },
];

type Filter = 'active' | 'recurring' | 'one_time' | 'inactive' | 'all';

export default function Clients() {
  const { data, loading, reload } = useApi<Client[]>('/t/clients');
  const { data: contracts } = useApi<Contract[]>('/t/contracts');
  const { data: dues, reload: reloadDues } = useApi<Payment[]>('/receivables?status=open');
  const owed = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of dues ?? []) m.set(p.client_id!, (m.get(p.client_id!) ?? 0) + p.amount - (p.amount_paid || 0));
    return m;
  }, [dues]);
  const refresh = () => {
    reload();
    reloadDues();
  };
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [creating, setCreating] = useState<Record<string, any> | null>(null);
  const { busy, run } = useAction();
  const nav = useNavigate();

  const shown = useMemo(() => {
    const s = q.toLowerCase().trim();
    return (data ?? []).filter((c) => {
      if (filter === 'active' && c.client_status !== 'active') return false;
      if (filter === 'inactive' && c.client_status !== 'inactive') return false;
      if (filter === 'recurring' && (c.client_type !== 'recurring' || c.client_status !== 'active')) return false;
      if (filter === 'one_time' && c.client_type !== 'one_time') return false;
      if (!s) return true;
      return [c.client_name, c.business_name, c.email, c.phone_number, c.nature_of_business].some((v) => (v ?? '').toLowerCase().includes(s));
    });
  }, [data, q, filter]);

  const counts = useMemo(() => {
    const all = data ?? [];
    return {
      active: all.filter((c) => c.client_status === 'active').length,
      recurring: all.filter((c) => c.client_status === 'active' && c.client_type === 'recurring').length,
      one_time: all.filter((c) => c.client_type === 'one_time').length,
      inactive: all.filter((c) => c.client_status === 'inactive').length,
      all: all.length,
    };
  }, [data]);

  const create = async () => {
    if (!creating?.client_name?.trim()) return run(async () => { throw new Error('Contact name is required'); });
    const c = await run(() => db.create<Client>('clients', creating), 'Client added');
    if (c) {
      setCreating(null);
      reload();
      nav(`/clients/${c.id}`);
    }
  };

  return (
    <div>
      <PageHeader
        title="Clients"
        subtitle={`${counts.active} active · ${counts.recurring} on recurring plans`}
        actions={<Button icon={<Plus className="h-4 w-4" />} onClick={() => setCreating({ client_type: 'recurring', client_status: 'active', auto_emails: 1 })}>Add Client</Button>}
      />

      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center">
        <Tabs<Filter>
          value={filter}
          onChange={setFilter}
          tabs={[
            { value: 'all', label: `All ${counts.all}` },
            { value: 'active', label: `Active ${counts.active}` },
            { value: 'recurring', label: `Recurring ${counts.recurring}` },
            { value: 'one_time', label: `One-time ${counts.one_time}` },
            { value: 'inactive', label: `Deactivated ${counts.inactive}` },
          ]}
        />
        <div className="relative md:ml-auto md:w-72">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-ink-faint" />
          <Input className="pl-8" placeholder="Search clients…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>

      {loading && !data ? (
        <Spinner />
      ) : shown.length === 0 ? (
        <Card><Empty title="No clients match" /></Card>
      ) : (
        <div className="space-y-6">
          <ClientSection title="Active clients" clients={shown.filter((c) => c.client_status === 'active')} contracts={contracts} owed={owed} onChanged={refresh} />
          <ClientSection title="Deactivated clients" note="Not billed, and left out of payments due." clients={shown.filter((c) => c.client_status !== 'active')} contracts={contracts} owed={owed} onChanged={refresh} />
        </div>
      )}

      <Modal
        open={!!creating}
        onClose={() => setCreating(null)}
        title="New client"
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreating(null)}>Cancel</Button>
            <Button loading={busy} onClick={create}>Create client</Button>
          </>
        }
      >
        {creating && (
          <>
            <LogoField value={creating.logo_url} website={creating.website} name={creating.client_name ?? ''} onChange={(logo_url) => setCreating((v) => v && { ...v, logo_url })} />
            <RecordForm fields={CLIENT_FIELDS} value={creating} onChange={setCreating} />
          </>
        )}
      </Modal>
    </div>
  );
}

/** One group of clients, as V1-style rows with an Activate / Deactivate button. */
function ClientSection({ title, note, clients, contracts, owed, onChanged }: { title: string; note?: string; clients: Client[]; contracts: Contract[] | null; owed: Map<string, number>; onChanged: () => void }) {
  if (!clients.length) return null;
  return (
    <section>
      <div className="mb-2 flex flex-wrap items-baseline gap-x-2">
        <h2 className="font-semibold">{title} <span className="text-ink-faint">({clients.length})</span></h2>
        {note && <span className="text-xs text-ink-soft">{note}</span>}
      </div>
      <div className="space-y-2">
        {clients.map((c) => {
          const active = c.client_status === 'active';
          const services = (contracts ?? []).filter((x) => x.client_id === c.id && x.is_active && x.billing_frequency !== 'one_time' && (x.is_ongoing || !x.expiry_date || x.expiry_date >= todayISO()));
          const due = owed.get(c.id) ?? 0;
          return (
            <div key={c.id} className={cx('card group relative flex items-center gap-4 p-4 transition-shadow hover:shadow-medium', !active && 'bg-[#faf9fb]')}>
              <ClientLogo url={c.logo_url} name={c.client_name} active={active} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <Link to={`/clients/${c.id}`} className="font-semibold after:absolute after:inset-0 group-hover:text-brand-700">{c.client_name}</Link>
                  <Badge>{c.client_type === 'recurring' ? 'Recurring' : 'One-time'}</Badge>
                  {due > 0 && <Badge tone="red">{money(due)} due</Badge>}
                </div>
                {c.business_name && <div className="flex items-center gap-1 text-sm text-ink-soft"><Building2 className="h-3 w-3 shrink-0" /><span className="truncate">{c.business_name}</span></div>}
              </div>
              <div className="hidden max-w-[40%] flex-wrap justify-end gap-1 lg:flex">
                {active && services.slice(0, 3).map((s) => <span key={s.id} className="rounded-full border border-[#e6e1e9] px-2.5 py-0.5 text-[11px] font-medium">{s.contract_type}</span>)}
                {active && services.length > 3 && <span className="rounded-full border border-[#e6e1e9] px-2.5 py-0.5 text-[11px] font-medium">+{services.length - 3} more</span>}
              </div>
              <div className="relative z-10"><ClientStatusButton client={c} onChanged={onChanged} size="sm" /></div>
              <ChevronRight className="hidden h-4 w-4 shrink-0 text-ink-faint sm:block" />
            </div>
          );
        })}
      </div>
    </section>
  );
}
