import { useEffect, useMemo, useState } from 'react';
import { Undo2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '@/lib/api';
import { fmtDate, fmtMonth, money, rid, todayISO } from '@/lib/format';
import { planReceipt, receiptKey, unlinkedInvoices, type ReceiptLine } from '@/lib/receive';
import type { Invoice, Payment, Receipt } from '@/lib/types';
import { METHODS } from './RecordPayment';
import { ask, Badge, Button, Card, Field, Input, Modal, Select, Toggle, useAction } from './ui';

const endOfMonth = () => `${todayISO().slice(0, 7)}-31`;
const sum = (rows: ReceiptLine[], k: 'owed' | 'pays') => Math.round(rows.reduce((s, l) => s + l[k], 0) * 100) / 100;

/** The client paid one amount: take it off their bills oldest first, and show what is still pending. */
export function ReceivePaymentDialog({ open, onClose, clientId, clientName, payments, invoices, onDone }: {
  open: boolean; onClose: () => void; clientId: string; clientName: string; payments: Payment[]; invoices: Invoice[]; onDone: () => void;
}) {
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayISO());
  const [method, setMethod] = useState('bank_transfer');
  const [reference, setReference] = useState('');
  const [ledger, setLedger] = useState(true);
  const [balance, setBalance] = useState(true);
  const [id, setId] = useState('');
  const { busy, run } = useAction();
  useEffect(() => {
    if (!open) return;
    setAmount('');
    setDate(todayISO());
    setReference('');
    setId(`rc_${rid()}${rid()}`);
  }, [open]);

  const { lines, left } = useMemo(() => planReceipt(payments, invoices, Number(amount) || 0), [payments, invoices, amount]);
  const separate = useMemo(() => unlinkedInvoices(invoices), [invoices]);
  const value = Number(amount) || 0;
  // Later months only show when the money reaches them.
  const shown = lines.filter((l) => l.pays > 0 || l.due_date <= endOfMonth());
  const dueNow = lines.filter((l) => l.due_date <= endOfMonth());
  const owedNow = sum(dueNow, 'owed');
  const pending = Math.round((owedNow - sum(dueNow, 'pays')) * 100) / 100;
  // Invoices this payment leaves part-paid
  const partInvoices = [...new Set(lines.filter((l) => l.invoice_id && l.pays > 0).map((l) => l.invoice_id!))].filter((i) => lines.some((l) => l.invoice_id === i && l.pays < l.owed));

  const save = () =>
    run(async () => {
      if (!(value > 0)) throw new Error('Enter the amount received');
      if (left > 0) throw new Error(`That is ${money(left)} more than everything open for this client`);
      await api(`/clients/${clientId}/receive`, { body: { id, amount: value, paid_date: date, method, reference, add_to_ledger: ledger, create_balance_invoice: balance, expect: receiptKey(lines) } });
      onClose();
      onDone();
    }, pending > 0 ? `Payment recorded. ${money(pending)} still pending` : 'Payment recorded. Nothing is pending');

  return (
    <Modal open={open} onClose={onClose} size="lg" title={`Payment received · ${clientName}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant="success" loading={busy} disabled={!(value > 0) || left > 0} onClick={save}>Save payment</Button></>}>
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Amount the client paid (LKR)" hint={<>Due now: {money(owedNow)}. <button type="button" className="text-brand-700 underline" onClick={() => setAmount(String(owedNow))}>Paid all of it</button></>}>
            <Input type="number" inputMode="decimal" min={0} step="any" autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} className="text-lg font-semibold" />
          </Field>
          <Field label="Date received"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="Method"><Select value={method} onChange={(e) => setMethod(e.target.value)} options={METHODS} /></Field>
          <Field label="Reference (slip no., Stripe ID)"><Input value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
        </div>

        <div>
          <div className="mb-1 flex justify-between text-sm font-semibold"><span>What it pays, oldest first</span>{value > 0 && <span className={pending > 0 ? 'text-red-600' : 'text-emerald-700'}>{pending > 0 ? `Still pending: ${money(pending)}` : 'Nothing pending'}</span>}</div>
          {shown.length === 0 ? (
            <p className="rounded-xl border border-[#e6e1e9] px-3 py-4 text-center text-sm text-ink-soft">Nothing is due for this client.</p>
          ) : (
            <ul className="divide-y divide-[#efecf1] rounded-xl border border-[#e6e1e9]">
              {shown.map((l) => {
                const rest = Math.round((l.owed - l.pays) * 100) / 100;
                return (
                  <li key={l.key} className="flex items-center gap-3 px-3 py-2 text-sm">
                    <div className="min-w-0 flex-1">
                      <div className="font-medium">{l.label}, {fmtMonth(l.month)}</div>
                      <div className="text-xs text-ink-faint">Due {fmtDate(l.due_date)}{l.invoice_number && ` · ${l.invoice_number}`}</div>
                    </div>
                    <div className="text-right tabular">
                      {l.pays > 0 && l.pays < l.owed ? <span className="text-xs"><span className="text-emerald-700">{money(l.pays)} paid</span><br /><span className="text-red-600">{money(rest)} left</span></span> : money(l.owed)}
                    </div>
                    <Badge tone={l.pays <= 0 ? 'gray' : rest > 0 ? 'amber' : 'green'}>{l.pays <= 0 ? 'Pending' : rest > 0 ? 'Part paid' : 'Paid'}</Badge>
                  </li>
                );
              })}
            </ul>
          )}
          {left > 0 && <p role="alert" className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{money(left)} is more than everything open, including later months already in the system. Check the amount.</p>}
        </div>

        {separate.length > 0 && (
          <p className="rounded-lg bg-[#f5f3f6] px-3 py-2 text-sm text-ink-soft">
            Not included, because no month is linked to {separate.length === 1 ? 'it' : 'them'}: {separate.map((i, k) => <span key={i.id}>{k > 0 && ', '}<Link className="text-brand-700 underline" to={`/invoices/${i.id}`}>{i.invoice_number}</Link> ({money(i.total - i.amount_paid)})</span>)}. If the client paid {separate.length === 1 ? 'it' : 'one'}, record that on the invoice.
          </p>
        )}

        {partInvoices.length > 0 && <Toggle checked={balance} onChange={setBalance} label={<span className="text-sm">Make a draft balance invoice for what is left on the part-paid invoice</span>} />}
        <Toggle checked={ledger} onChange={setLedger} label={<span className="text-sm">Add to the ledger as income</span>} />
      </div>
    </Modal>
  );
}

export function ReceiptHistory({ receipts, onChanged }: { receipts: Receipt[]; onChanged: () => void }) {
  const { busy, run } = useAction();
  if (!receipts.length) return null;
  return (
    <section>
      <h2 className="mb-3 text-sm font-semibold">Payments received</h2>
      <Card className="divide-y divide-[#efecf1]">
        {receipts.map((r) => (
          <details key={r.id} className="px-4 py-3">
            <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-medium tabular">{money(r.amount)}</span>
              <span className="mr-auto text-sm text-ink-soft">{fmtDate(r.paid_date)} · {METHODS.find((m) => m.value === r.method)?.label ?? r.method}{r.reference && ` · ${r.reference}`}</span>
              <span className="text-xs text-brand-700">What it paid</span>
            </summary>
            <ul className="mt-2 space-y-1 text-sm">
              {r.breakdown.map((l) => (
                <li key={l.key} className="flex justify-between gap-3">
                  <span>{l.label}, {fmtMonth(l.month)}{l.invoice_number && <span className="text-xs text-ink-faint"> · {l.invoice_number}</span>}</span>
                  <span className="tabular">{money(l.pays)}{l.pays < l.owed && <span className="text-xs text-ink-faint"> of {money(l.owed)}</span>}</span>
                </li>
              ))}
            </ul>
            <Button size="sm" variant="ghost" className="mt-2" loading={busy} icon={<Undo2 className="h-3.5 w-3.5" />} onClick={async () => (await ask(`Undo this payment of ${money(r.amount)}? The months it paid become unpaid again and its ledger entry is removed.`)) && run(async () => { await api(`/receipts/${r.id}`, { method: 'DELETE' }); onChanged(); }, 'Payment undone')}>Undo this payment</Button>
          </details>
        ))}
      </Card>
    </section>
  );
}
