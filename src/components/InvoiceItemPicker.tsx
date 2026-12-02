import { useEffect, useMemo, useState } from 'react';
import { CalendarDays, Package, Plus } from 'lucide-react';
import { api, db } from '@/lib/api';
import { fmtMonth, money, rid } from '@/lib/format';
import type { Contract, Invoice, LineItem, Payment } from '@/lib/types';
import { Badge, Button, Field, Input, Select, cx, useAction } from './ui';

type Overview = { contracts: Contract[]; payments: Payment[]; invoices: Invoice[] };
type Pkg = { id: string; name: string; description: string | null; price: number; category: string | null };

const OPEN = ['pending', 'overdue', 'partial'];
const oneOff = (c: Contract) => !c.billing_frequency || c.billing_frequency === 'one_time';
const periodMonth = (p: Payment) => (p.payment_month || p.due_date).slice(0, 7);
const remaining = (p: Payment) => Math.max(0, p.amount - (p.amount_paid || 0));

/**
 * Shown at the top of an invoice's Items: pick the billing month and add the client's services for that
 * month (linked to the month's billing period, so paying the invoice marks the month paid), or add a package.
 */
export function InvoiceItemPicker({
  invoice,
  onAdd,
}: {
  invoice: Invoice;
  onAdd: (items: LineItem[], month?: string) => void;
}) {
  const isQuote = invoice.doc_type === 'quotation';
  const [month, setMonth] = useState(invoice.invoice_date.slice(0, 7));
  const [ov, setOv] = useState<Overview | null>(null);
  const [packages, setPackages] = useState<Pkg[]>([]);
  const [pkg, setPkg] = useState('');
  const { busy, run } = useAction();

  const load = () => {
    if (invoice.client_id) api<Overview>(`/clients/${invoice.client_id}/overview`).then(setOv).catch(() => setOv(null));
    else setOv(null);
  };
  useEffect(load, [invoice.client_id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    db.list<Pkg>('quotation_packages', { is_active: 1 }).then(setPackages).catch(() => {});
  }, []);

  const onThisInvoice = new Set(invoice.line_items.map((l) => l.payment_id).filter(Boolean));

  const services = useMemo(() => {
    if (!ov) return [];
    return ov.contracts
      .filter((c) => c.is_active)
      .map((c) => {
        const mine = ov.payments.filter((p) => p.contract_id === c.id);
        const period = isQuote ? null : oneOff(c) ? mine.find((p) => OPEN.includes(p.status) && (!p.invoice_id || onThisInvoice.has(p.id))) ?? null : mine.find((p) => periodMonth(p) === month) ?? null;
        const amount = period ? remaining(period) : Number(c.payment_amount) || 0;
        let state: 'add' | 'added' | 'paid' | 'other' | 'none' = 'add';
        if (period && onThisInvoice.has(period.id)) state = 'added';
        else if (period && (period.status === 'paid' || period.status === 'free')) state = 'paid';
        else if (period?.invoice_id && period.invoice_id !== invoice.id) state = 'other';
        else if (!amount) state = 'none';
        const other = state === 'other' ? ov.invoices.find((i) => i.id === period!.invoice_id) : undefined;
        return { c, period, amount, state, other };
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ov, month, isQuote, invoice.line_items, invoice.id]);

  const addService = (s: (typeof services)[number]) =>
    run(async () => {
      const name = s.c.contract_type;
      if (isQuote) return onAdd([{ id: rid(), name, description: name, quantity: 1, unit_price: s.amount }]);
      let p = s.period;
      if (!p && !oneOff(s.c)) p = await api<Payment>(`/contracts/${s.c.id}/period`, { body: { month } });
      if (!p) return onAdd([{ id: rid(), name, description: name, quantity: 1, unit_price: s.amount }]);
      const m = p.payment_month || p.due_date;
      onAdd([{ id: rid(), name, description: `${name} — ${fmtMonth(m)}`, quantity: 1, unit_price: remaining(p), payment_id: p.id }], m.slice(0, 7));
      load();
    });

  const addPackage = (id: string) => {
    const p = packages.find((x) => x.id === id);
    if (!p) return;
    const name = p.name.trim();
    // On an invoice the package is for the chosen month, e.g. "Standard SMM — December 2026".
    const description = isQuote ? p.description ?? '' : [`${name} — ${fmtMonth(month)}`, p.description?.trim()].filter(Boolean).join('\n');
    onAdd([{ id: rid(), name, description, quantity: 1, unit_price: Number(p.price) || 0 }], isQuote ? undefined : month);
    setPkg('');
  };

  return (
    <div className="mb-4 space-y-3 rounded-xl border border-brand-100 bg-brand-50/40 p-3">
      {invoice.client_id ? (
        <div>
          <div className="mb-2 flex flex-wrap items-end gap-3">
            <p className="flex flex-1 items-center gap-1.5 text-sm font-semibold text-ink">
              <CalendarDays className="h-4 w-4 text-brand-600" />
              {isQuote ? "Client's services" : 'Services for the month'}
            </p>
            {!isQuote && (
              <Field label="Billing month" className="w-44">
                <Input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
              </Field>
            )}
          </div>
          {!ov ? (
            <p className="text-xs text-ink-soft">Loading services…</p>
          ) : services.length === 0 ? (
            <p className="text-xs text-ink-soft">This client has no active services. Add one on the client's Contracts tab.</p>
          ) : (
            <ul className="divide-y divide-[#efecf1] rounded-lg border border-[#e6e1e9] bg-white">
              {services.map((s) => (
                <li key={s.c.id} className="flex items-center gap-2 px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{s.c.contract_type}</div>
                    <div className="text-xs text-ink-soft">
                      {s.state === 'paid' && <span className="text-emerald-700">Paid for {fmtMonth(month)}</span>}
                      {s.state === 'other' && <>On {s.other?.invoice_number ?? 'another invoice'}</>}
                      {s.state === 'none' && 'No amount set on the contract'}
                      {(s.state === 'add' || s.state === 'added') && <>{money(s.amount)}{!isQuote && !oneOff(s.c) ? ` · ${fmtMonth(month)}` : ''}</>}
                    </div>
                  </div>
                  {s.state === 'added' ? (
                    <Badge tone="green">Added</Badge>
                  ) : (
                    <Button size="sm" variant="secondary" icon={<Plus className="h-3.5 w-3.5" />} disabled={s.state !== 'add' || busy} onClick={() => addService(s)}>
                      Add
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <p className="text-xs text-ink-soft">Choose the client under {isQuote ? 'Prepared for' : 'Bill to'} to add their services for a month.</p>
      )}

      <Field label={<span className="flex items-center gap-1.5"><Package className="h-3.5 w-3.5 text-brand-600" />Add a package</span>}>
        <Select
          value={pkg}
          onChange={(e) => addPackage(e.target.value)}
          placeholder={packages.length ? 'Choose a package…' : 'No packages yet — add them under Zenthoz → Packages'}
          options={packages.map((p) => ({ value: p.id, label: `${p.name.trim()} — ${money(Number(p.price) || 0)}` }))}
          className={cx(!packages.length && 'text-ink-faint')}
        />
      </Field>
    </div>
  );
}
