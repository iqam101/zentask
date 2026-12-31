import { saveInApp } from '@/lib/native';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Download, Pencil, Plus, Trash2 } from 'lucide-react';
import { db } from '@/lib/api';
import { fmtDate, monthKey, num, money, shiftMonth, todayISO } from '@/lib/format';
import { Badge, Button, Card, Field, Input, Modal, Select, Spinner, Stat, Textarea, Toggle, confirmDelete, cx, useAction } from './ui';

interface Entry {
  id: string;
  entry_date: string;
  description: string;
  income: number;
  expense: number;
  is_bbf: number;
  category: string | null;
  client_id: string | null;
  invoice_payment_id: string | null;
  notes: string | null;
  created_at: string;
}
interface Loan { id: string; month_start: string; owner_name: string; direction: string; reason: string | null; amount: number }
interface Credit { id: string; month_start: string; client_name: string; reason: string | null; amount: number }

const CATEGORIES = [
  { value: 'client_payment', label: 'Client payment' },
  { value: 'salary', label: 'Salaries' },
  { value: 'software', label: 'Software & subscriptions' },
  { value: 'ads', label: 'Ad spend' },
  { value: 'office', label: 'Office & utilities' },
  { value: 'transport', label: 'Transport' },
  { value: 'owner', label: 'Owner drawings' },
  { value: 'tax', label: 'Tax & fees' },
  { value: 'other', label: 'Other' },
];

/** Company ledger (moved from the Zenthoz tab): monthly view with B/F, running balance, owner loans and client credits. */
export function Ledger() {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [loans, setLoans] = useState<Loan[]>([]);
  const [credits, setCredits] = useState<Credit[]>([]);
  const [month, setMonth] = useState(monthKey());
  const [editing, setEditing] = useState<Partial<Entry> | null>(null);
  const [loanEdit, setLoanEdit] = useState<Partial<Loan> | null>(null);
  const [creditEdit, setCreditEdit] = useState<Partial<Credit> | null>(null);
  const { busy, run } = useAction();

  const load = async () => {
    const [e, l, c] = await Promise.all([db.list<Entry>('company_ledger'), db.list<Loan>('company_owner_loans'), db.list<Credit>('company_client_credits')]);
    setEntries(e);
    setLoans(l);
    setCredits(c);
  };
  useEffect(() => {
    load();
  }, []);

  // Running balance over the whole ledger; a B/F row resets the balance to its income figure.
  const withBalance = useMemo(() => {
    let bal = 0;
    return (entries ?? []).map((r) => {
      bal = r.is_bbf ? Number(r.income) : bal + Number(r.income) - Number(r.expense);
      return { ...r, balance: bal };
    });
  }, [entries]);

  const monthRows = withBalance.filter((r) => r.entry_date.startsWith(month));
  const before = withBalance.filter((r) => r.entry_date < `${month}-01`);
  const opening = before.length ? before[before.length - 1].balance : 0;
  const income = monthRows.filter((r) => !r.is_bbf).reduce((s, r) => s + Number(r.income), 0);
  const expense = monthRows.reduce((s, r) => s + Number(r.expense), 0);
  const closing = monthRows.length ? monthRows[monthRows.length - 1].balance : opening;

  const ownerBalances = useMemo(() => {
    const m = new Map<string, number>();
    loans.forEach((l) => m.set(l.owner_name, (m.get(l.owner_name) || 0) + (l.direction === 'returned' ? -1 : 1) * Number(l.amount)));
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [loans]);
  const monthCredits = credits.filter((c) => c.month_start.startsWith(month));
  const monthLabel = new Date(`${month}-01T12:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

  const saveEntry = async () => {
    const e = editing!;
    if (!e.description?.trim()) return run(async () => { throw new Error('Description is required'); });
    const body = { entry_date: e.entry_date, description: e.description, income: Number(e.income) || 0, expense: Number(e.expense) || 0, is_bbf: e.is_bbf ? 1 : 0, category: e.category, notes: e.notes };
    const ok = await run(() => (e.id ? db.update('company_ledger', e.id, body) : db.create('company_ledger', body)), 'Saved');
    if (ok) { setEditing(null); load(); }
  };

  const del = async (table: string, id: string, extra = '') => {
    if (!(await confirmDelete(`this row${extra}`))) return;
    await run(() => db.remove(table, id), 'Deleted');
    load();
  };

  const exportCsv = async () => {
    const rows = [['Date', 'Description', 'Category', 'Income', 'Expense', 'Balance'], [`${month}-01`, 'Balance brought forward', '', '', '', String(opening)]];
    monthRows.forEach((r) => rows.push([r.entry_date, r.description, r.category ?? '', String(r.income || ''), String(r.expense || ''), String(r.balance)]));
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const file = new Blob([csv], { type: 'text/csv' });
    if (await saveInApp(file, `ledger-${month}.csv`)) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = `ledger-${month}.csv`;
    a.click();
  };

  if (!entries) return <Spinner />;

  return (
    <div className="space-y-4">
      <Card className="p-3 md:p-4">
        <div className="flex items-center justify-between">
          <Button variant="ghost" size="sm" onClick={() => setMonth(shiftMonth(month, -1))} icon={<ChevronLeft className="h-4 w-4" />}>Prev</Button>
          <button className="text-base font-semibold" onClick={() => setMonth(monthKey())} title="Go to this month">{monthLabel}</button>
          <Button variant="ghost" size="sm" onClick={() => setMonth(shiftMonth(month, 1))}>Next <ChevronRight className="h-4 w-4" /></Button>
        </div>
      </Card>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Opening (B/F)" value={money(opening)} />
        <Stat label="Income" value={money(income)} tone="pos" />
        <Stat label="Expenses" value={money(expense)} tone="neg" />
        <Stat label="Closing balance" value={money(closing)} tone="brand" />
      </div>

      <Card className="border-amber-200 bg-amber-50/60 p-3 md:p-4">
        <div className="mb-1 flex items-center justify-between gap-2">
          <p className="text-sm font-semibold">Owner loans from company <span className="font-normal text-ink-faint">(reference only)</span></p>
          <Button size="sm" variant="secondary" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setLoanEdit({ owner_name: 'Nabeel', direction: 'taken', month_start: `${month}-01` })}>Owner entry</Button>
        </div>
        <p className="mb-2 text-[11px] text-ink-soft">Not deducted from the ledger. When money is paid back, add it to the ledger as income.</p>
        {ownerBalances.length === 0 ? <p className="text-sm text-ink-soft">Nothing recorded.</p> : (
          <div className="grid gap-2 sm:grid-cols-3">
            {ownerBalances.map(([name, amt]) => (
              <div key={name} className="rounded-lg border border-amber-200 bg-white/70 p-2.5">
                <p className="text-[11px] uppercase tracking-wider text-ink-faint">{name}</p>
                <p className="font-semibold tabular text-amber-700">{money(amt)}</p>
              </div>
            ))}
          </div>
        )}
      </Card>

      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-sm font-semibold">Daily ledger</h2>
        <Button size="sm" variant="secondary" icon={<Download className="h-3.5 w-3.5" />} onClick={exportCsv}>CSV</Button>
        <Button size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setEditing({ entry_date: month === monthKey() ? todayISO() : `${month}-01`, income: 0, expense: 0 })}>Add entry</Button>
      </div>

      {/* Desktop table */}
      <Card className="hidden overflow-hidden md:block">
        <table className="w-full text-sm">
          <thead className="bg-[#f5f3f6] text-left text-xs uppercase tracking-wide text-ink-faint">
            <tr>
              <th className="px-4 py-2.5 font-medium">Date</th>
              <th className="px-4 py-2.5 font-medium">Description</th>
              <th className="px-4 py-2.5 text-right font-medium">Income</th>
              <th className="px-4 py-2.5 text-right font-medium">Expense</th>
              <th className="px-4 py-2.5 text-right font-medium">Balance</th>
              <th className="w-20" />
            </tr>
          </thead>
          <tbody className="divide-y divide-[#efecf1]">
            <tr className="bg-brand-50/60 font-medium">
              <td className="px-4 py-2.5 whitespace-nowrap">{fmtDate(`${month}-01`, 'day')}</td>
              <td className="px-4 py-2.5">Balance brought forward <Badge tone="brand" className="ml-1">B/F</Badge></td>
              <td /><td />
              <td className="px-4 py-2.5 text-right tabular font-semibold">{num(opening)}</td>
              <td />
            </tr>
            {monthRows.length === 0 && <tr><td colSpan={6} className="px-4 py-8 text-center text-ink-soft">No entries this month.</td></tr>}
            {monthRows.map((r) => (
              <tr key={r.id} className={cx('hover:bg-[#fcfbfd]', r.is_bbf && 'bg-brand-50/60 font-medium')}>
                <td className="px-4 py-2.5 whitespace-nowrap">{fmtDate(r.entry_date, 'day')}</td>
                <td className="px-4 py-2.5">
                  {r.description}
                  {r.is_bbf ? <Badge tone="brand" className="ml-1">B/F</Badge> : null}
                  {r.invoice_payment_id && <Badge tone="green" className="ml-1">Invoice</Badge>}
                  {r.notes && <div className="text-xs text-ink-faint">{r.notes}</div>}
                </td>
                <td className="px-4 py-2.5 text-right tabular text-emerald-700">{Number(r.income) && !r.is_bbf ? num(r.income) : ''}</td>
                <td className="px-4 py-2.5 text-right tabular text-red-600">{Number(r.expense) ? num(r.expense) : ''}</td>
                <td className="px-4 py-2.5 text-right tabular font-semibold">{num(r.balance)}</td>
                <td className="px-2 py-1.5 text-right whitespace-nowrap">
                  <Button size="icon" variant="ghost" onClick={() => setEditing({ ...r })} aria-label="Edit"><Pencil className="h-4 w-4" /></Button>
                  <Button size="icon" variant="ghost" onClick={() => del('company_ledger', r.id, r.invoice_payment_id ? ' (the invoice payment stays recorded)' : '')} aria-label="Delete"><Trash2 className="h-4 w-4 text-red-500" /></Button>
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot className="bg-[#f5f3f6] text-sm font-semibold">
            <tr>
              <td className="px-4 py-2.5" colSpan={2}>Totals for {monthLabel}</td>
              <td className="px-4 py-2.5 text-right tabular text-emerald-700">{num(income)}</td>
              <td className="px-4 py-2.5 text-right tabular text-red-600">{num(expense)}</td>
              <td className="px-4 py-2.5 text-right tabular">{num(closing)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </Card>

      {/* Phone list */}
      <div className="space-y-2 md:hidden">
        <Card className="flex items-center justify-between bg-brand-50/60 p-3 text-sm font-medium">
          <span>B/F · {fmtDate(`${month}-01`, 'day')}</span>
          <span className="tabular">{money(opening)}</span>
        </Card>
        {monthRows.map((r) => (
          <Card key={r.id} className="p-3">
            <button className="flex w-full items-start gap-3 text-left" onClick={() => setEditing({ ...r })}>
              <div className="w-12 shrink-0 text-xs text-ink-faint">{fmtDate(r.entry_date, 'day')}</div>
              <div className="min-w-0 flex-1 text-sm">{r.description}{r.is_bbf ? <Badge tone="brand" className="ml-1">B/F</Badge> : null}</div>
              <div className="text-right text-sm tabular">
                {Number(r.income) > 0 && !r.is_bbf && <div className="text-emerald-700">+{num(r.income)}</div>}
                {Number(r.expense) > 0 && <div className="text-red-600">−{num(r.expense)}</div>}
                <div className="text-xs text-ink-faint">bal {num(r.balance)}</div>
              </div>
            </button>
          </Card>
        ))}
        {monthRows.length === 0 && <p className="py-6 text-center text-sm text-ink-soft">No entries this month.</p>}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card className="p-4">
          <p className="mb-2 text-sm font-semibold">Owner loans — all time</p>
          {loans.length === 0 ? <p className="text-sm text-ink-soft">Nothing recorded.</p> : (
            <div className="divide-y divide-[#efecf1]">
              {loans.map((l) => (
                <div key={l.id} className="flex items-center gap-2 py-1.5 text-sm">
                  <span className="min-w-0 flex-1 truncate">{l.owner_name}{l.reason && <span className="text-ink-faint"> — {l.reason}</span>}<span className="text-xs text-ink-faint"> · {fmtDate(l.month_start)}</span></span>
                  <Badge tone={l.direction === 'returned' ? 'green' : 'amber'}>{l.direction}</Badge>
                  <span className="tabular font-medium">{num(l.amount)}</span>
                  <Button size="icon" variant="ghost" onClick={() => del('company_owner_loans', l.id)} aria-label="Delete"><Trash2 className="h-3.5 w-3.5 text-red-500" /></Button>
                </div>
              ))}
            </div>
          )}
        </Card>
        <Card className="p-4">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-sm font-semibold">Client credits — {monthLabel}</p>
            <Button size="sm" variant="ghost" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setCreditEdit({ month_start: `${month}-01` })}>Add</Button>
          </div>
          {monthCredits.length === 0 ? <p className="text-sm text-ink-soft">Nothing recorded.</p> : (
            <div className="divide-y divide-[#efecf1]">
              {monthCredits.map((c) => (
                <div key={c.id} className="flex items-center gap-2 py-1.5 text-sm">
                  <span className="min-w-0 flex-1 truncate">{c.client_name}{c.reason && <span className="text-ink-faint"> — {c.reason}</span>}</span>
                  <span className="tabular font-medium">{num(c.amount)}</span>
                  <Button size="icon" variant="ghost" onClick={() => del('company_client_credits', c.id)} aria-label="Delete"><Trash2 className="h-3.5 w-3.5 text-red-500" /></Button>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
      <p className="text-xs text-ink-faint">Payments recorded on invoices are added here automatically. See <Link to="/accounts?tab=invoices" className="hit text-brand-700 hover:underline">Invoices</Link>.</p>

      {/* Entry dialog */}
      <Modal open={!!editing} onClose={() => setEditing(null)} title={editing?.id ? 'Edit entry' : 'Add ledger entry'}
        footer={<>{editing?.id && <Button variant="danger" className="mr-auto" onClick={() => { const id = editing.id!; setEditing(null); del('company_ledger', id); }}>Delete</Button>}<Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button><Button loading={busy} onClick={saveEntry}>Save</Button></>}>
        {editing && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Date"><Input type="date" value={editing.entry_date ?? ''} onChange={(e) => setEditing({ ...editing, entry_date: e.target.value })} /></Field>
            <Field label="Category"><Select value={editing.category ?? ''} placeholder="—" options={CATEGORIES} onChange={(e) => setEditing({ ...editing, category: e.target.value || null })} /></Field>
            <Field label="Description" className="col-span-2"><Input value={editing.description ?? ''} onChange={(e) => setEditing({ ...editing, description: e.target.value })} autoFocus /></Field>
            <Field label={editing.is_bbf ? 'Balance (B/F)' : 'Income (LKR)'}><Input type="number" inputMode="decimal" value={editing.income || ''} onChange={(e) => setEditing({ ...editing, income: Number(e.target.value) })} /></Field>
            <Field label="Expense (LKR)"><Input type="number" inputMode="decimal" value={editing.expense || ''} onChange={(e) => setEditing({ ...editing, expense: Number(e.target.value) })} disabled={!!editing.is_bbf} /></Field>
            <Field label="Notes" className="col-span-2"><Textarea rows={2} value={editing.notes ?? ''} onChange={(e) => setEditing({ ...editing, notes: e.target.value })} /></Field>
            <div className="col-span-2"><Toggle checked={!!editing.is_bbf} onChange={(v) => setEditing({ ...editing, is_bbf: v ? 1 : 0, expense: 0 })} label="Balance brought forward (resets the running balance to this amount)" /></div>
          </div>
        )}
      </Modal>

      <Modal open={!!loanEdit} onClose={() => setLoanEdit(null)} title="Owner loan entry"
        footer={<><Button variant="secondary" onClick={() => setLoanEdit(null)}>Cancel</Button><Button loading={busy} onClick={() => run(async () => { if (!loanEdit!.owner_name || !(Number(loanEdit!.amount) > 0)) throw new Error('Owner and amount are required'); await db.create('company_owner_loans', loanEdit!); setLoanEdit(null); load(); }, 'Saved')}>Save</Button></>}>
        {loanEdit && (
          <div className="space-y-3">
            <Field label="Owner">
              <div className="mb-2 flex gap-2">{['Nabeel', 'Iqam'].map((n) => <Button key={n} size="sm" variant={loanEdit.owner_name === n ? 'primary' : 'secondary'} onClick={() => setLoanEdit({ ...loanEdit, owner_name: n })}>{n}</Button>)}</div>
              <Input value={loanEdit.owner_name ?? ''} onChange={(e) => setLoanEdit({ ...loanEdit, owner_name: e.target.value })} />
            </Field>
            <div className="flex gap-2">
              <Button size="sm" variant={loanEdit.direction === 'taken' ? 'primary' : 'secondary'} onClick={() => setLoanEdit({ ...loanEdit, direction: 'taken' })}>Loan taken (add)</Button>
              <Button size="sm" variant={loanEdit.direction === 'returned' ? 'primary' : 'secondary'} onClick={() => setLoanEdit({ ...loanEdit, direction: 'returned' })}>Returned (deduct)</Button>
            </div>
            <Field label="Amount (LKR)"><Input type="number" inputMode="decimal" value={loanEdit.amount ?? ''} onChange={(e) => setLoanEdit({ ...loanEdit, amount: Number(e.target.value) })} /></Field>
            <Field label="Reason"><Input value={loanEdit.reason ?? ''} onChange={(e) => setLoanEdit({ ...loanEdit, reason: e.target.value })} /></Field>
          </div>
        )}
      </Modal>

      <Modal open={!!creditEdit} onClose={() => setCreditEdit(null)} title="Client credit"
        footer={<><Button variant="secondary" onClick={() => setCreditEdit(null)}>Cancel</Button><Button loading={busy} onClick={() => run(async () => { if (!creditEdit!.client_name) throw new Error('Client name is required'); await db.create('company_client_credits', creditEdit!); setCreditEdit(null); load(); }, 'Saved')}>Save</Button></>}>
        {creditEdit && (
          <div className="space-y-3">
            <Field label="Client"><Input value={creditEdit.client_name ?? ''} onChange={(e) => setCreditEdit({ ...creditEdit, client_name: e.target.value })} /></Field>
            <Field label="Amount (LKR)"><Input type="number" inputMode="decimal" value={creditEdit.amount ?? ''} onChange={(e) => setCreditEdit({ ...creditEdit, amount: Number(e.target.value) })} /></Field>
            <Field label="Reason"><Input value={creditEdit.reason ?? ''} onChange={(e) => setCreditEdit({ ...creditEdit, reason: e.target.value })} /></Field>
          </div>
        )}
      </Modal>
    </div>
  );
}
