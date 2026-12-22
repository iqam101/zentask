import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft, Building2, Check, CheckCircle2, Clock, Copy, CreditCard, DollarSign, ExternalLink, FilePlus2, FileText, Globe, Mail, MapPin, MessageCircle, MoreHorizontal, Pencil, Phone, Plus, RefreshCw, RotateCcw, Trash2, Wallet, X,
} from 'lucide-react';
import { api, db } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { clientLabel, fmtDate, fmtMonth, money, monthKey, todayISO, waNumber } from '@/lib/format';
import { pdfBase64 } from '@/lib/pdf';
import { bankText, useSettings } from '@/lib/settings';
import { createDraftInvoice, invoiceBalance, reminderWhatsApp } from '@/lib/invoice';
import type { Client, Contract, Invoice, Payment, Receipt, StripeLink } from '@/lib/types';
import { STRIPE_CATEGORIES } from '@/lib/types';

const OPEN = ['pending', 'overdue', 'partial'];
/** Due this month or earlier, and inside the contract's dates (V1 pre-created some periods years ahead). */
const dueByNow = (p: Payment) => p.due_date.slice(0, 7) <= monthKey() && !p.out_of_term;
import { CLIENT_FIELDS } from './Clients';
import { contractEmail, monthlySummaryEmail, paymentLinkEmail, paymentReminderEmail, senderOf, type MailboxId } from '@/lib/mailText';
import { CrudList, RecordForm, type FieldDef } from '@/components/CrudList';
import { ClientStatusButton } from '@/components/ClientStatus';
import { EmailDialog, WhatsAppDialog } from '@/components/Messaging';
import { ClientLogo, LogoField } from '@/components/ClientLogo';
import { InvoiceDocument } from '@/components/InvoiceDocument';
import { ReceiptHistory, ReceivePaymentDialog } from '@/components/ReceivePayment';
import { NewInvoiceDialog } from '@/components/NewInvoiceDialog';
import { Badge, Button, Card, Empty, Field, Input, Modal, Select, Spinner, StatusBadge, Tabs, Toggle, confirmDelete, cx, useAction, useToast } from '@/components/ui';

interface Overview {
  client: Client;
  businesses: { id: string; business_name: string }[];
  contracts: Contract[];
  payments: Payment[];
  invoices: Invoice[];
  receipts: Receipt[];
  tasks: unknown[];
  notes: unknown[];
  stripe_links: StripeLink[];
  messages: { id: string; channel: string; recipient: string; subject: string | null; body: string | null; status: string; error: string | null; created_at: string; created_by: string; invoice_id: string | null }[];
}

type Tab = 'overview' | 'payments' | 'contracts' | 'tasks' | 'notes' | 'posts' | 'messages';

export const SERVICE_TYPES = [
  'Social Media Management',
  'Website Maintenance & Support P1',
  'Website Maintenance & Support P2',
  'System Maintenance & Support P1',
  'System Maintenance & Support P2',
  'System Maintenance & Support P3',
  'Website Development',
  'System Development',
  'SEO',
  'Paid Ads Management',
  'Hosting & Domain',
];

const CONTRACT_FIELDS: FieldDef[] = [
  { key: 'contract_type', label: 'Service', required: true, options: SERVICE_TYPES.map((s) => ({ value: s, label: s })), hint: 'Shown on invoices. Pick a suggestion or type your own' },
  { key: 'payment_amount', label: 'Amount per period (LKR)', type: 'number' },
  { key: 'billing_frequency', label: 'Billing', type: 'select', required: true, options: [{ value: 'monthly', label: 'Monthly' }, { value: 'quarterly', label: 'Quarterly' }, { value: 'yearly', label: 'Yearly' }, { value: 'one_time', label: 'One-time' }] },
  { key: 'contract_date', label: 'Contract date', type: 'date', required: true },
  { key: 'billing_start_date', label: 'First billing date', type: 'date', hint: 'Leave empty to use the contract date' },
  { key: 'billing_day', label: 'Bill on day of month', type: 'number', hint: '1–28 (optional)' },
  { key: 'contract_period_months', label: 'Period (months)', type: 'number' },
  { key: 'expiry_date', label: 'Expiry date', type: 'date' },
  { key: 'is_ongoing', label: 'Ongoing', type: 'toggle', placeholder: 'Keeps billing after expiry' },
  { key: 'auto_bill', label: 'Recurring', type: 'toggle', placeholder: 'Add the next billing period automatically' },
  { key: 'auto_invoice', label: 'Monthly invoice', type: 'toggle', placeholder: 'Prepare a draft invoice each new month' },
  { key: 'reminder_date', label: 'Reminder date', type: 'date', hint: 'Shows on the dashboard under Reminders' },
  { key: 'is_active', label: 'Active', type: 'toggle', placeholder: 'Bill this contract' },
  { key: 'contract_file_url', label: 'Contract file link', type: 'url', full: true },
  { key: 'website_url', label: 'Website URL', type: 'url', full: true },
  { key: 'notes', label: 'Notes', type: 'textarea' },
];

export default function ClientDetail() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'overview';
  const setTab = (t: Tab) => setParams({ tab: t }, { replace: true });
  const { data, loading, reload } = useApi<Overview>(`/clients/${id}/overview`, [id]);
  const [editing, setEditing] = useState<Record<string, any> | null>(null);
  const [compose, setCompose] = useState<null | 'email' | 'whatsapp'>(null);
  const [newDoc, setNewDoc] = useState<null | 'invoice' | 'quotation'>(null);
  const { busy, run } = useAction();
  const nav = useNavigate();
  const settings = useSettings();
  const docs = useRef(new Map<string, HTMLDivElement | null>());

  if (loading && !data) return <Spinner />;
  if (!data) return <Empty title="Client not found" />;
  const c = data.client;
  const unpaid = data.payments.filter((p) => OPEN.includes(p.status) && dueByNow(p));
  const owed = unpaid.reduce((s, p) => s + p.amount - (p.amount_paid || 0), 0);
  const openInvoices = data.invoices.filter((i) => i.doc_type === 'invoice' && ['draft', 'sent', 'partial'].includes(i.status));
  const invoiceOwed = openInvoices.reduce((s, i) => s + invoiceBalance(i), 0);
  const primaryLink = data.stripe_links.find((l) => l.custom_url || l.url);
  const stripeUrl = primaryLink ? primaryLink.custom_url || primaryLink.url || null : null;

  const mailParts = (box: MailboxId) => ({ name: c.client_name, greeting: c.email_greeting, links: data.stripe_links, bank: settings ? bankText(settings.bank) : '', signature: senderOf(settings?.email, box).signature });
  const activeContracts = data.contracts.filter((k) => k.is_active && (k.is_ongoing || !k.expiry_date || k.expiry_date.slice(0, 10) >= todayISO()));
  const emailTemplates = [
    ...(unpaid.length
      ? [
          { label: 'Payment reminder', withInvoices: true, make: () => ({ ...paymentReminderEmail(unpaid, todayISO(), mailParts('accounts')), mailbox: 'accounts' as const }) },
          { label: 'Monthly summary', withInvoices: true, make: () => ({ ...monthlySummaryEmail(unpaid, todayISO(), mailParts('accounts')), mailbox: 'accounts' as const }) },
        ]
      : []),
    { label: 'Payment link and bank details', make: () => ({ ...paymentLinkEmail(mailParts('accounts')), mailbox: 'accounts' as const }) },
    ...(activeContracts.length ? [{ label: 'Contract details', make: () => ({ ...contractEmail(activeContracts, mailParts('services')), mailbox: 'services' as const }) }] : []),
  ];

  const saveClient = async () => {
    const ok = await run(() => db.update('clients', c.id, editing!), 'Client saved');
    if (ok) {
      setEditing(null);
      reload();
    }
  };
  const deleteClient = async () => {
    if (!confirmDelete(`${clientLabel(c)} and all their contracts, billing periods, tasks and notes`)) return;
    const ok = await run(() => db.remove('clients', c.id), 'Client deleted');
    if (ok) nav('/clients');
  };

  return (
    <div>
      {/* Header (V1: name and business on the left, actions on the right) */}
      <div className="mb-4 flex flex-wrap items-center gap-3 border-b border-[#e6e1e9] pb-4">
        <Link to="/clients" className="rounded-lg p-2 text-ink-soft hover:bg-brand-50" aria-label="Back"><ArrowLeft className="h-5 w-5" /></Link>
        <ClientLogo url={c.logo_url} name={c.client_name} active={c.client_status === 'active'} className="h-12 w-12" />
        <div className="min-w-[200px] flex-1">
          <h1 className="text-2xl font-bold">{c.client_name}</h1>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-ink-soft">
            {c.business_name && <span className="inline-flex items-center gap-1"><Building2 className="h-4 w-4" />{c.business_name}</span>}
            <Badge>{c.client_type === 'recurring' ? 'Recurring' : 'One-time'}</Badge>
            <StatusBadge status={c.client_status} />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button icon={<MessageCircle className="h-4 w-4" />} onClick={() => setCompose('whatsapp')} disabled={!waNumber(c.phone_whatsapp || c.phone_number)}>WhatsApp</Button>
          <Button variant="secondary" icon={<Mail className="h-4 w-4" />} onClick={() => setCompose('email')}>Email</Button>
          <Button variant="secondary" icon={<FilePlus2 className="h-4 w-4" />} onClick={() => setNewDoc('invoice')}>New invoice</Button>
          <Button variant="secondary" icon={<FileText className="h-4 w-4" />} onClick={() => setNewDoc('quotation')}>Quotation</Button>
          <Button variant="secondary" icon={<Pencil className="h-4 w-4" />} onClick={() => setEditing({ ...c })}>Edit</Button>
          <ClientStatusButton client={c} onChanged={reload} />
        </div>
      </div>
      {c.client_status !== 'active' && (
        <p className="mb-4 rounded-lg border border-[#e6e1e9] bg-[#faf9fb] px-4 py-3 text-sm text-ink-soft">This client is deactivated: no new dues or invoices are created, and their payments are left out of the dashboard totals.</p>
      )}
      <NewInvoiceDialog open={!!newDoc} docType={newDoc ?? 'invoice'} client={c} onClose={() => setNewDoc(null)} />

      {(owed > 0 || invoiceOwed > 0) && (
        <div className="mb-4 grid grid-cols-2 gap-3">
          <button onClick={() => setTab('payments')} className="card p-3 text-left hover:border-brand-300">
            <div className="text-[11px] font-medium uppercase tracking-wider text-ink-faint">Due</div>
            <div className="text-lg font-semibold tabular text-red-600">{money(owed)}</div>
            <div className="text-xs text-ink-faint">{unpaid.length} billing period{unpaid.length === 1 ? '' : 's'}</div>
          </button>
          <button onClick={() => setTab('payments')} className="card p-3 text-left hover:border-brand-300">
            <div className="text-[11px] font-medium uppercase tracking-wider text-ink-faint">Open invoices</div>
            <div className="text-lg font-semibold tabular">{money(invoiceOwed)}</div>
            <div className="text-xs text-ink-faint">{openInvoices.length} invoice{openInvoices.length === 1 ? '' : 's'}</div>
          </button>
        </div>
      )}

      <Tabs<Tab> full
        className="mb-4"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'overview', label: 'Overview' },
          { value: 'payments', label: 'Payments & invoices' },
          { value: 'contracts', label: `Contracts ${data.contracts.length}` },
          { value: 'tasks', label: 'Tasks' },
          { value: 'notes', label: 'Notes & files' },
          { value: 'posts', label: 'Post schedule' },
          { value: 'messages', label: 'Messages' },
        ]}
      />

      {tab === 'overview' && <OverviewTab data={data} onChanged={reload} />}
      {tab === 'payments' && <PaymentsTab data={data} stripeUrl={stripeUrl} onChanged={reload} />}
      {tab === 'contracts' && (
        <CrudList<Contract>
          table="contracts"
          filters={{ client_id: c.id }}
          defaults={{ contract_date: todayISO(), billing_frequency: 'monthly', is_active: 1, is_ongoing: 1, auto_bill: 1, auto_invoice: 0, contract_period_months: 12 }}
          fields={CONTRACT_FIELDS}
          addLabel="Add contract"
          emptyText="No contracts yet. Add one to start monthly billing."
          onChanged={reload}
          columns={[
            { label: 'Service', render: (r) => <div><div className="font-medium">{r.contract_type}</div>{r.notes && <div className="text-xs text-ink-faint line-clamp-1">{r.notes}</div>}</div> },
            { label: 'Billing', render: (r) => <div className="flex flex-wrap items-center gap-1"><span className="capitalize">{(r.billing_frequency || 'one_time').replace('_', '-')}</span>{!!r.auto_bill && <Badge tone="brand">Recurring</Badge>}{!!r.auto_invoice && <Badge tone="green">Auto invoice</Badge>}</div> },
            { label: 'Since', render: (r) => fmtDate(r.contract_date) },
            { label: 'Ends', render: (r) => (r.is_ongoing ? <Badge tone="blue">Ongoing</Badge> : fmtDate(r.expiry_date)) },
            { label: 'Status', render: (r) => <StatusBadge status={r.is_active ? 'active' : 'inactive'} /> },
            { label: 'Amount', align: 'right', render: (r) => money(r.payment_amount) },
          ]}
          mobile={(r) => ({ title: r.contract_type, subtitle: `${r.billing_frequency} · since ${fmtDate(r.contract_date)}${r.is_active ? '' : ' · inactive'}`, right: money(r.payment_amount) })}
        />
      )}
      {tab === 'tasks' && (
        <CrudList
          table="tasks"
          filters={{ client_id: c.id }}
          defaults={{ priority: 'medium' }}
          addLabel="Add task"
          fields={[
            { key: 'title', label: 'Task', required: true, full: true },
            { key: 'due_date', label: 'Due', type: 'date' },
            { key: 'priority', label: 'Priority', type: 'select', options: [{ value: 'low', label: 'Low' }, { value: 'medium', label: 'Medium' }, { value: 'high', label: 'High' }] },
            { key: 'assignee', label: 'Assigned to' },
            { key: 'is_completed', label: 'Done', type: 'toggle' },
            { key: 'description', label: 'Details', type: 'textarea' },
          ]}
          columns={[
            { label: 'Task', render: (r: any) => <span className={cx(r.is_completed && 'line-through text-ink-faint')}>{r.title}</span> },
            { label: 'Due', render: (r: any) => fmtDate(r.due_date) },
            { label: 'Priority', render: (r: any) => <Badge tone={r.priority === 'high' ? 'red' : r.priority === 'low' ? 'gray' : 'amber'}>{r.priority}</Badge> },
            { label: 'Assignee', render: (r: any) => r.assignee },
          ]}
          mobile={(r: any) => ({ title: <span className={cx(r.is_completed && 'line-through text-ink-faint')}>{r.title}</span>, subtitle: [fmtDate(r.due_date), r.assignee].filter(Boolean).join(' · '), right: <Badge tone={r.priority === 'high' ? 'red' : 'gray'}>{r.priority}</Badge> })}
        />
      )}
      {tab === 'notes' && (
        <div className="space-y-8">
          <CrudList
            table="client_notes"
            title="Notes"
            filters={{ client_id: c.id }}
            addLabel="Add note"
            fields={[{ key: 'title', label: 'Title', full: true }, { key: 'content', label: 'Note', type: 'textarea' }]}
            columns={[{ label: 'Note', render: (r: any) => <div><div className="font-medium">{r.title || 'Note'}</div><div className="whitespace-pre-wrap text-ink-soft">{r.content}</div></div> }, { label: 'Updated', render: (r: any) => fmtDate(r.updated_at) }]}
            mobile={(r: any) => ({ title: r.title || 'Note', subtitle: <span className="whitespace-pre-wrap">{r.content}</span> })}
          />
          <CrudList
            table="client_resources"
            title="Files & links"
            filters={{ client_id: c.id }}
            defaults={{ category: 'General' }}
            addLabel="Add link"
            fields={[{ key: 'title', label: 'Title', required: true }, { key: 'category', label: 'Category' }, { key: 'url', label: 'URL', type: 'url', required: true, full: true }, { key: 'notes', label: 'Notes', type: 'textarea' }]}
            columns={[
              { label: 'Title', render: (r: any) => <a href={r.url} target="_blank" rel="noreferrer" className="font-medium text-brand-700 hover:underline">{r.title}</a> },
              { label: 'Category', render: (r: any) => r.category },
              { label: 'Notes', render: (r: any) => <span className="text-ink-soft">{r.notes}</span> },
            ]}
            mobile={(r: any) => ({ title: r.title, subtitle: r.category, right: <a href={r.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}><ExternalLink className="h-4 w-4 text-brand-700" /></a> })}
          />
          <CrudList
            table="client_businesses"
            title="Businesses under this client"
            filters={{ client_id: c.id }}
            addLabel="Add business"
            fields={[{ key: 'business_name', label: 'Business name', required: true }, { key: 'nature_of_business', label: 'Nature of business' }, { key: 'phone_number', label: 'Phone' }, { key: 'email', label: 'Email', type: 'email' }, { key: 'business_address', label: 'Address', type: 'textarea' }]}
            columns={[{ label: 'Business', render: (r: any) => <span className="font-medium">{r.business_name}</span> }, { label: 'Type', render: (r: any) => r.nature_of_business }, { label: 'Contact', render: (r: any) => [r.phone_number, r.email].filter(Boolean).join(' · ') }]}
            mobile={(r: any) => ({ title: r.business_name, subtitle: r.nature_of_business })}
          />
        </div>
      )}
      {tab === 'posts' && (
        <CrudList
          table="client_post_dates"
          filters={{ client_id: c.id }}
          defaults={{ post_date: todayISO() }}
          addLabel="Add post date"
          fields={[{ key: 'post_date', label: 'Date', type: 'date', required: true }, { key: 'note', label: 'Post / theme', full: true }]}
          columns={[{ label: 'Date', render: (r: any) => fmtDate(r.post_date) }, { label: 'Post', render: (r: any) => r.note }]}
          mobile={(r: any) => ({ title: fmtDate(r.post_date), subtitle: r.note })}
        />
      )}
      {tab === 'messages' && <MessagesTab data={data} />}

      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title="Edit client"
        size="lg"
        footer={
          <>
            <Button variant="danger" className="mr-auto" onClick={deleteClient}>Delete client</Button>
            <Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button>
            <Button loading={busy} onClick={saveClient}>Save</Button>
          </>
        }
      >
        {editing && (
          <>
            <LogoField value={editing.logo_url} website={editing.website} name={editing.client_name ?? ''} onChange={(logo_url) => setEditing((v) => v && { ...v, logo_url })} />
            <RecordForm fields={CLIENT_FIELDS} value={editing} onChange={setEditing} />
          </>
        )}
      </Modal>

      {/* Full-size copies of the open invoices, so they can be attached as PDFs */}
      {compose === 'email' && settings && (
        <div style={{ position: 'fixed', left: -10000, top: 0 }} aria-hidden>
          {openInvoices.map((i) => <InvoiceDocument key={i.id} ref={(el) => { docs.current.set(i.id, el); }} invoice={i} branding={settings.branding} />)}
        </div>
      )}
      <EmailDialog
        open={compose === 'email'}
        onClose={() => setCompose(null)}
        client={c}
        clientId={c.id}
        files={openInvoices.map((i) => {
          const filename = `${i.invoice_number || 'Invoice'} - ${clientLabel(c)}.pdf`;
          return { id: i.id, filename, on: false, invoiceId: i.id, get: () => pdfBase64(docs.current.get(i.id)!, filename) };
        })}
        initial={{ to: c.email ?? '', subject: '', body: `Dear ${c.client_name},\n\n\n\n${senderOf(settings?.email, 'services').signature}`, mailbox: 'services' }}
        templates={emailTemplates}
        onSent={reload}
      />
      <WhatsAppDialog
        open={compose === 'whatsapp'}
        onClose={() => setCompose(null)}
        phone={c.phone_whatsapp || c.phone_number}
        clientId={c.id}
        initial={unpaid.length ? reminderWhatsApp(c.client_name, unpaid, stripeUrl, settings ? bankText(settings.bank) : undefined) : `Hello ${c.client_name},\n\n`}
        onOpened={reload}
      />
    </div>
  );
}

// ───────────── Overview (V1: client information left, payments and contracts right) ─────────────
function OverviewTab({ data, onChanged }: { data: Overview; onChanged: () => void }) {
  const c = data.client;
  const socials = (['website', 'facebook', 'instagram', 'linkedin', 'gmb', 'tiktok', 'youtube'] as const).filter((k) => c[k]);
  const left = (p: Payment) => p.amount - (p.amount_paid || 0);
  const byDue = (a: Payment, b: Payment) => a.due_date.localeCompare(b.due_date);
  const due = data.payments.filter((p) => OPEN.includes(p.status) && dueByNow(p)).sort(byDue);
  const next = data.payments.filter((p) => OPEN.includes(p.status) && !p.out_of_term && !dueByNow(p)).sort(byDue);
  const paid = data.payments.filter((p) => p.status === 'paid').sort((a, b) => (b.paid_date ?? '').localeCompare(a.paid_date ?? ''));
  const services = data.contracts.filter((x) => x.is_active);
  const contact = 'flex items-start gap-2 text-sm hover:text-brand-700';
  return (
    <div className="grid gap-4 lg:grid-cols-3 lg:gap-6">
      <div className="space-y-4 lg:space-y-6">
        <Card className="p-5">
          <h3 className="mb-4 text-lg font-semibold">Client Information</h3>
          <dl className="space-y-3 text-sm">
            <Info label="Designation" value={c.designation} />
            <Info label="Nature of business" value={c.nature_of_business} />
            <Info label="Products / services" value={c.products_services} />
            <Info label="First meeting" value={fmtDate(c.initial_meeting_date)} />
          </dl>
          <div className="mt-4 space-y-2 border-t border-[#e6e1e9] pt-4">
            {c.phone_number && <a className={contact} href={`tel:${c.phone_number}`}><Phone className="mt-0.5 h-4 w-4 shrink-0 text-ink-faint" />{c.phone_number}</a>}
            {c.phone_whatsapp && <a className={contact} target="_blank" rel="noreferrer" href={`https://wa.me/${waNumber(c.phone_whatsapp)}`}><MessageCircle className="mt-0.5 h-4 w-4 shrink-0 text-ink-faint" />{c.phone_whatsapp}</a>}
            {c.email && <a className={cx(contact, 'break-all')} href={`mailto:${c.email}`}><Mail className="mt-0.5 h-4 w-4 shrink-0 text-ink-faint" />{c.email}</a>}
            {c.business_address && <div className="flex items-start gap-2 text-sm"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-ink-faint" /><span className="whitespace-pre-wrap">{c.business_address}</span></div>}
            {c.client_info_drive && <a className={contact} target="_blank" rel="noreferrer" href={c.client_info_drive}><ExternalLink className="mt-0.5 h-4 w-4 shrink-0 text-ink-faint" />Client drive folder</a>}
          </div>
          {c.about && <div className="mt-4 whitespace-pre-wrap rounded-lg bg-[#f5f3f6] p-3 text-sm text-ink-soft">{c.about}</div>}
          {socials.length > 0 && (
            <div className="mt-4 flex flex-wrap gap-2">
              {socials.map((k) => (
                <a key={k} href={c[k]!.startsWith('http') ? c[k]! : `https://${c[k]}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-full border border-[#e6e1e9] px-3 py-1 text-xs capitalize hover:bg-brand-50">
                  <Globe className="h-3 w-3" />{k === 'gmb' ? 'Google Business' : k}
                </a>
              ))}
            </div>
          )}
        </Card>
        <StripeLinksCard data={data} onChanged={onChanged} />
      </div>

      <div className="space-y-4 lg:col-span-2 lg:space-y-6">
        <div className="grid gap-4 md:grid-cols-3">
          <PayCard title="Due" icon={<DollarSign className="h-4 w-4 text-red-500" />} rows={due} amount={left} tone="text-red-600" className={due.length ? 'border-red-300' : ''} total={due.reduce((s, p) => s + left(p), 0)} />
          <PayCard title="Coming up" icon={<Clock className="h-4 w-4 text-brand-700" />} rows={next} amount={left} />
          <PayCard title="Paid" icon={<CheckCircle2 className="h-4 w-4 text-emerald-600" />} rows={paid} amount={(p) => p.amount} tone="text-emerald-600" />
        </div>
        <Card className="p-5">
          <h3 className="mb-4 text-lg font-semibold">Active Contracts</h3>
          {services.length === 0 ? (
            <p className="py-6 text-center text-sm text-ink-soft">No active contracts</p>
          ) : (
            <div className="space-y-3">
              {services.map((x) => {
                const ended = !x.is_ongoing && !!x.expiry_date && x.expiry_date < todayISO();
                return (
                  <div key={x.id} className="flex items-start gap-3 rounded-lg bg-[#f5f3f6]/60 p-4">
                    <FileText className="mt-0.5 h-4 w-4 shrink-0 text-ink-faint" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{x.contract_type}</span>
                        {ended ? <Badge tone="red">Ended</Badge> : <Badge className="capitalize">{(x.billing_frequency || 'one_time').replace('_', '-')}</Badge>}
                      </div>
                      <div className="text-xs text-ink-soft">
                        Started {fmtDate(x.contract_date)}
                        {x.billing_start_date && x.billing_start_date > todayISO() && ` · billing starts ${fmtDate(x.billing_start_date)}`}
                        {!x.is_ongoing && x.expiry_date && ` · ${ended ? 'ended' : 'ends'} ${fmtDate(x.expiry_date)}`}
                      </div>
                    </div>
                    <span className="text-sm font-medium tabular">{money(x.payment_amount)}</span>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

function PayCard({ title, icon, rows, amount, tone, className, total }: { title: string; icon: React.ReactNode; rows: Payment[]; amount: (p: Payment) => number; tone?: string; className?: string; total?: number }) {
  return (
    <Card className={cx('p-5', className)}>
      <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold">{icon}{title}</h3>
      {rows.length === 0 ? (
        <p className="text-sm text-ink-soft">None</p>
      ) : (
        <ul className="space-y-2">
          {rows.slice(0, 3).map((p) => (
            <li key={p.id} className="flex items-start justify-between gap-2 text-sm">
              <span className="min-w-0"><span className="block truncate">{p.contract_type}</span><span className="block text-xs text-ink-faint">{fmtMonth(p.payment_month || p.due_date)}</span></span>
              <span className={cx('shrink-0 font-medium tabular', tone)}>{money(amount(p))}</span>
            </li>
          ))}
        </ul>
      )}
      {rows.length > 3 && <p className="mt-2 text-xs text-ink-faint">+{rows.length - 3} more</p>}
      {!!total && <p className="mt-3 flex justify-between border-t border-[#e6e1e9] pt-2 text-sm font-semibold"><span>Total</span><span className={cx('tabular', tone)}>{money(total)}</span></p>}
    </Card>
  );
}

const Info = ({ label, value }: { label: string; value: React.ReactNode }) =>
  value ? (
    <div>
      <dt className="text-xs text-ink-faint">{label}</dt>
      <dd className="whitespace-pre-wrap text-ink">{value}</dd>
    </div>
  ) : null;

// ───────────── Stripe links on a client ─────────────
function StripeLinksCard({ data, onChanged }: { data: Overview; onChanged: () => void }) {
  const [adding, setAdding] = useState(false);
  const [plans, setPlans] = useState<StripeLink[]>([]);
  const [pick, setPick] = useState('');
  const [customUrl, setCustomUrl] = useState('');
  const { busy, run } = useAction();
  const toast = useToast();

  const open = async () => {
    setAdding(true);
    setPlans(await db.list<StripeLink>('stripe_links'));
    setPick('');
    setCustomUrl('');
  };
  const assign = async () => {
    if (!pick) return;
    const ok = await run(() => db.create('client_stripe_links', { client_id: data.client.id, stripe_link_id: pick, custom_url: customUrl || null }), 'Payment link assigned');
    if (ok) {
      setAdding(false);
      onChanged();
    }
  };
  const unassign = async (l: StripeLink) => {
    if (!window.confirm(`Remove ${l.name} from this client?`)) return;
    await run(() => db.remove('client_stripe_links', l.assignment_id!), 'Removed');
    onChanged();
  };
  const assigned = new Set(data.stripe_links.map((l) => l.id));

  return (
    <Card className="p-4">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="inline-flex items-center gap-1.5 text-sm font-semibold"><CreditCard className="h-4 w-4 text-brand-600" />Stripe payment links</h3>
        <Button size="sm" variant="ghost" icon={<Plus className="h-3.5 w-3.5" />} onClick={open}>Assign</Button>
      </div>
      {data.stripe_links.length === 0 ? (
        <p className="text-sm text-ink-soft">No payment link assigned.</p>
      ) : (
        <ul className="space-y-2">
          {data.stripe_links.map((l) => {
            const url = l.custom_url || l.url;
            return (
              <li key={l.assignment_id} className="rounded-lg border border-[#e6e1e9] p-2.5">
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium">{l.name}</div>
                    <div className="text-xs text-ink-faint">{money(l.amount, l.currency)} / {l.interval}</div>
                  </div>
                  <button onClick={() => unassign(l)} className="rounded p-1 text-ink-faint hover:bg-red-50 hover:text-red-600" aria-label="Remove"><X className="h-3.5 w-3.5" /></button>
                </div>
                {url ? (
                  <div className="mt-2 flex gap-1.5">
                    <Button size="sm" variant="secondary" icon={<Copy className="h-3.5 w-3.5" />} onClick={() => navigator.clipboard.writeText(url).then(() => toast('Link copied'))}>Copy</Button>
                    <a href={url} target="_blank" rel="noreferrer"><Button size="sm" variant="ghost" icon={<ExternalLink className="h-3.5 w-3.5" />}>Open</Button></a>
                  </div>
                ) : (
                  <p className="mt-1 text-xs text-amber-700">No Stripe URL yet — add it in Accounts → Stripe links.</p>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <Modal open={adding} onClose={() => setAdding(false)} title="Assign a payment link" footer={<><Button variant="secondary" onClick={() => setAdding(false)}>Cancel</Button><Button loading={busy} onClick={assign} disabled={!pick}>Assign</Button></>}>
        <div className="space-y-3">
          <Field label="Plan / link">
            <Select
              value={pick}
              onChange={(e) => setPick(e.target.value)}
              placeholder="Choose…"
              options={plans.filter((p) => !assigned.has(p.id)).map((p) => ({ value: p.id, label: `${p.name} — ${money(p.amount, p.currency)}${p.url ? '' : ' (no URL yet)'}` }))}
            />
          </Field>
          <Field label="Client-specific Stripe link (optional)" hint="Only if this client has their own link instead of the shared plan link">
            <Input type="url" value={customUrl} onChange={(e) => setCustomUrl(e.target.value)} placeholder="https://buy.stripe.com/…" />
          </Field>
          <p className="text-xs text-ink-faint">Categories: {STRIPE_CATEGORIES.map((c) => c.label).join(', ')}.</p>
        </div>
      </Modal>
    </Card>
  );
}

// ───────────── Payments & invoices ─────────────
function PaymentsTab({ data, stripeUrl, onChanged }: { data: Overview; stripeUrl: string | null; onChanged: () => void }) {
  const c = data.client;
  const nav = useNavigate();
  const settings = useSettings();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [markPaid, setMarkPaid] = useState<Payment | null>(null);
  const [editPeriod, setEditPeriod] = useState<Record<string, any> | null>(null);
  const [remind, setRemind] = useState(false);
  const [params, setParams] = useSearchParams();
  const [receiving, setReceiving] = useState(params.get('receive') === '1');
  useEffect(() => {
    if (params.get('receive')) setParams({ tab: 'payments' }, { replace: true });
  }, [params, setParams]);
  const [showPaid, setShowPaid] = useState(false);
  const [showUpcoming, setShowUpcoming] = useState(false);
  const [overdueOnly, setOverdueOnly] = useState(false);
  const { busy, run } = useAction();

  // Overdue = still unpaid (or part-paid) and past its due date: what the client should pay first.
  const overdue = useMemo(
    () => data.payments.filter((p) => OPEN.includes(p.status) && !p.out_of_term && p.due_date < todayISO()).sort((a, b) => a.due_date.localeCompare(b.due_date)),
    [data.payments],
  );
  const overdueTotal = overdue.reduce((s, p) => s + p.amount - (p.amount_paid || 0), 0);

  const upcoming = data.payments.filter((p) => !dueByNow(p) && p.status !== 'paid').length;
  const periods = useMemo(
    () => (overdueOnly ? overdue : data.payments.filter((p) => (p.status === 'paid' ? showPaid : showUpcoming || dueByNow(p)))),
    [data.payments, showPaid, showUpcoming, overdueOnly, overdue],
  );
  const invoiceById = new Map(data.invoices.map((i) => [i.id, i]));
  const unpaid = data.payments.filter((p) => OPEN.includes(p.status) && dueByNow(p));
  const selectedRows = data.payments.filter((p) => selected.has(p.id));

  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const makeInvoice = (rows: Payment[]) =>
    run(async () => {
      const inv = await createDraftInvoice(c, { payments: rows, stripeUrl });
      nav(`/accounts/invoices/${inv.id}`);
    });

  const generate = () =>
    run(async () => {
      const r = await api<{ created: number; invoices: number }>('/payments/generate', { body: { through_month: monthKey() } });
      onChanged();
      return r;
    }).then((r) => r && alertCreated(r.created, r.invoices));

  const alertCreated = (n: number, inv = 0) =>
    window.alert(
      (n ? `${n} new billing period${n === 1 ? '' : 's'} created up to this month (recurring contracts only).` : 'All recurring billing periods are already up to date.') +
        (inv ? `
${inv} monthly invoice${inv === 1 ? '' : 's'} prepared — see Accounts → Invoices.` : ''),
    );

  return (
    <div className="space-y-6">
      {/* Billing periods */}
      <section>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="mr-auto text-sm font-semibold">Payment history</h2>
          <Toggle checked={overdueOnly} onChange={setOverdueOnly} label={<span className={cx('text-xs', overdue.length ? 'font-semibold text-red-600' : 'text-ink-soft')}>Overdue ({overdue.length})</span>} />
          {!overdueOnly && <Toggle checked={showPaid} onChange={setShowPaid} label={<span className="text-xs text-ink-soft">Show paid</span>} />}
          {!overdueOnly && upcoming > 0 && <Toggle checked={showUpcoming} onChange={setShowUpcoming} label={<span className="text-xs text-ink-soft">Later months ({upcoming})</span>} />}
          <Button size="sm" variant="success" icon={<Wallet className="h-3.5 w-3.5" />} onClick={() => setReceiving(true)}>Payment received</Button>
          <Button size="sm" variant="secondary" icon={<RefreshCw className="h-3.5 w-3.5" />} onClick={generate} loading={busy}>Create this month's dues</Button>
          {unpaid.length > 0 && <Button size="sm" variant="secondary" icon={<MessageCircle className="h-3.5 w-3.5" />} onClick={() => setRemind(true)}>Reminder</Button>}
        </div>

        {overdueOnly && overdue.length > 0 && (
          <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3">
            <div className="mr-auto">
              <p className="text-sm font-semibold text-red-700">To pay now: {money(overdueTotal)}</p>
              <p className="text-xs text-red-700/80">
                {overdue.length} overdue month{overdue.length === 1 ? '' : 's'}, oldest due {fmtDate(overdue[0].due_date)}
              </p>
            </div>
            <Button size="sm" variant="secondary" onClick={() => setSelected(new Set(overdue.map((p) => p.id)))}>Select all</Button>
            <Button size="sm" variant="secondary" icon={<MessageCircle className="h-3.5 w-3.5" />} onClick={() => setRemind(true)}>Reminder</Button>
          </div>
        )}

        {selected.size > 0 && (
          <div className="sticky top-14 md:top-2 z-20 mb-3 flex flex-wrap items-center gap-2 rounded-xl bg-ink px-4 py-2.5 text-sm text-white shadow-lg">
            <span className="mr-auto">{selected.size} selected · {money(selectedRows.reduce((s, p) => s + p.amount - (p.amount_paid || 0), 0))}</span>
            <Button size="sm" variant="secondary" onClick={() => setSelected(new Set())}>Clear</Button>
            <Button size="sm" icon={<FilePlus2 className="h-3.5 w-3.5" />} onClick={() => makeInvoice(selectedRows)} loading={busy}>
              {selected.size > 1 ? 'Combined invoice' : 'Invoice'}
            </Button>
          </div>
        )}

        {periods.length === 0 ? (
          <Card><Empty title={overdueOnly ? 'Nothing overdue' : data.contracts.length ? 'Nothing is due' : 'No contracts yet'}>{data.contracts.length ? 'Turn on “Show paid” to see history.' : 'Add a contract to start billing.'}</Empty></Card>
        ) : (
          <Card className="divide-y divide-[#efecf1]">
            {periods.map((p) => {
              const open = ['pending', 'overdue', 'partial'].includes(p.status);
              const inv = p.invoice_id ? invoiceById.get(p.invoice_id) : null;
              return (
                <div key={p.id} className={cx('flex items-start gap-3 px-3 py-3 sm:px-4', selected.has(p.id) && 'bg-brand-50')}>
                  <div className="pt-0.5">
                    {open ? (
                      <button onClick={() => toggle(p.id)} className={cx('flex h-5 w-5 items-center justify-center rounded-md border-2', selected.has(p.id) ? 'border-brand-700 bg-brand-700 text-white' : 'border-[#cfc4d6] hover:border-brand-500')} aria-label="Select">
                        {selected.has(p.id) && <Check className="h-3.5 w-3.5" />}
                      </button>
                    ) : (
                      <div className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-100 text-emerald-700"><Check className="h-3 w-3" /></div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-medium">{fmtMonth(p.payment_month || p.due_date)}</span>
                      {p.out_of_term ? <Badge>Outside contract dates, not counted</Badge> : <StatusBadge status={p.status} />}
                      {inv && <Link to={`/accounts/invoices/${inv.id}`} className="inline-flex items-center gap-1 text-xs text-brand-700 hover:underline"><FileText className="h-3 w-3" />{inv.invoice_number}</Link>}
                    </div>
                    <div className="text-xs text-ink-soft">
                      {p.contract_type} · due {fmtDate(p.due_date)}
                      {p.paid_date && ` · paid ${fmtDate(p.paid_date)}`}
                      {p.free_reason && ` · ${p.free_reason}`}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-medium tabular">{money(p.amount)}</div>
                    {p.status === 'partial' && <div className="text-xs tabular text-emerald-700">paid {money(p.amount_paid)}</div>}
                  </div>
                  <PeriodMenu
                    p={p}
                    onInvoice={() => makeInvoice([p])}
                    onMarkPaid={() => setMarkPaid(p)}
                    onEdit={() => setEditPeriod({ ...p })}
                    onReset={() => run(async () => { await api(`/payments/${p.id}/reset`, { body: {} }); onChanged(); }, 'Reset')}
                    onDelete={() => confirmDelete('this billing period') && run(async () => { await db.remove('payments', p.id); onChanged(); }, 'Deleted')}
                  />
                </div>
              );
            })}
          </Card>
        )}
        <p className="mt-2 text-xs text-ink-faint">Tick several months to send one combined invoice (e.g. SMM + web support). Use “Invoice” on a row for a single month.</p>
      </section>

      <ReceiptHistory receipts={data.receipts} onChanged={onChanged} />
      <ReceivePaymentDialog open={receiving} onClose={() => setReceiving(false)} clientId={c.id} clientName={clientLabel(c)} payments={data.payments} invoices={data.invoices} onDone={onChanged} />

      {/* Invoices */}
      <section>
        <div className="mb-3 flex items-center gap-2">
          <h2 className="mr-auto text-sm font-semibold">Invoices & quotations</h2>
        </div>
        {data.invoices.length === 0 ? (
          <Card><Empty title="No invoices yet" /></Card>
        ) : (
          <Card className="divide-y divide-[#efecf1]">
            {data.invoices.map((i) => (
              <Link key={i.id} to={`/accounts/invoices/${i.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-[#fcfbfd]">
                <FileText className={cx('h-5 w-5 shrink-0', i.doc_type === 'quotation' ? 'text-sky-600' : 'text-brand-600')} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{i.invoice_number}</span>
                    <StatusBadge status={i.status} />
                    {i.doc_type === 'quotation' && <Badge tone="blue">Quote</Badge>}
                  </div>
                  <div className="truncate text-xs text-ink-soft">{i.title} · {fmtDate(i.invoice_date)}</div>
                </div>
                <div className="text-right text-sm">
                  <div className="font-medium tabular">{money(i.total, i.currency)}</div>
                  {i.doc_type === 'invoice' && ['sent', 'partial', 'draft'].includes(i.status) && invoiceBalance(i) > 0 && <div className="text-xs tabular text-red-600">due {money(invoiceBalance(i), i.currency)}</div>}
                </div>
              </Link>
            ))}
          </Card>
        )}
      </section>

      <MarkPaidDialog payment={markPaid} onClose={() => setMarkPaid(null)} onDone={onChanged} />

      <Modal
        open={!!editPeriod}
        onClose={() => setEditPeriod(null)}
        title="Edit billing period"
        footer={<><Button variant="secondary" onClick={() => setEditPeriod(null)}>Cancel</Button><Button loading={busy} onClick={() => run(async () => { await db.update('payments', editPeriod!.id, { amount: editPeriod!.amount, due_date: editPeriod!.due_date, payment_month: editPeriod!.payment_month, notes: editPeriod!.notes, is_free: editPeriod!.is_free, free_reason: editPeriod!.free_reason, status: editPeriod!.is_free ? 'free' : editPeriod!.status === 'free' ? 'pending' : editPeriod!.status }); setEditPeriod(null); onChanged(); }, 'Saved')}>Save</Button></>}
      >
        {editPeriod && (
          <RecordForm
            value={editPeriod}
            onChange={setEditPeriod}
            fields={[
              { key: 'amount', label: 'Amount', type: 'number', required: true },
              { key: 'due_date', label: 'Due date', type: 'date', required: true },
              { key: 'payment_month', label: 'Billing month', type: 'date', hint: 'First day of the month this covers' },
              { key: 'is_free', label: 'Free / waived', type: 'toggle', placeholder: 'No payment expected' },
              { key: 'free_reason', label: 'Reason (if free)', full: true },
              { key: 'notes', label: 'Notes', type: 'textarea' },
            ]}
          />
        )}
      </Modal>

      <WhatsAppDialog
        open={remind}
        onClose={() => setRemind(false)}
        phone={c.phone_whatsapp || c.phone_number}
        clientId={c.id}
        initial={reminderWhatsApp(c.client_name, selectedRows.length ? selectedRows : unpaid, stripeUrl, settings ? bankText(settings.bank) : undefined)}
        onOpened={onChanged}
      />
    </div>
  );
}

function PeriodMenu({ p, onInvoice, onMarkPaid, onEdit, onReset, onDelete }: { p: Payment; onInvoice: () => void; onMarkPaid: () => void; onEdit: () => void; onReset: () => void; onDelete: () => void }) {
  const [open, setOpen] = useState(false);
  const isOpen = ['pending', 'overdue', 'partial'].includes(p.status);
  return (
    <div className="flex items-center gap-1">
      {isOpen && !p.invoice_id && (
        <Button size="sm" variant="secondary" className="hidden sm:inline-flex" icon={<FilePlus2 className="h-3.5 w-3.5" />} onClick={onInvoice}>Invoice</Button>
      )}
      <div className="relative">
        <Button size="icon" variant="ghost" onClick={() => setOpen((x) => !x)} aria-label="More"><MoreHorizontal className="h-4 w-4" /></Button>
        {open && (
          <>
            <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
            <div className="absolute right-0 z-40 mt-1 w-48 overflow-hidden rounded-xl border border-[#e6e1e9] bg-white py-1 shadow-lg" onClick={() => setOpen(false)}>
              {isOpen && <MenuItem icon={<FilePlus2 className="h-4 w-4" />} onClick={onInvoice}>{p.invoice_id ? 'New invoice' : 'Generate invoice'}</MenuItem>}
              {isOpen && <MenuItem icon={<Wallet className="h-4 w-4" />} onClick={onMarkPaid}>Mark paid…</MenuItem>}
              <MenuItem icon={<Pencil className="h-4 w-4" />} onClick={onEdit}>Edit</MenuItem>
              {(p.status === 'paid' || p.status === 'partial' || p.status === 'free') && <MenuItem icon={<RotateCcw className="h-4 w-4" />} onClick={onReset}>Mark unpaid</MenuItem>}
              <MenuItem icon={<Trash2 className="h-4 w-4 text-red-500" />} onClick={onDelete}>Delete</MenuItem>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

const MenuItem = ({ icon, children, onClick }: { icon: React.ReactNode; children: React.ReactNode; onClick: () => void }) => (
  <button onClick={onClick} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-brand-50">{icon}{children}</button>
);

export function MarkPaidDialog({ payment, onClose, onDone }: { payment: Payment | null; onClose: () => void; onDone: () => void }) {
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayISO());
  const [ledger, setLedger] = useState(true);
  const { busy, run } = useAction();
  const due = payment ? payment.amount - (payment.amount_paid || 0) : 0;
  return (
    <Modal
      open={!!payment}
      onClose={onClose}
      title="Mark as paid"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant="success" loading={busy} onClick={() => run(async () => { await api(`/payments/${payment!.id}/mark-paid`, { body: { amount: amount ? Number(amount) : due, paid_date: date, add_to_ledger: ledger } }); onClose(); setAmount(''); onDone(); }, 'Marked paid')}>Save</Button></>}
    >
      {payment && (
        <div className="space-y-3">
          <p className="text-sm text-ink-soft">{payment.contract_type} · {fmtMonth(payment.payment_month || payment.due_date)} — {money(due)} due. Use this when no invoice was sent (e.g. cash). For invoiced amounts, record the payment on the invoice instead.</p>
          <Field label="Amount received" hint="Leave as is for the full amount"><Input type="number" inputMode="decimal" placeholder={String(due)} value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
          <Field label="Date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Toggle checked={ledger} onChange={setLedger} label="Add to the ledger as income" />
        </div>
      )}
    </Modal>
  );
}

// ───────────── Messages ─────────────
function MessagesTab({ data }: { data: Overview }) {
  if (!data.messages.length) return <Card><Empty title="No messages yet">Emails sent and WhatsApp messages prepared from Zen Task show here.</Empty></Card>;
  return (
    <Card className="divide-y divide-[#efecf1]">
      {data.messages.map((m) => (
        <details key={m.id} className="group px-4 py-3">
          <summary className="flex cursor-pointer list-none items-center gap-3">
            {m.channel === 'email' ? <Mail className="h-4 w-4 text-brand-600" /> : <MessageCircle className="h-4 w-4 text-emerald-600" />}
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{m.subject || (m.channel === 'whatsapp' ? 'WhatsApp message' : 'Email')}</div>
              <div className="text-xs text-ink-faint">to {m.recipient} · {fmtDate(m.created_at)} · {m.created_by}</div>
            </div>
            <Badge tone={m.status === 'failed' ? 'red' : m.status === 'sent' ? 'green' : 'gray'}>{m.status === 'prepared' ? 'opened' : m.status}</Badge>
          </summary>
          <div className="mt-2 whitespace-pre-wrap rounded-lg bg-[#f5f3f6] p-3 text-sm text-ink-soft">{m.body}{m.error && <div className="mt-2 text-red-600">{m.error}</div>}</div>
        </details>
      ))}
    </Card>
  );
}
