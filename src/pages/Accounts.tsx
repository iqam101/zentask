import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Check, Copy, ExternalLink, FilePlus2, FileText, RefreshCw, Search } from 'lucide-react';
import { api, db } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { clientLabel, fmtDate, fmtMonth, money, monthKey, todayISO } from '@/lib/format';
import { createDraftInvoice, invoiceBalance } from '@/lib/invoice';
import type { Client, Invoice, Payment, StripeLink } from '@/lib/types';
import { STRIPE_CATEGORIES } from '@/lib/types';
import { Ledger } from '@/components/Ledger';
import { CrudList } from '@/components/CrudList';
import { MarkPaidDialog } from './ClientDetail';
import { Badge, Button, Card, Empty, Field, Input, Modal, PageHeader, Select, Spinner, Stat, StatusBadge, Tabs, cx, useAction, useToast } from '@/components/ui';

type Tab = 'ledger' | 'invoices' | 'receivables' | 'stripe' | 'bills' | 'payroll';

export default function Accounts() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'ledger';
  return (
    <div>
      <PageHeader title="Accounts" subtitle="Ledger, invoices, client payments and payment links" />
      <Tabs<Tab>
        className="mb-4"
        value={tab}
        onChange={(t) => setParams({ tab: t }, { replace: true })}
        tabs={[
          { value: 'ledger', label: 'Ledger' },
          { value: 'invoices', label: 'Invoices' },
          { value: 'receivables', label: 'Receivables' },
          { value: 'stripe', label: 'Stripe links' },
          { value: 'bills', label: 'Company bills' },
          { value: 'payroll', label: 'Payroll' },
        ]}
      />
      {tab === 'ledger' && <Ledger />}
      {tab === 'invoices' && <Invoices />}
      {tab === 'receivables' && <Receivables />}
      {tab === 'stripe' && <StripeLinks />}
      {tab === 'bills' && <Bills />}
      {tab === 'payroll' && <Payroll />}
    </div>
  );
}

// ───────────── Invoices ─────────────
type InvFilter = 'open' | 'paid' | 'quotes' | 'all';
function Invoices() {
  const { data, loading } = useApi<Invoice[]>('/invoices');
  const [filter, setFilter] = useState<InvFilter>('open');
  const [q, setQ] = useState('');
  const [picking, setPicking] = useState<null | 'invoice' | 'quotation'>(null);

  const rows = useMemo(() => {
    const s = q.toLowerCase();
    return (data ?? []).filter((i) => {
      if (filter === 'open' && !(i.doc_type === 'invoice' && ['draft', 'sent', 'partial'].includes(i.status))) return false;
      if (filter === 'paid' && !(i.doc_type === 'invoice' && ['paid', 'carried_forward'].includes(i.status))) return false;
      if (filter === 'quotes' && i.doc_type !== 'quotation') return false;
      if (!s) return true;
      return [i.invoice_number, i.title, i.c_client_name, i.c_business_name, i.client_snapshot?.client_name, i.client_snapshot?.business_name].some((v) => (v ?? '').toLowerCase().includes(s));
    });
  }, [data, filter, q]);

  const open = (data ?? []).filter((i) => i.doc_type === 'invoice' && ['draft', 'sent', 'partial'].includes(i.status));
  const thisMonth = monthKey();
  const paidThisMonth = (data ?? []).filter((i) => i.doc_type === 'invoice' && i.amount_paid > 0 && i.invoice_date.startsWith(thisMonth)).reduce((s, i) => s + i.amount_paid, 0);

  if (loading && !data) return <Spinner />;
  return (
    <div>
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3">
        <Stat label="Outstanding" value={money(open.reduce((s, i) => s + invoiceBalance(i), 0))} tone="neg" sub={`${open.length} open invoices`} />
        <Stat label="Drafts not sent" value={open.filter((i) => i.status === 'draft').length} />
        <Stat label="Collected on this month's invoices" value={money(paidThisMonth)} tone="pos" />
      </div>
      <div className="mb-3 flex flex-col gap-3 md:flex-row md:items-center">
        <Tabs<InvFilter> value={filter} onChange={setFilter} tabs={[{ value: 'open', label: 'Open' }, { value: 'paid', label: 'Paid' }, { value: 'quotes', label: 'Quotations' }, { value: 'all', label: 'All' }]} />
        <div className="relative md:ml-auto md:w-64">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-ink-faint" />
          <Input className="pl-8" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => setPicking('quotation')}>New quotation</Button>
          <Button icon={<FilePlus2 className="h-4 w-4" />} onClick={() => setPicking('invoice')}>New invoice</Button>
        </div>
      </div>
      {rows.length === 0 ? (
        <Card><Empty title="No invoices here" /></Card>
      ) : (
        <Card className="divide-y divide-[#efecf1]">
          {rows.map((i) => (
            <Link key={i.id} to={`/accounts/invoices/${i.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-[#fcfbfd]">
              <FileText className={cx('h-5 w-5 shrink-0', i.doc_type === 'quotation' ? 'text-sky-600' : 'text-brand-600')} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{i.c_business_name || i.c_client_name || clientLabel(i.client_snapshot as any)}</span>
                  <StatusBadge status={i.status} />
                </div>
                <div className="truncate text-xs text-ink-soft">{i.invoice_number} · {i.title} · {fmtDate(i.invoice_date)}{i.due_date && i.doc_type === 'invoice' ? ` · due ${fmtDate(i.due_date)}` : ''}</div>
              </div>
              <div className="text-right text-sm">
                <div className="font-medium tabular">{money(i.total, i.currency)}</div>
                {i.doc_type === 'invoice' && ['draft', 'sent', 'partial'].includes(i.status) && <div className="text-xs tabular text-red-600">due {money(invoiceBalance(i), i.currency)}</div>}
              </div>
            </Link>
          ))}
        </Card>
      )}
      <ClientPicker open={!!picking} docType={picking ?? 'invoice'} onClose={() => setPicking(null)} />
    </div>
  );
}

function ClientPicker({ open, onClose, docType }: { open: boolean; onClose: () => void; docType: 'invoice' | 'quotation' }) {
  const [clients, setClients] = useState<Client[]>([]);
  const [id, setId] = useState('');
  const { busy, run } = useAction();
  const nav = useNavigate();
  useEffect(() => {
    if (open) db.list<Client>('clients').then(setClients);
  }, [open]);
  const go = () =>
    run(async () => {
      const c = clients.find((x) => x.id === id);
      if (!c) throw new Error('Choose a client');
      const ov = await api<{ stripe_links: StripeLink[] }>(`/clients/${c.id}/overview`);
      const link = ov.stripe_links.find((l) => l.custom_url || l.url);
      const inv = await createDraftInvoice(c, { docType, stripeUrl: link ? link.custom_url || link.url : null });
      nav(`/accounts/invoices/${inv.id}`);
    });
  return (
    <Modal open={open} onClose={onClose} title={docType === 'quotation' ? 'New quotation' : 'New invoice'} size="sm" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={go} disabled={!id}>Create</Button></>}>
      <Field label="Client" hint="To bill unpaid months, open the client's Payments tab and tick the months instead.">
        <Select value={id} onChange={(e) => setId(e.target.value)} placeholder="Choose a client…" options={clients.filter((c) => c.client_status === 'active').map((c) => ({ value: c.id, label: clientLabel(c) }))} />
      </Field>
    </Modal>
  );
}

// ───────────── Receivables ─────────────
function Receivables() {
  const [status, setStatus] = useState<'open' | 'paid' | ''>('open');
  const { data, loading, reload } = useApi<Payment[]>(`/receivables?status=${status}`, [status]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [markPaid, setMarkPaid] = useState<Payment | null>(null);
  const [month, setMonth] = useState(monthKey());
  const { busy, run } = useAction();
  const toast = useToast();
  const nav = useNavigate();

  const groups = useMemo(() => {
    const m = new Map<string, { client: string; client_id: string; rows: Payment[] }>();
    for (const p of data ?? []) {
      const g = m.get(p.client_id!) ?? { client: clientLabel(p), client_id: p.client_id!, rows: [] };
      g.rows.push(p);
      m.set(p.client_id!, g);
    }
    return [...m.values()].sort((a, b) => a.client.localeCompare(b.client));
  }, [data]);

  const total = (data ?? []).reduce((s, p) => s + (p.status === 'paid' ? p.amount : p.amount - (p.amount_paid || 0)), 0);
  const overdue = (data ?? []).filter((p) => p.status === 'overdue');

  const generate = () =>
    run(async () => {
      const r = await api<{ created: number; invoices: number }>('/payments/generate', { body: { through_month: month } });
      toast(r.created || r.invoices ? `${r.created} billing periods created${r.invoices ? `, ${r.invoices} invoice${r.invoices === 1 ? '' : 's'} prepared` : ''}` : 'Already up to date');
      reload();
    });

  const invoiceGroup = (clientId: string, rows: Payment[]) =>
    run(async () => {
      const c = await db.get<Client>('clients', clientId);
      const ov = await api<{ stripe_links: StripeLink[] }>(`/clients/${clientId}/overview`);
      const link = ov.stripe_links.find((l) => l.custom_url || l.url);
      const inv = await createDraftInvoice(c, { payments: rows, stripeUrl: link ? link.custom_url || link.url : null });
      nav(`/accounts/invoices/${inv.id}`);
    });

  return (
    <div>
      <Card className="mb-4 p-3 md:p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">Monthly dues</p>
            <p className="text-xs text-ink-soft">Creates a billing period for every active recurring contract (no duplicates). Run it at the start of each month.</p>
          </div>
          <Field label="Up to month"><Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></Field>
          <Button icon={<RefreshCw className="h-4 w-4" />} loading={busy} onClick={generate}>Create dues</Button>
        </div>
      </Card>

      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Tabs value={status} onChange={(v) => { setStatus(v); setSelected(new Set()); }} tabs={[{ value: 'open', label: 'To collect' }, { value: 'paid', label: 'Paid' }, { value: '', label: 'All' }]} />
        <div className="ml-auto text-sm text-ink-soft">
          {status === 'open' ? 'Owed' : 'Total'}: <strong className="tabular text-ink">{money(total)}</strong>
          {status === 'open' && overdue.length > 0 && <span className="ml-2 text-red-600">{overdue.length} overdue</span>}
        </div>
      </div>

      {loading && !data ? <Spinner /> : groups.length === 0 ? (
        <Card><Empty title={status === 'open' ? 'Nothing to collect' : 'No records'} /></Card>
      ) : (
        <div className="space-y-3">
          {groups.map((g) => {
            const sel = g.rows.filter((r) => selected.has(r.id));
            const open = g.rows.filter((r) => ['pending', 'overdue', 'partial'].includes(r.status));
            return (
              <Card key={g.client_id} className="overflow-hidden">
                <div className="flex flex-wrap items-center gap-2 border-b border-[#efecf1] bg-[#f5f3f6] px-4 py-2.5">
                  <Link to={`/clients/${g.client_id}?tab=payments`} className="mr-auto font-medium hover:text-brand-700">{g.client}</Link>
                  <span className="text-sm tabular text-ink-soft">{money(g.rows.reduce((s, p) => s + (p.status === 'paid' ? p.amount : p.amount - (p.amount_paid || 0)), 0))}</span>
                  {open.length > 0 && (
                    <Button size="sm" variant="secondary" icon={<FilePlus2 className="h-3.5 w-3.5" />} onClick={() => invoiceGroup(g.client_id, sel.length ? sel : open)}>
                      {sel.length ? `Invoice ${sel.length} selected` : open.length > 1 ? 'Combined invoice' : 'Invoice'}
                    </Button>
                  )}
                </div>
                <div className="divide-y divide-[#efecf1]">
                  {g.rows.map((p) => {
                    const isOpen = ['pending', 'overdue', 'partial'].includes(p.status);
                    return (
                      <div key={p.id} className="flex items-center gap-3 px-4 py-2.5">
                        {isOpen ? (
                          <button onClick={() => setSelected((s) => { const n = new Set(s); n.has(p.id) ? n.delete(p.id) : n.add(p.id); return n; })} className={cx('flex h-5 w-5 shrink-0 items-center justify-center rounded-md border-2', selected.has(p.id) ? 'border-brand-700 bg-brand-700 text-white' : 'border-[#cfc4d6]')} aria-label="Select">
                            {selected.has(p.id) && <Check className="h-3.5 w-3.5" />}
                          </button>
                        ) : <span className="w-5" />}
                        <div className="min-w-0 flex-1 text-sm">
                          <div className="flex flex-wrap items-center gap-2"><span>{fmtMonth(p.payment_month || p.due_date)}</span><StatusBadge status={p.status} />{p.invoice_id && <Link to={`/accounts/invoices/${p.invoice_id}`} className="text-xs text-brand-700 hover:underline">invoice</Link>}</div>
                          <div className="truncate text-xs text-ink-faint">{p.contract_type} · due {fmtDate(p.due_date)}{p.paid_date ? ` · paid ${fmtDate(p.paid_date)}` : ''}</div>
                        </div>
                        <div className="text-right text-sm tabular">{money(p.amount)}{p.status === 'partial' && <div className="text-xs text-emerald-700">paid {money(p.amount_paid)}</div>}</div>
                        {isOpen && <Button size="sm" variant="ghost" onClick={() => setMarkPaid(p)}>Paid</Button>}
                      </div>
                    );
                  })}
                </div>
              </Card>
            );
          })}
        </div>
      )}
      <MarkPaidDialog payment={markPaid} onClose={() => setMarkPaid(null)} onDone={reload} />
    </div>
  );
}

// ───────────── Stripe links ─────────────
function StripeLinks() {
  const toast = useToast();
  const [assign, setAssign] = useState<{ link: string; clients: string[] }[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const loadAssign = async () => {
    const [a, c] = await Promise.all([db.list<{ stripe_link_id: string; client_id: string }>('client_stripe_links'), db.list<Client>('clients')]);
    setClients(c);
    const m = new Map<string, string[]>();
    a.forEach((x) => m.set(x.stripe_link_id, [...(m.get(x.stripe_link_id) ?? []), x.client_id]));
    setAssign([...m.entries()].map(([link, cl]) => ({ link, clients: cl })));
  };
  useEffect(() => {
    loadAssign();
  }, []);
  const assignedTo = (id: string) => (assign.find((a) => a.link === id)?.clients ?? []).map((cid) => clients.find((c) => c.id === cid)).filter(Boolean) as Client[];
  const catLabel = (v: string) => STRIPE_CATEGORIES.find((c) => c.value === v)?.label ?? v;

  return (
    <div>
      <Card className="mb-4 bg-brand-50/60 p-3 text-sm text-brand-900">
        Add each Stripe payment link here once, then assign it to clients from the client's page (Overview → Stripe payment links). Assigned links are added to invoices, emails and WhatsApp messages automatically.
      </Card>
      <CrudList<StripeLink>
        table="stripe_links"
        addLabel="Add link"
        defaults={{ category: 'website_maintenance', currency: 'LKR', interval: 'monthly', is_active: 1, sort_order: 10 }}
        searchKeys={['name', 'tier', 'url']}
        onChanged={loadAssign}
        fields={[
          { key: 'name', label: 'Name', required: true, full: true, placeholder: 'Website Maintenance & Support P3' },
          { key: 'category', label: 'Category', type: 'select', required: true, options: STRIPE_CATEGORIES },
          { key: 'tier', label: 'Tier', placeholder: 'P1' },
          { key: 'amount', label: 'Amount', type: 'number', required: true },
          { key: 'currency', label: 'Currency' },
          { key: 'interval', label: 'Billing', type: 'select', options: [{ value: 'monthly', label: 'Monthly' }, { value: 'yearly', label: 'Yearly' }, { value: 'one_time', label: 'One-time' }] },
          { key: 'sort_order', label: 'Order', type: 'number' },
          { key: 'url', label: 'Stripe payment link', type: 'url', full: true, placeholder: 'https://buy.stripe.com/…' },
          { key: 'is_active', label: 'Active', type: 'toggle' },
          { key: 'notes', label: 'Notes', type: 'textarea' },
        ]}
        columns={[
          { label: 'Plan', className: 'min-w-[220px]', render: (r) => <div><div className="font-medium">{r.name}</div><div className="text-xs text-ink-faint">{catLabel(r.category)}{r.is_active ? '' : ' · inactive'}</div></div> },
          { label: 'Link', render: (r) => r.url ? <a href={r.url} target="_blank" rel="noreferrer" className="inline-flex max-w-[220px] items-center gap-1 truncate text-brand-700 hover:underline">{r.url.replace('https://', '')}<ExternalLink className="h-3 w-3 shrink-0" /></a> : <Badge tone="amber">No link yet</Badge> },
          { label: 'Clients', render: (r) => { const a = assignedTo(r.id); return a.length ? <div className="flex flex-wrap gap-1">{a.map((c) => <Link key={c.id} to={`/clients/${c.id}`}><Badge tone="brand">{clientLabel(c)}</Badge></Link>)}</div> : <span className="text-xs text-ink-faint">Not assigned</span>; } },
          { label: 'Amount', align: 'right', className: 'whitespace-nowrap', render: (r) => `${money(r.amount, r.currency)}/${r.interval === 'monthly' ? 'mo' : r.interval}` },
        ]}
        mobile={(r) => ({
          title: r.name,
          subtitle: <>{r.url ? <span className="text-brand-700">{r.url.replace('https://', '')}</span> : <span className="text-amber-700">No link yet</span>}{assignedTo(r.id).length > 0 && <> · {assignedTo(r.id).map(clientLabel).join(', ')}</>}</>,
          right: money(r.amount, r.currency),
        })}
        rowActions={(r) => r.url ? <Button size="icon" variant="ghost" onClick={(e) => { e.stopPropagation(); navigator.clipboard.writeText(r.url!).then(() => toast('Link copied')); }} aria-label="Copy link"><Copy className="h-4 w-4" /></Button> : null}
      />
    </div>
  );
}

// ───────────── Company bills & payroll ─────────────
function Bills() {
  return (
    <CrudList
      table="company_expenses"
      addLabel="Add bill"
      defaults={{ category: 'software', currency: 'LKR', frequency: 'monthly', due_date: todayISO() }}
      searchKeys={['name', 'category']}
      fields={[
        { key: 'name', label: 'Bill', required: true },
        { key: 'category', label: 'Category', options: ['software', 'hosting', 'domain', 'office', 'utilities', 'ads', 'salary', 'other'].map((v) => ({ value: v, label: v })) },
        { key: 'amount', label: 'Amount', type: 'number', required: true },
        { key: 'currency', label: 'Currency' },
        { key: 'due_date', label: 'Next due', type: 'date' },
        { key: 'frequency', label: 'Repeats', type: 'select', options: [{ value: 'monthly', label: 'Monthly' }, { value: 'yearly', label: 'Yearly' }, { value: 'quarterly', label: 'Quarterly' }, { value: 'one_time', label: 'One-time' }] },
        { key: 'is_paid', label: 'Paid', type: 'toggle' },
        { key: 'paid_date', label: 'Paid on', type: 'date' },
        { key: 'notes', label: 'Notes', type: 'textarea' },
      ]}
      columns={[
        { label: 'Bill', render: (r: any) => <div><div className="font-medium">{r.name}</div><div className="text-xs capitalize text-ink-faint">{r.category} · {r.frequency?.replace('_', '-')}</div></div> },
        { label: 'Due', render: (r: any) => fmtDate(r.due_date) },
        { label: 'Status', render: (r: any) => <StatusBadge status={r.is_paid ? 'paid' : r.due_date && r.due_date < todayISO() ? 'overdue' : 'pending'} /> },
        { label: 'Amount', align: 'right', render: (r: any) => money(r.amount, r.currency) },
      ]}
      mobile={(r: any) => ({ title: r.name, subtitle: `${r.frequency} · due ${fmtDate(r.due_date)}`, right: <><div>{money(r.amount, r.currency)}</div><StatusBadge status={r.is_paid ? 'paid' : 'pending'} /></> })}
    />
  );
}

function Payroll() {
  const [employees, setEmployees] = useState<{ id: string; employee_name: string }[]>([]);
  useEffect(() => {
    db.list('employees').then(setEmployees);
  }, []);
  return (
    <CrudList
      table="employee_payments"
      addLabel="Add salary payment"
      defaults={{ payment_type: 'monthly', payment_date: todayISO(), month_year: monthKey() }}
      searchKeys={['employee_name', 'description', 'month_year']}
      fields={[
        { key: 'employee_name', label: 'Employee', required: true, options: employees.map((e) => ({ value: e.employee_name, label: e.employee_name })) },
        { key: 'amount', label: 'Amount (LKR)', type: 'number', required: true },
        { key: 'payment_type', label: 'Type', type: 'select', options: [{ value: 'monthly', label: 'Monthly salary' }, { value: 'per_unit', label: 'Per unit / task' }, { value: 'bonus', label: 'Bonus' }, { value: 'allowance', label: 'Allowance' }] },
        { key: 'month_year', label: 'For month (YYYY-MM)' },
        { key: 'payment_date', label: 'Payment date', type: 'date' },
        { key: 'is_paid', label: 'Paid', type: 'toggle' },
        { key: 'paid_date', label: 'Paid on', type: 'date' },
        { key: 'description', label: 'Description', type: 'textarea' },
      ]}
      columns={[
        { label: 'Employee', render: (r: any) => <span className="font-medium">{r.employee_name}</span> },
        { label: 'Month', render: (r: any) => r.month_year },
        { label: 'Type', render: (r: any) => <span className="capitalize">{r.payment_type?.replace('_', ' ')}</span> },
        { label: 'Status', render: (r: any) => <StatusBadge status={r.is_paid ? 'paid' : 'pending'} /> },
        { label: 'Amount', align: 'right', render: (r: any) => money(r.amount) },
      ]}
      mobile={(r: any) => ({ title: r.employee_name, subtitle: `${r.month_year ?? ''} · ${r.payment_type}`, right: <><div>{money(r.amount)}</div><StatusBadge status={r.is_paid ? 'paid' : 'pending'} /></> })}
    />
  );
}
