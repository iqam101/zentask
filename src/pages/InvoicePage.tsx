import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft, Ban, CheckCircle2, Download, ExternalLink, FileText, HardDrive, Mail, MessageCircle, Plus, Save, Send, Trash2, Undo2, Wallet, ArrowRight,
} from 'lucide-react';
import { api, db } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { clientLabel, fmtDate, fmtMonth, money, rid } from '@/lib/format';
import { bankText, useSettings } from '@/lib/settings';
import { clientSnapshot, invoiceBalance, invoiceEmail, invoiceWhatsApp, lineTotal, totals } from '@/lib/invoice';
import { driveApi, type DriveFile } from '@/lib/drive';
import { downloadPdf, pdfBase64, pdfBlob } from '@/lib/pdf';
import type { Client, Invoice, InvoicePayment, LineItem, Payment, StripeLink } from '@/lib/types';
import { senderOf } from '@/lib/mailText';
import { InvoiceDocument } from '@/components/InvoiceDocument';
import { InvoiceItemPicker } from '@/components/InvoiceItemPicker';
import { EmailDialog, WhatsAppDialog } from '@/components/Messaging';
import { METHODS, RecordPaymentDialog } from '@/components/RecordPayment';
import { ask, Badge, Button, Card, Field, Input, Modal, Select, Spinner, StatusBadge, Tabs, Textarea, Toggle, confirmDelete, cx, useAction, useToast } from '@/components/ui';

interface Loaded {
  invoice: Invoice;
  payments: InvoicePayment[];
  messages: { id: string; channel: string; recipient: string; subject: string | null; status: string; error: string | null; created_at: string; created_by: string }[];
}

export default function InvoicePage() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const settings = useSettings();
  const { data, loading, reload } = useApi<Loaded>(`/invoices/${id}`, [id]);
  const [inv, setInv] = useState<Invoice | null>(null);
  const [dirty, setDirty] = useState(false);
  const [view, setView] = useState<'edit' | 'preview'>('edit');
  const [dialog, setDialog] = useState<null | 'email' | 'whatsapp' | 'pay' | 'add'>(null);
  const [client, setClient] = useState<Client | null>(null);
  const [clients, setClients] = useState<Client[]>([]);
  const [links, setLinks] = useState<StripeLink[]>([]);
  const drive = useApi<{ connected: boolean; file: DriveFile | null }>(id ? `/drive/invoices/${id}` : null, [id]);
  const [savingDrive, setSavingDrive] = useState(false);
  const pdfRef = useRef<HTMLDivElement>(null);
  const { busy, run } = useAction();

  useEffect(() => {
    if (data) {
      setInv(data.invoice);
      setDirty(false);
    }
  }, [data]);

  useEffect(() => {
    db.list<Client>('clients').then(setClients).catch(() => {});
    db.list<StripeLink>('stripe_links').then(setLinks).catch(() => {});
  }, []);

  useEffect(() => {
    if (inv?.client_id) db.get<Client>('clients', inv.client_id).then(setClient).catch(() => setClient(null));
    else setClient(null);
  }, [inv?.client_id]);

  const set = (patch: Partial<Invoice>) => {
    setInv((x) => (x ? { ...x, ...patch } : x));
    setDirty(true);
  };

  const t = useMemo(() => (inv ? totals(inv.line_items, inv.discount, inv.tax_percent) : null), [inv]);

  if (loading && !inv) return <Spinner />;
  if (!inv || !t || !settings) return <Spinner />;

  const isQuote = inv.doc_type === 'quotation';
  const locked = inv.status === 'carried_forward' || inv.status === 'void';
  const balance = Math.max(0, Math.round((t.total - inv.amount_paid) * 100) / 100);
  const fileName = `${inv.invoice_number || 'invoice'} - ${clientLabel(inv.client_snapshot as any)}.pdf`.replace(/[\\/:*?"<>|]/g, '-');

  const save = async (silent = false) => {
    const saved = await run(() => api<Invoice>(`/invoices/${inv.id}`, { method: 'PATCH', body: inv }), silent ? undefined : 'Saved');
    if (saved) {
      setInv(saved);
      setDirty(false);
    }
    return !!saved;
  };
  const ensureSaved = async () => (dirty ? save(true) : true);

  const doDownload = async () => {
    if (!(await ensureSaved())) return;
    await run(() => downloadPdf(pdfRef.current!, fileName), 'PDF downloaded');
  };

  const saveToDrive = async () => {
    if (!(await ensureSaved())) return;
    setSavingDrive(true);
    const file = await run(async () => driveApi.saveInvoice(inv.id, await pdfBlob(pdfRef.current!, fileName)), 'Saved to Google Drive');
    setSavingDrive(false);
    if (file) drive.setData({ connected: true, file });
  };

  const setStatus = (status: Invoice['status']) =>
    run(async () => {
      await ensureSaved();
      const saved = await api<Invoice>(`/invoices/${inv.id}`, { method: 'PATCH', body: { status, ...(status === 'sent' ? { sent_at: new Date().toISOString() } : {}) } });
      setInv(saved);
      reload();
    }, status === 'void' ? 'Invoice voided' : 'Updated');

  const remove = async () => {
    if (!(await confirmDelete(`${isQuote ? 'quotation' : 'invoice'} ${inv.invoice_number}`))) return;
    const ok = await run(() => api(`/invoices/${inv.id}`, { method: 'DELETE' }), 'Deleted');
    if (ok) nav(inv.client_id ? `/clients/${inv.client_id}?tab=payments` : '/accounts?tab=invoices');
  };

  const undoPayment = async (p: InvoicePayment) => {
    if (!(await ask(`Remove the ${money(p.amount)} payment from ${fmtDate(p.paid_date)}? Its ledger entry is removed too.`))) return;
    await run(() => api(`/invoice-payments/${p.id}`, { method: 'DELETE' }), 'Payment removed');
    reload();
  };

  const convertToInvoice = () =>
    run(async () => {
      const created = await api<Invoice>('/invoices', { body: { ...inv, id: undefined, invoice_number: undefined, doc_type: 'invoice', status: 'draft', title: inv.title.replace(/quotation/i, 'Invoice'), payment_details: bankText(settings.bank), notes: settings.invoice.terms || '' } });
      nav(`/accounts/invoices/${created.id}`);
    }, 'Invoice created from quotation');

  const mailbox = inv.doc_type === 'quotation' ? 'services' : 'accounts';
  const emailDraft = invoiceEmail(inv, senderOf(settings.email, mailbox).signature, client?.email_greeting);
  const clientLinks = links.filter((l) => l.url);

  const actions = (
    <>
      <Button variant="secondary" icon={<Download className="h-4 w-4" />} onClick={doDownload} loading={busy && !dialog && !savingDrive}>PDF</Button>
      {drive.data?.connected ? (
        <>
          <Button variant="secondary" icon={<HardDrive className="h-4 w-4" />} onClick={saveToDrive} disabled={busy} loading={savingDrive}>{drive.data.file ? 'Update in Drive' : 'Save to Drive'}</Button>
          {drive.data.file?.webViewLink && <a href={drive.data.file.webViewLink} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 px-2 text-sm font-medium text-brand-600 hover:underline">View in Drive <ExternalLink className="h-3.5 w-3.5" /></a>}
        </>
      ) : (
        drive.data && <Button variant="secondary" icon={<HardDrive className="h-4 w-4" />} onClick={() => nav('/settings?tab=drive')}>Connect Drive</Button>
      )}
      <Button variant="secondary" icon={<Mail className="h-4 w-4" />} onClick={async () => (await ensureSaved()) && setDialog('email')}>Email</Button>
      <Button variant="secondary" icon={<MessageCircle className="h-4 w-4" />} onClick={async () => (await ensureSaved()) && setDialog('whatsapp')}>WhatsApp</Button>
      {!isQuote && !locked && balance > 0 && (
        <Button variant="success" icon={<Wallet className="h-4 w-4" />} onClick={async () => (await ensureSaved()) && setDialog('pay')}>Record payment</Button>
      )}
      {isQuote && <Button icon={<ArrowRight className="h-4 w-4" />} onClick={convertToInvoice}>Make invoice</Button>}
    </>
  );

  return (
    <div>
      {/* Header */}
      <div className="mb-4 flex flex-wrap items-start gap-3">
        <Link to={inv.client_id ? `/clients/${inv.client_id}?tab=payments` : '/accounts?tab=invoices'} className="hit mt-1 rounded-lg p-1.5 text-ink-soft hover:bg-brand-50" aria-label="Back">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight">{inv.invoice_number}</h1>
            <StatusBadge status={inv.status} />
            {isQuote && <Badge tone="blue">Quotation</Badge>}
            {dirty && <Badge tone="amber">Unsaved</Badge>}
          </div>
          <p className="text-sm text-ink-soft">
            {clientLabel(inv.client_snapshot as any)} · {money(t.total, inv.currency)}
            {!isQuote && inv.amount_paid > 0 && <> · paid {money(inv.amount_paid, inv.currency)} · <strong>due {money(balance, inv.currency)}</strong></>}
          </p>
        </div>
        <div className="flex gap-2">
          <Button icon={<Save className="h-4 w-4" />} onClick={() => save()} disabled={!dirty} loading={busy && dirty}>Save</Button>
        </div>
      </div>

      {inv.status === 'carried_forward' && inv.balance_invoice_id && (
        <Banner tone="brand">
          Part-paid. The remaining balance was moved to a new invoice.{' '}
          <Link className="font-semibold underline" to={`/accounts/invoices/${inv.balance_invoice_id}`}>Open the balance invoice →</Link>
        </Banner>
      )}
      {inv.parent_invoice_id && (
        <Banner tone="blue">
          This is a balance invoice. <Link className="font-semibold underline" to={`/accounts/invoices/${inv.parent_invoice_id}`}>See the original invoice →</Link>
        </Banner>
      )}
      {inv.status === 'void' && <Banner tone="gray">This invoice is void and not counted as owed.</Banner>}

      <div className="mb-4 flex flex-wrap gap-2">{actions}</div>

      <div className="mb-3 xl:hidden">
        <Tabs value={view} onChange={setView} tabs={[{ value: 'edit', label: 'Edit' }, { value: 'preview', label: 'Preview' }]} />
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(360px,420px)_1fr]">
        {/* Editor */}
        <div className={cx('min-w-0 space-y-4', view !== 'edit' && 'hidden xl:block')}>
          <Card className="p-4">
            <h3 className="mb-3 text-sm font-semibold">Details</h3>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Title" className="col-span-2"><Input value={inv.title} onChange={(e) => set({ title: e.target.value })} disabled={locked} /></Field>
              <Field label={isQuote ? 'Quotation no.' : 'Invoice no.'}><Input value={inv.invoice_number ?? ''} onChange={(e) => set({ invoice_number: e.target.value })} disabled={locked} /></Field>
              <Field label="Currency"><Input value={inv.currency} onChange={(e) => set({ currency: e.target.value.toUpperCase() })} disabled={locked} /></Field>
              <Field label="Date"><Input type="date" value={inv.invoice_date} onChange={(e) => set({ invoice_date: e.target.value })} disabled={locked} /></Field>
              <Field label={isQuote ? 'Valid until' : 'Due date'}><Input type="date" value={inv.due_date ?? ''} onChange={(e) => set({ due_date: e.target.value || null })} disabled={locked} /></Field>
            </div>
          </Card>

          <Card className="p-4">
            <h3 className="mb-3 text-sm font-semibold">{isQuote ? 'Prepared for' : 'Bill to'}</h3>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Client" className="col-span-2">
                <Select
                  value={inv.client_id ?? ''}
                  placeholder="— No client —"
                  disabled={locked || inv.amount_paid > 0}
                  options={clients.map((c) => ({ value: c.id, label: clientLabel(c) }))}
                  onChange={(e) => {
                    const c = clients.find((x) => x.id === e.target.value);
                    set({ client_id: c?.id ?? null, client_snapshot: c ? clientSnapshot(c) : inv.client_snapshot });
                  }}
                />
              </Field>
              {(['business_name', 'client_name', 'email', 'phone_number'] as const).map((k) => (
                <Field key={k} label={{ business_name: 'Business', client_name: 'Contact', email: 'Email', phone_number: 'Phone' }[k]}>
                  <Input value={inv.client_snapshot?.[k] ?? ''} onChange={(e) => set({ client_snapshot: { ...inv.client_snapshot, [k]: e.target.value } })} disabled={locked} />
                </Field>
              ))}
              <Field label="Address" className="col-span-2">
                <Textarea rows={2} value={inv.client_snapshot?.business_address ?? ''} onChange={(e) => set({ client_snapshot: { ...inv.client_snapshot, business_address: e.target.value } })} disabled={locked} />
              </Field>
            </div>
          </Card>

          <Card className="p-4">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold">Items</h3>
              {!locked && <Button size="sm" variant="secondary" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setDialog('add')}>More…</Button>}
            </div>
            {!locked && (
              <InvoiceItemPicker
                invoice={inv}
                onAdd={(items, month) =>
                  set({
                    line_items: [...inv.line_items.filter((li) => li.name || li.unit_price), ...items],
                    ...(month && !isQuote && /^invoice$/i.test(inv.title.trim()) ? { title: `Invoice — ${fmtMonth(month)}` } : {}),
                  })
                }
              />
            )}
            <div className="space-y-3">
              {inv.line_items.map((li, i) => (
                <LineEditor
                  key={li.id}
                  li={li}
                  disabled={locked}
                  canRemove={!(li.amount_paid && li.amount_paid > 0)}
                  onChange={(n) => set({ line_items: inv.line_items.map((x, j) => (j === i ? n : x)) })}
                  onRemove={() => set({ line_items: inv.line_items.filter((_, j) => j !== i) })}
                />
              ))}
              {inv.line_items.length === 0 && <p className="text-sm text-ink-faint">No items yet.</p>}
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <Field label="Discount (amount)"><Input type="number" inputMode="decimal" value={inv.discount || ''} onChange={(e) => set({ discount: Number(e.target.value) || 0 })} disabled={locked} /></Field>
              <Field label="Tax %"><Input type="number" inputMode="decimal" value={inv.tax_percent || ''} onChange={(e) => set({ tax_percent: Number(e.target.value) || 0 })} disabled={locked} /></Field>
            </div>
            <div className="mt-3 space-y-1 rounded-lg bg-[#f5f3f6] p-3 text-sm">
              <Row label="Subtotal" value={money(t.subtotal, inv.currency)} />
              {inv.discount > 0 && <Row label="Discount" value={`− ${money(inv.discount, inv.currency)}`} />}
              {inv.tax_percent > 0 && <Row label="Tax" value={money(t.tax, inv.currency)} />}
              <Row label="Total" value={money(t.total, inv.currency)} bold />
              {inv.amount_paid > 0 && <Row label="Paid" value={`− ${money(inv.amount_paid, inv.currency)}`} className="text-emerald-700" />}
              {!isQuote && <Row label="Balance due" value={money(balance, inv.currency)} bold />}
            </div>
          </Card>

          {!isQuote && (
            <Card className="p-4">
              <h3 className="mb-3 text-sm font-semibold">How to pay</h3>
              <div className="space-y-3">
                <Field label="Stripe payment link" hint="Shown on the invoice, email and WhatsApp message">
                  <Select
                    value={clientLinks.some((l) => l.url === inv.stripe_link_url) ? inv.stripe_link_url! : inv.stripe_link_url ? '__custom' : ''}
                    placeholder="— None —"
                    options={[...clientLinks.map((l) => ({ value: l.url!, label: `${l.name} · ${money(l.amount, l.currency)}` })), { value: '__custom', label: 'Custom link…' }]}
                    onChange={(e) => set({ stripe_link_url: e.target.value === '__custom' ? inv.stripe_link_url || 'https://buy.stripe.com/' : e.target.value || null })}
                    disabled={locked}
                  />
                </Field>
                {inv.stripe_link_url && !clientLinks.some((l) => l.url === inv.stripe_link_url) && (
                  <Input value={inv.stripe_link_url} onChange={(e) => set({ stripe_link_url: e.target.value })} disabled={locked} />
                )}
                <Field label={<span className="flex items-center justify-between">Bank details {!locked && <button type="button" className="hit text-brand-700 hover:underline" onClick={() => set({ payment_details: bankText(settings.bank) })}>Reset to saved</button>}</span>}>
                  <Textarea rows={5} value={inv.payment_details ?? ''} onChange={(e) => set({ payment_details: e.target.value })} disabled={locked} />
                </Field>
              </div>
            </Card>
          )}

          <Card className="p-4">
            <h3 className="mb-3 text-sm font-semibold">Notes & footer</h3>
            <div className="space-y-3">
              <Field label={isQuote ? 'Terms & notes' : 'Notes / terms'}><Textarea rows={4} value={inv.notes ?? ''} onChange={(e) => set({ notes: e.target.value })} disabled={locked} /></Field>
              <Field label="Thank-you line"><Input value={inv.thank_you_note ?? ''} onChange={(e) => set({ thank_you_note: e.target.value })} disabled={locked} /></Field>
              <Toggle checked={!!inv.show_director_signature} onChange={(v) => set({ show_director_signature: v ? 1 : 0 })} label="Show signature block" />
              <p className="text-xs text-ink-faint">Header, footer, logo and company details come from <Link to="/settings?tab=branding" className="text-brand-700 hover:underline">Settings → Branding</Link>.</p>
            </div>
          </Card>

          {!isQuote && (data?.payments.length ?? 0) > 0 && (
            <Card className="p-4">
              <h3 className="mb-2 text-sm font-semibold">Payments received</h3>
              <ul className="divide-y divide-[#efecf1]">
                {data!.payments.map((p) => (
                  <li key={p.id} className="flex items-center gap-3 py-2 text-sm">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                    <div className="min-w-0 flex-1">
                      <div className="font-medium tabular">{money(p.amount, inv.currency)}</div>
                      <div className="text-xs text-ink-faint">{fmtDate(p.paid_date)} · {METHODS.find((m) => m.value === p.method)?.label ?? p.method}{p.reference ? ` · ${p.reference}` : ''}{p.note ? ` · ${p.note}` : ''}</div>
                    </div>
                    {!inv.balance_invoice_id && (
                      <Button size="icon" variant="ghost" onClick={() => undoPayment(p)} title="Remove payment"><Undo2 className="h-4 w-4" /></Button>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {(data?.messages.length ?? 0) > 0 && (
            <Card className="p-4">
              <h3 className="mb-2 text-sm font-semibold">Sent</h3>
              <ul className="space-y-1.5 text-xs text-ink-soft">
                {data!.messages.map((m) => (
                  <li key={m.id} className="flex items-start gap-2">
                    {m.channel === 'email' ? <Send className="mt-0.5 h-3.5 w-3.5" /> : <MessageCircle className="mt-0.5 h-3.5 w-3.5" />}
                    <span className="flex-1">
                      {m.channel === 'email' ? 'Email' : 'WhatsApp'} to {m.recipient} · {fmtDate(m.created_at)} by {m.created_by}
                      {m.status === 'failed' && <span className="text-red-600"> — failed: {m.error}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card className="p-4">
            <div className="flex flex-wrap gap-2">
              {!isQuote && inv.status === 'draft' && <Button variant="secondary" size="sm" icon={<Send className="h-3.5 w-3.5" />} onClick={() => setStatus('sent')}>Mark as sent</Button>}
              {!isQuote && inv.status === 'partial' && !inv.balance_invoice_id && (
                <Button variant="secondary" size="sm" icon={<FileText className="h-3.5 w-3.5" />} onClick={() => run(async () => { const b = await api<Invoice>(`/invoices/${inv.id}/balance`, { body: {} }); nav(`/accounts/invoices/${b.id}`); }, 'Balance invoice created')}>
                  Move balance to new invoice
                </Button>
              )}
              {!isQuote && !['void', 'carried_forward', 'paid'].includes(inv.status) && inv.amount_paid === 0 && (
                <Button variant="secondary" size="sm" icon={<Ban className="h-3.5 w-3.5" />} onClick={async () => (await ask('Void this invoice? It will no longer count as owed.')) && setStatus('void')}>Void</Button>
              )}
              {inv.status === 'void' && <Button variant="secondary" size="sm" onClick={() => setStatus('draft')}>Restore</Button>}
              <Button variant="danger" size="sm" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={remove}>Delete</Button>
            </div>
          </Card>
        </div>

        {/* Preview */}
        <div className={cx('min-w-0', view !== 'preview' && 'hidden xl:block')}>
          <div className="xl:sticky xl:top-6">
            <ScaledPage>
              <InvoiceDocument invoice={inv} branding={settings.branding} />
            </ScaledPage>
          </div>
        </div>
      </div>

      {/* Full-size copy used for PDF rendering */}
      <div style={{ position: 'fixed', left: -10000, top: 0 }} aria-hidden>
        <InvoiceDocument ref={pdfRef} invoice={inv} branding={settings.branding} />
      </div>

      <EmailDialog
        open={dialog === 'email'}
        onClose={() => setDialog(null)}
        client={client}
        initial={{ to: inv.client_snapshot?.email || client?.email || '', subject: emailDraft.subject, body: emailDraft.body, mailbox }}
        clientId={inv.client_id}
        invoiceId={inv.id}
        files={[{ id: inv.id, filename: fileName, on: true, get: () => pdfBase64(pdfRef.current!, fileName) }]}
        onSent={reload}
      />
      <WhatsAppDialog
        open={dialog === 'whatsapp'}
        onClose={() => setDialog(null)}
        phone={client?.phone_whatsapp || client?.phone_number || inv.client_snapshot?.phone_number}
        initial={invoiceWhatsApp(inv, settings.branding.company_name)}
        clientId={inv.client_id}
        invoiceId={inv.id}
        onOpened={() => {
          if (inv.status === 'draft' && !isQuote) setStatus('sent');
          else reload();
        }}
      />
      {!isQuote && (
        <RecordPaymentDialog
          invoice={inv}
          open={dialog === 'pay'}
          onClose={() => setDialog(null)}
          onDone={(balanceId) => {
            if (balanceId) {
              toast('Balance invoice ready — review and send it');
              nav(`/accounts/invoices/${balanceId}`);
            } else reload();
          }}
        />
      )}
      <AddItemsDialog
        open={dialog === 'add'}
        onClose={() => setDialog(null)}
        clientId={inv.client_id}
        existing={inv.line_items}
        onAdd={(items) => {
          set({ line_items: [...inv.line_items.filter((li) => li.name || li.unit_price), ...items] });
          setDialog(null);
        }}
      />
    </div>
  );
}

function Banner({ tone, children }: { tone: 'brand' | 'blue' | 'gray'; children: ReactNode }) {
  return (
    <div className={cx('mb-3 rounded-xl px-4 py-3 text-sm', tone === 'brand' && 'bg-brand-50 text-brand-900', tone === 'blue' && 'bg-sky-50 text-sky-900', tone === 'gray' && 'bg-gray-100 text-gray-700')}>
      {children}
    </div>
  );
}

const Row = ({ label, value, bold, className }: { label: string; value: string; bold?: boolean; className?: string }) => (
  <div className={cx('flex justify-between tabular', bold && 'font-semibold', className)}>
    <span>{label}</span>
    <span>{value}</span>
  </div>
);

function LineEditor({ li, onChange, onRemove, disabled, canRemove }: { li: LineItem; onChange: (l: LineItem) => void; onRemove: () => void; disabled?: boolean; canRemove: boolean }) {
  return (
    <div className="rounded-lg border border-[#e6e1e9] p-3">
      <div className="flex gap-2">
        <Input placeholder="Item" value={li.name} onChange={(e) => onChange({ ...li, name: e.target.value })} disabled={disabled} className="font-medium" />
        {!disabled && canRemove && (
          <Button size="icon" variant="ghost" onClick={onRemove} aria-label="Remove item"><Trash2 className="h-4 w-4 text-red-500" /></Button>
        )}
      </div>
      <Textarea rows={2} className="mt-2" placeholder="Description (optional)" value={li.description ?? ''} onChange={(e) => onChange({ ...li, description: e.target.value })} disabled={disabled} />
      <div className="mt-2 grid grid-cols-[70px_1fr_auto] items-end gap-2">
        <Field label="Qty"><Input type="number" inputMode="decimal" value={li.quantity} onChange={(e) => onChange({ ...li, quantity: Number(e.target.value) })} disabled={disabled} /></Field>
        <Field label="Rate"><Input type="number" inputMode="decimal" value={li.unit_price} onChange={(e) => onChange({ ...li, unit_price: Number(e.target.value) })} disabled={disabled} /></Field>
        <div className="pb-2 text-right text-sm font-semibold tabular">{money(lineTotal(li))}</div>
      </div>
      {(li.payment_id || (li.amount_paid ?? 0) > 0) && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {li.payment_id && <Badge tone="brand">Linked to billing period</Badge>}
          {(li.amount_paid ?? 0) > 0 && <Badge tone="green">Paid {money(li.amount_paid)}</Badge>}
        </div>
      )}
    </div>
  );
}

/** Scale the 794px-wide page down to fit its container. */
function ScaledPage({ children }: { children: ReactNode }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [height, setHeight] = useState(1123);
  useLayoutEffect(() => {
    const update = () => {
      if (!outer.current || !inner.current) return;
      const s = Math.min(1, outer.current.clientWidth / 794);
      setScale(s);
      setHeight(inner.current.scrollHeight * s);
    };
    update();
    const ro = new ResizeObserver(update);
    if (outer.current) ro.observe(outer.current);
    if (inner.current) ro.observe(inner.current);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={outer} className="w-full overflow-hidden rounded-xl border border-[#e6e1e9] bg-white shadow-card" style={{ height }}>
      <div ref={inner} style={{ width: 794, transform: `scale(${scale})`, transformOrigin: 'top left' }}>
        {children}
      </div>
    </div>
  );
}

/** Add items from: unpaid billing periods of this client, Stripe plans, service packages, or a blank line. */
function AddItemsDialog({ open, onClose, clientId, existing, onAdd }: { open: boolean; onClose: () => void; clientId: string | null; existing: LineItem[]; onAdd: (items: LineItem[]) => void }) {
  const [tab, setTab] = useState<'periods' | 'plans' | 'packages'>('periods');
  const [periods, setPeriods] = useState<Payment[]>([]);
  const [plans, setPlans] = useState<StripeLink[]>([]);
  const [packages, setPackages] = useState<{ id: string; name: string; description: string | null; price: number; category: string | null }[]>([]);

  useEffect(() => {
    if (!open) return;
    if (clientId) api<{ payments: Payment[] }>(`/clients/${clientId}/overview`).then((o) => setPeriods(o.payments.filter((p) => ['pending', 'overdue', 'partial'].includes(p.status)))).catch(() => {});
    db.list<StripeLink>('stripe_links', { is_active: 1 }).then(setPlans).catch(() => {});
    db.list('quotation_packages', { is_active: 1 }).then(setPackages).catch(() => {});
  }, [open, clientId]);

  const used = new Set(existing.map((l) => l.payment_id).filter(Boolean));
  const available = periods.filter((p) => !used.has(p.id));

  return (
    <Modal open={open} onClose={onClose} title="Add items" size="lg" footer={<Button variant="secondary" onClick={() => onAdd([{ id: rid(), name: '', description: '', quantity: 1, unit_price: 0 }])}>Blank line</Button>}>
      <Tabs className="mb-3" value={tab} onChange={setTab} tabs={[{ value: 'periods', label: `Unpaid periods ${available.length}` }, { value: 'plans', label: 'Support plans' }, { value: 'packages', label: 'Packages' }]} />
      {tab === 'periods' && (
        available.length === 0 ? <p className="py-6 text-center text-sm text-ink-soft">{clientId ? 'No unpaid billing periods that are not already on this invoice.' : 'Choose a client first.'}</p> : (
          <ul className="divide-y divide-[#efecf1]">
            {available.map((p) => (
              <li key={p.id} className="flex items-center gap-3 py-2">
                <div className="min-w-0 flex-1 text-sm">
                  <div className="font-medium">{p.contract_type} — {fmtMonth(p.payment_month || p.due_date)}</div>
                  <div className="text-xs text-ink-faint">Due {fmtDate(p.due_date)} · <StatusBadge status={p.status} /></div>
                </div>
                <span className="text-sm tabular">{money(p.amount - (p.amount_paid || 0))}</span>
                <Button size="sm" onClick={() => onAdd([{ id: rid(), name: p.contract_type || 'Services', description: `${p.contract_type} — ${fmtMonth(p.payment_month || p.due_date)}`, quantity: 1, unit_price: p.amount - (p.amount_paid || 0), payment_id: p.id }])}>Add</Button>
              </li>
            ))}
          </ul>
        )
      )}
      {tab === 'plans' && (
        <ul className="divide-y divide-[#efecf1]">
          {plans.map((p) => (
            <li key={p.id} className="flex items-center gap-3 py-2">
              <div className="min-w-0 flex-1 text-sm font-medium">{p.name}</div>
              <span className="text-sm tabular">{money(p.amount, p.currency)}</span>
              <Button size="sm" onClick={() => onAdd([{ id: rid(), name: p.name, description: `${p.name} (${p.interval})`, quantity: 1, unit_price: p.amount }])}>Add</Button>
            </li>
          ))}
        </ul>
      )}
      {tab === 'packages' && (
        packages.length === 0 ? <p className="py-6 text-center text-sm text-ink-soft">No packages yet. Add them under Company → Packages.</p> : (
          <ul className="divide-y divide-[#efecf1]">
            {packages.map((p) => (
              <li key={p.id} className="flex items-center gap-3 py-2">
                <div className="min-w-0 flex-1 text-sm"><div className="font-medium">{p.name}</div>{p.category && <div className="text-xs text-ink-faint">{p.category}</div>}</div>
                <span className="text-sm tabular">{money(p.price)}</span>
                <Button size="sm" onClick={() => onAdd([{ id: rid(), name: p.name, description: p.description ?? '', quantity: 1, unit_price: p.price }])}>Add</Button>
              </li>
            ))}
          </ul>
        )
      )}
    </Modal>
  );
}
