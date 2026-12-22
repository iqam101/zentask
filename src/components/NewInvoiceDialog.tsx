import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, db } from '@/lib/api';
import { clientLabel, fmtDate, fmtMonth, money, monthKey, rid } from '@/lib/format';
import { createDraftInvoice } from '@/lib/invoice';
import type { Client, Contract, Invoice, LineItem, Payment, StripeLink } from '@/lib/types';
import { Badge, Button, Field, Input, Modal, Select, cx, useAction } from './ui';

type Overview = { contracts: Contract[]; payments: Payment[]; invoices: Invoice[]; stripe_links: StripeLink[] };
type Pkg = { id: string; name: string; description: string | null; price: number; category: string | null };

const OPEN = ['pending', 'overdue', 'partial'];
const FREQ: Record<string, string> = { monthly: 'Monthly', quarterly: 'Quarterly', yearly: 'Yearly', one_time: 'One-time' };
const periodMonth = (p: Payment) => (p.payment_month || p.due_date).slice(0, 7);
const oneOff = (c: Contract) => !c.billing_frequency || c.billing_frequency === 'one_time';
const remaining = (p: Payment) => Math.max(0, p.amount - (p.amount_paid || 0));

type ServiceRow = {
  contract: Contract;
  period: Payment | null;
  amount: number;
  state: 'ready' | 'paid' | 'invoiced' | 'no_amount';
  invoice?: Invoice;
};

/**
 * New invoice / quotation: pick the client, the month you are billing, and which of the client's
 * services (and any packages) go on it. Services become billing periods for that month, so paying
 * the invoice also marks the month paid.
 */
export function NewInvoiceDialog({
  open,
  onClose,
  docType = 'invoice',
  client: fixedClient,
}: {
  open: boolean;
  onClose: () => void;
  docType?: 'invoice' | 'quotation';
  client?: Client;
}) {
  const isQuote = docType === 'quotation';
  const [clients, setClients] = useState<Client[]>([]);
  const [clientId, setClientId] = useState('');
  const [month, setMonth] = useState(monthKey());
  const [ov, setOv] = useState<Overview | null>(null);
  const [packages, setPackages] = useState<Pkg[]>([]);
  const [services, setServices] = useState<Set<string>>(new Set());
  const [earlier, setEarlier] = useState<Set<string>>(new Set());
  const [pkgs, setPkgs] = useState<Set<string>>(new Set());
  const { busy, run } = useAction();
  const nav = useNavigate();

  const client = fixedClient ?? clients.find((c) => c.id === clientId);

  useEffect(() => {
    if (!open) return;
    setMonth(monthKey());
    setPkgs(new Set());
    setClientId(fixedClient?.id ?? '');
    if (!fixedClient) db.list<Client>('clients').then(setClients).catch(() => {});
    db.list<Pkg>('quotation_packages', { is_active: 1 }).then(setPackages).catch(() => {});
  }, [open, fixedClient]);

  useEffect(() => {
    setOv(null);
    if (open && client?.id) api<Overview>(`/clients/${client.id}/overview`).then(setOv).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, client?.id]);

  const rows: ServiceRow[] = useMemo(() => {
    if (!ov) return [];
    const invById = new Map(ov.invoices.map((i) => [i.id, i]));
    return ov.contracts
      .filter((c) => c.is_active)
      .map((contract) => {
        const mine = ov.payments.filter((p) => p.contract_id === contract.id);
        const period = isQuote
          ? null
          : oneOff(contract)
            ? mine.find((p) => OPEN.includes(p.status) && !p.invoice_id) ?? null
            : mine.find((p) => periodMonth(p) === month) ?? null;
        const invoice = period?.invoice_id ? invById.get(period.invoice_id) : undefined;
        const amount = period ? remaining(period) : Number(contract.payment_amount) || 0;
        const state: ServiceRow['state'] =
          period && (period.status === 'paid' || period.status === 'free')
            ? 'paid'
            : invoice
              ? 'invoiced'
              : !amount
                ? 'no_amount'
                : 'ready';
        return { contract, period, amount, state, invoice };
      });
  }, [ov, month, isQuote]);

  const earlierRows = useMemo(
    () =>
      isQuote || !ov
        ? []
        : ov.payments
            .filter((p) => OPEN.includes(p.status) && !p.out_of_term && !p.invoice_id && periodMonth(p) < month)
            .filter((p) => !rows.some((r) => r.period?.id === p.id))
            .sort((a, b) => periodMonth(a).localeCompare(periodMonth(b))),
    [ov, month, rows, isQuote],
  );

  // Invoices: tick the services normally billed for that month (recurring ones, or ones already due then). Quotations start empty.
  useEffect(() => {
    setServices(new Set(rows.filter((r) => !isQuote && r.state === 'ready' && (r.contract.auto_bill || (r.period && !oneOff(r.contract)))).map((r) => r.contract.id)));
    setEarlier(new Set());
  }, [rows, isQuote]);

  const toggle = (set: (f: (s: Set<string>) => Set<string>) => void, id: string) =>
    set((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });

  const total =
    rows.filter((r) => services.has(r.contract.id)).reduce((s, r) => s + r.amount, 0) +
    earlierRows.filter((p) => earlier.has(p.id)).reduce((s, p) => s + remaining(p), 0) +
    packages.filter((p) => pkgs.has(p.id)).reduce((s, p) => s + (Number(p.price) || 0), 0);
  const count = services.size + earlier.size + pkgs.size;

  const create = () =>
    run(async () => {
      if (!client) throw new Error('Choose a client');
      const pays: Payment[] = [];
      const items: LineItem[] = [];
      for (const r of rows.filter((x) => services.has(x.contract.id))) {
        const name = r.contract.contract_type;
        if (isQuote) items.push({ id: rid(), name, description: `${name}${!oneOff(r.contract) ? ` (${FREQ[r.contract.billing_frequency].toLowerCase()})` : ''}`, quantity: 1, unit_price: r.amount });
        else if (r.period) pays.push(r.period);
        else if (oneOff(r.contract)) items.push({ id: rid(), name, description: name, quantity: 1, unit_price: r.amount });
        else pays.push({ ...(await api<Payment>(`/contracts/${r.contract.id}/period`, { body: { month } })), contract_type: name });
      }
      pays.push(...earlierRows.filter((p) => earlier.has(p.id)));
      for (const p of packages.filter((x) => pkgs.has(x.id))) {
        const pname = p.name.trim();
        // On an invoice a package is for the chosen month, e.g. "Standard SMM — December 2026".
        const description = isQuote ? p.description ?? '' : [`${pname} — ${fmtMonth(month)}`, p.description?.trim()].filter(Boolean).join('\n');
        items.push({ id: rid(), name: pname, description, quantity: 1, unit_price: Number(p.price) || 0 });
      }
      const link = ov?.stripe_links.find((l) => l.custom_url || l.url);
      const inv = await createDraftInvoice(client, {
        docType,
        payments: pays,
        items,
        month: isQuote ? undefined : month,
        stripeUrl: !isQuote && link ? link.custom_url || link.url : null,
      });
      onClose();
      nav(`/accounts/invoices/${inv.id}`);
    });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isQuote ? 'New quotation' : 'New invoice'}
      size="lg"
      footer={
        <>
          {client && (
            <span className="mr-auto self-center text-sm text-ink-soft">
              {count ? <>{count} item{count === 1 ? '' : 's'} · <strong className="tabular text-ink">{money(total)}</strong></> : 'Nothing ticked — you will get a blank one'}
            </span>
          )}
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button loading={busy} onClick={create} disabled={!client}>{isQuote ? 'Create quotation' : 'Create invoice'}</Button>
        </>
      }
    >
      <div className="grid gap-3 md:grid-cols-[1fr_auto]">
        {fixedClient ? (
          <Field label="Client"><div className="input bg-[#f5f3f6]">{clientLabel(fixedClient)}</div></Field>
        ) : (
          <Field label="Client">
            <Select value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="Choose a client…" options={clients.filter((c) => c.client_status === 'active').map((c) => ({ value: c.id, label: clientLabel(c) }))} />
          </Field>
        )}
        {!isQuote && (
          <Field label="Billing month">
            <Input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
          </Field>
        )}
      </div>

      {client && !ov && <p className="py-6 text-center text-sm text-ink-soft">Loading the client's services…</p>}

      {client && ov && (
        <div className="mt-4 space-y-4">
          <Section title={isQuote ? "Client's services" : `Services for ${fmtMonth(month)}`}>
            {rows.length === 0 ? (
              <p className="px-3 py-3 text-sm text-ink-soft">This client has no active services. Add one on the client's Contracts tab, or pick a package below.</p>
            ) : (
              rows.map((r) => (
                <Row
                  key={r.contract.id}
                  checked={services.has(r.contract.id)}
                  disabled={r.state !== 'ready'}
                  onToggle={() => toggle(setServices, r.contract.id)}
                  title={r.contract.contract_type}
                  sub={
                    <>
                      <Badge tone={oneOff(r.contract) ? 'gray' : 'brand'}>{oneOff(r.contract) ? 'One-off' : FREQ[r.contract.billing_frequency] ?? r.contract.billing_frequency}</Badge>
                      {!isQuote && r.state === 'paid' && <span className="text-emerald-700">Already paid for {fmtMonth(month)}</span>}
                      {!isQuote && r.state === 'invoiced' && r.invoice && (
                        <span>
                          Already on{' '}
                          <Link to={`/accounts/invoices/${r.invoice.id}`} onClick={onClose} className="text-brand-700 underline">{r.invoice.invoice_number}</Link>
                        </span>
                      )}
                      {r.state === 'no_amount' && <span>No amount set on the contract</span>}
                      {!isQuote && r.state === 'ready' && r.period && <span>Due {fmtDate(r.period.due_date)}</span>}
                      {!isQuote && r.state === 'ready' && !r.period && !oneOff(r.contract) && <span>Adds {fmtMonth(month)} to the payment history</span>}
                    </>
                  }
                  amount={r.state === 'paid' || r.state === 'invoiced' ? null : r.amount}
                />
              ))
            )}
          </Section>

          {earlierRows.length > 0 && (
            <Section title={`Unpaid earlier months (${earlierRows.length})`}>
              {earlierRows.map((p) => (
                <Row
                  key={p.id}
                  checked={earlier.has(p.id)}
                  onToggle={() => toggle(setEarlier, p.id)}
                  title={`${p.contract_type} — ${fmtMonth(p.payment_month || p.due_date)}`}
                  sub={<span>Due {fmtDate(p.due_date)}{p.status === 'overdue' ? ' · overdue' : p.status === 'partial' ? ' · part-paid' : ''}</span>}
                  amount={remaining(p)}
                />
              ))}
            </Section>
          )}

          <Section title={isQuote ? 'Packages' : `Packages for ${fmtMonth(month)}`}>
            {packages.length === 0 ? (
              <p className="px-3 py-3 text-sm text-ink-soft">No packages yet. Add them under Zenthoz → Packages.</p>
            ) : (
              packages.map((p) => (
                <Row key={p.id} checked={pkgs.has(p.id)} onToggle={() => toggle(setPkgs, p.id)} title={p.name.trim()} sub={p.category || p.description ? <span>{[p.category, p.description?.trim()].filter(Boolean).join(' · ')}</span> : null} amount={Number(p.price) || 0} />
              ))
            )}
          </Section>
          <p className="text-xs text-ink-faint">You can change amounts, add lines or remove them on the next screen.</p>
        </div>
      )}
    </Modal>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-ink-soft">{title}</p>
      <div className="divide-y divide-[#efecf1] rounded-xl border border-[#e6e1e9]">{children}</div>
    </div>
  );
}

function Row({ checked, disabled, onToggle, title, sub, amount }: { checked: boolean; disabled?: boolean; onToggle: () => void; title: string; sub?: ReactNode; amount: number | null }) {
  return (
    <label className={cx('flex items-center gap-3 px-3 py-2.5', disabled ? 'opacity-60' : 'cursor-pointer hover:bg-[#fcfbfd]')}>
      <input type="checkbox" className="h-4 w-4 shrink-0 accent-[#8c3cdd]" checked={checked} disabled={disabled} onChange={onToggle} />
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium text-ink">{title}</div>
        {sub && <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-ink-soft">{sub}</div>}
      </div>
      {amount !== null && <span className="text-sm tabular text-ink">{money(amount)}</span>}
    </label>
  );
}
