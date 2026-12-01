import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Mail, Phone, Plus, Search } from 'lucide-react';
import { db } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import type { Client } from '@/lib/types';
import { Badge, Button, Card, Empty, Input, Modal, PageHeader, Spinner, Tabs, useAction } from '@/components/ui';
import { RecordForm, type FieldDef } from '@/components/CrudList';

export const CLIENT_FIELDS: FieldDef[] = [
  { key: 'client_name', label: 'Contact name', required: true },
  { key: 'business_name', label: 'Business name' },
  { key: 'designation', label: 'Designation' },
  { key: 'nature_of_business', label: 'Nature of business' },
  { key: 'phone_number', label: 'Phone' },
  { key: 'phone_whatsapp', label: 'WhatsApp number', hint: 'With country code, e.g. 94771234567' },
  { key: 'email', label: 'Email (for invoices)', type: 'email' },
  { key: 'website', label: 'Website', type: 'url' },
  { key: 'client_type', label: 'Client type', type: 'select', required: true, options: [{ value: 'recurring', label: 'Recurring' }, { value: 'one_time', label: 'One-time' }] },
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
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('active');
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
        actions={<Button icon={<Plus className="h-4 w-4" />} onClick={() => setCreating({ client_type: 'recurring', client_status: 'active' })}>New client</Button>}
      />

      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center">
        <Tabs<Filter>
          value={filter}
          onChange={setFilter}
          tabs={[
            { value: 'active', label: `Active ${counts.active}` },
            { value: 'recurring', label: `Recurring ${counts.recurring}` },
            { value: 'one_time', label: `One-time ${counts.one_time}` },
            { value: 'inactive', label: `Inactive ${counts.inactive}` },
            { value: 'all', label: `All ${counts.all}` },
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
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((c) => (
            <Link key={c.id} to={`/clients/${c.id}`} className="card group p-4 transition hover:border-brand-300 hover:shadow-md">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-100 font-semibold text-brand-800">
                  {(c.business_name || c.client_name).slice(0, 1).toUpperCase()}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold text-ink group-hover:text-brand-700">{c.business_name || c.client_name}</div>
                  {c.business_name && <div className="truncate text-sm text-ink-soft">{c.client_name}</div>}
                  {c.nature_of_business && <div className="truncate text-xs text-ink-faint">{c.nature_of_business}</div>}
                </div>
                <div className="flex flex-col items-end gap-1">
                  <Badge tone={c.client_type === 'recurring' ? 'brand' : 'gray'}>{c.client_type === 'recurring' ? 'Recurring' : 'One-time'}</Badge>
                  {c.client_status === 'inactive' && <Badge>Inactive</Badge>}
                </div>
              </div>
              {(c.phone_whatsapp || c.phone_number || c.email) && (
                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-soft">
                  {(c.phone_whatsapp || c.phone_number) && <span className="inline-flex items-center gap-1"><Phone className="h-3 w-3" />{c.phone_whatsapp || c.phone_number}</span>}
                  {c.email && <span className="inline-flex min-w-0 items-center gap-1 truncate"><Mail className="h-3 w-3" />{c.email}</span>}
                </div>
              )}
            </Link>
          ))}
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
        {creating && <RecordForm fields={CLIENT_FIELDS} value={creating} onChange={setCreating} />}
      </Modal>
    </div>
  );
}
