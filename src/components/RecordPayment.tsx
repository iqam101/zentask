import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { money, todayISO } from '@/lib/format';
import { invoiceBalance } from '@/lib/invoice';
import type { Invoice } from '@/lib/types';
import { Button, Field, Input, Modal, Select, Textarea, Toggle, useAction } from './ui';

export const METHODS = [
  { value: 'bank_transfer', label: 'Bank transfer' },
  { value: 'stripe', label: 'Stripe (card)' },
  { value: 'cash', label: 'Cash' },
  { value: 'cheque', label: 'Cheque' },
  { value: 'other', label: 'Other' },
];

/** Record money received on an invoice. If it's a part payment, the balance moves to a new draft invoice. */
export function RecordPaymentDialog({
  invoice,
  open,
  onClose,
  onDone,
}: {
  invoice: Invoice;
  open: boolean;
  onClose: () => void;
  onDone: (balanceInvoiceId?: string) => void;
}) {
  const due = invoiceBalance(invoice);
  const [mode, setMode] = useState<'full' | 'part'>('full');
  const [amount, setAmount] = useState<string>(String(due));
  const [date, setDate] = useState(todayISO());
  const [method, setMethod] = useState('bank_transfer');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [ledger, setLedger] = useState(true);
  const [balanceInvoice, setBalanceInvoice] = useState(true);
  const { busy, run } = useAction();

  useEffect(() => {
    if (open) {
      setMode('full');
      setAmount(String(due));
      setDate(todayISO());
      setReference('');
      setNote('');
    }
  }, [open, due]);

  const value = mode === 'full' ? due : Number(amount) || 0;
  const remaining = Math.max(0, Math.round((due - value) * 100) / 100);

  const save = () =>
    run(async () => {
      if (!(value > 0)) throw new Error('Enter the amount received');
      if (value > due + 0.009) throw new Error(`That's more than the balance due (${money(due)})`);
      const r = await api<{ balance_invoice?: { id: string } | null }>(`/invoices/${invoice.id}/payments`, {
        body: { amount: value, paid_date: date, method, reference, note, add_to_ledger: ledger, create_balance_invoice: balanceInvoice },
      });
      onClose();
      onDone(r.balance_invoice?.id);
    }, remaining > 0 ? 'Part payment recorded' : 'Payment recorded — invoice paid');

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Record payment · ${invoice.invoice_number}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="success" loading={busy} onClick={save}>Save payment</Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="rounded-xl bg-brand-50 px-4 py-3 text-sm">
          <div className="flex justify-between"><span className="text-ink-soft">Invoice total</span><span className="tabular">{money(invoice.total, invoice.currency)}</span></div>
          {invoice.amount_paid > 0 && <div className="flex justify-between"><span className="text-ink-soft">Already paid</span><span className="tabular text-emerald-700">{money(invoice.amount_paid, invoice.currency)}</span></div>}
          <div className="mt-1 flex justify-between font-semibold"><span>Balance due</span><span className="tabular">{money(due, invoice.currency)}</span></div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {(['full', 'part'] as const).map((m) => (
            <button
              key={m}
              onClick={() => setMode(m)}
              className={`rounded-xl border px-3 py-3 text-left text-sm transition ${mode === m ? 'border-brand-600 bg-brand-50 ring-2 ring-brand-200' : 'border-[#e2dce7] hover:bg-brand-50'}`}
            >
              <div className="font-semibold">{m === 'full' ? 'Paid in full' : 'Part payment'}</div>
              <div className="text-xs text-ink-soft">{m === 'full' ? money(due, invoice.currency) : 'Client pays the rest later'}</div>
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {mode === 'part' && (
            <Field label="Amount received" className="sm:col-span-2">
              <Input type="number" inputMode="decimal" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />
            </Field>
          )}
          <Field label="Date received">
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Method">
            <Select value={method} onChange={(e) => setMethod(e.target.value)} options={METHODS} />
          </Field>
          <Field label="Reference (slip no., Stripe ID)" className="sm:col-span-2">
            <Input value={reference} onChange={(e) => setReference(e.target.value)} />
          </Field>
          <Field label="Note" className="sm:col-span-2">
            <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Client will pay the rest next week" />
          </Field>
        </div>

        {mode === 'part' && value > 0 && remaining > 0 && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <div className="font-semibold">Pending balance: {money(remaining, invoice.currency)}</div>
            <div className="mt-2"><Toggle checked={balanceInvoice} onChange={setBalanceInvoice} label="Create a balance invoice for the remaining amount" /></div>
            <p className="mt-1 text-xs">
              {balanceInvoice
                ? 'A new draft invoice will list what is still owed, with a note showing this payment. This invoice is then closed as "balance moved".'
                : 'This invoice stays open as part-paid.'}
            </p>
          </div>
        )}

        <Toggle checked={ledger} onChange={setLedger} label="Add to the ledger as income" />
      </div>
    </Modal>
  );
}
