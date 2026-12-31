import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CheckCircle2, ChevronDown, FilePlus2, FileText, MessageSquare, Phone, Wallet } from 'lucide-react';
import { api, db } from '@/lib/api';
import { clientLabel, fmtDate, fmtMonth, lateLabel, money, waNumber } from '@/lib/format';
import { createDraftInvoice, reminderWhatsApp } from '@/lib/invoice';
import { bankText, useSettings } from '@/lib/settings';
import type { Client, Payment, StripeLink } from '@/lib/types';
import { Badge, Button, cx, useAction } from './ui';
import { MarkPaidDialog } from '@/pages/ClientDetail';

export const owing = (p: Payment) => p.amount - (p.amount_paid || 0);
export const sumOwing = (rows: Payment[]) => rows.reduce((s, p) => s + owing(p), 0);
const monthOf = (p: Payment) => (p.payment_month || p.due_date).slice(0, 7);

/**
 * Payments due this month or earlier, one line per client. Opening a client lists its payments by month and
 * service with the total. `rows` must hold only payments due by the end of this month, so totals never include future ones.
 */
export function DuesByClient({ rows, onChanged }: { rows: Payment[]; onChanged: () => void }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [markPaid, setMarkPaid] = useState<Payment | null>(null);
  const settings = useSettings();
  const { busy, run } = useAction();
  const nav = useNavigate();

  const groups = useMemo(() => {
    const m = new Map<string, Payment[]>();
    for (const p of rows) m.set(p.client_id!, [...(m.get(p.client_id!) ?? []), p]);
    return [...m.entries()]
      .map(([id, list]) => {
        const sorted = [...list].sort((a, b) => a.due_date.localeCompare(b.due_date));
        const months = [...new Set(sorted.map(monthOf))].sort();
        return { id, rows: sorted, total: sumOwing(sorted), months, services: [...new Set(sorted.map((p) => p.contract_type!))] };
      })
      .sort((a, b) => b.total - a.total);
  }, [rows]);

  const invoice = (clientId: string, list: Payment[]) =>
    run(async () => {
      const [c, ov] = await Promise.all([db.get<Client>('clients', clientId), api<{ stripe_links: StripeLink[] }>(`/clients/${clientId}/overview`)]);
      const link = ov.stripe_links.find((l) => l.custom_url || l.url);
      const inv = await createDraftInvoice(c, { payments: list, stripeUrl: link ? link.custom_url || link.url : null });
      nav(`/accounts/invoices/${inv.id}`);
    });

  return (
    <div className="space-y-2">
      {groups.map((g) => {
        const first = g.rows[0];
        const open = openId === g.id;
        const phone = first.phone_whatsapp || first.phone_number;
        const notInvoiced = g.rows.filter((p) => !p.invoice_id);
        const msg = reminderWhatsApp(first.client_name ?? '', g.rows, null, settings ? bankText(settings.bank) : undefined);
        return (
          <div key={g.id} className={cx('overflow-hidden rounded-lg border bg-white transition-shadow', open ? 'border-brand-300 shadow-medium' : 'border-[#e6e1e9] hover:shadow-medium')}>
            <button onClick={() => setOpenId(open ? null : g.id)} aria-expanded={open} className="flex w-full items-center gap-3 p-3 text-left sm:gap-4 sm:p-4">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-700/10 font-semibold text-brand-700">{clientLabel(first).slice(0, 1).toUpperCase()}</span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-semibold">{clientLabel(first)}</span>
                  <Badge tone="red">{g.rows.length} pending payment{g.rows.length === 1 ? '' : 's'}</Badge>
                </span>
                <span className="block text-sm text-ink-soft">
                  {fmtMonth(g.months[0])}{g.months.length > 1 && ` to ${fmtMonth(g.months[g.months.length - 1])}`}
                  <span className="hidden sm:inline"> · {g.services.join(', ')}</span>
                </span>
              </span>
              <span className="shrink-0 text-right">
                <span className="block font-semibold tabular text-red-600">{money(g.total)}</span>
                <span className="block text-xs text-ink-faint">due</span>
              </span>
              <ChevronDown className={cx('h-4 w-4 shrink-0 text-ink-faint transition-transform', open && 'rotate-180')} />
            </button>

            {open && (
              <div className="border-t border-[#e6e1e9] bg-[#faf9fb] p-3 sm:p-4">
                <div className="space-y-3">
                  {g.months.map((m) => {
                    const list = g.rows.filter((p) => monthOf(p) === m);
                    return (
                      <div key={m} className="rounded-lg border border-[#e6e1e9] bg-white">
                        <div className="flex items-center justify-between border-b border-[#efecf1] px-3 py-2 text-sm font-semibold">
                          <span>{fmtMonth(m)}</span>
                          <span className="tabular">{money(sumOwing(list))}</span>
                        </div>
                        {list.map((p) => (
                          <div key={p.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                <span>{p.contract_type}</span>
                                {p.status === 'partial' && <Badge tone="amber">{money(p.amount_paid)} of {money(p.amount)} paid</Badge>}
                              </div>
                              <div className="text-xs text-ink-soft">Due {fmtDate(p.due_date)} · {lateLabel(p.due_date)}</div>
                            </div>
                            <span className="tabular">{money(owing(p))}</span>
                            {p.invoice_id ? (
                              // Invoiced months are paid on the invoice, so its balance stays right.
                              <Link to={`/accounts/invoices/${p.invoice_id}`} title="Open the invoice" className="hit rounded-md p-1.5 text-brand-700 hover:bg-brand-50"><FileText className="h-4 w-4" /></Link>
                            ) : (
                              <button onClick={() => setMarkPaid(p)} title="Mark paid" aria-label="Mark paid" className="hit rounded-md p-1.5 text-emerald-600 hover:bg-emerald-50"><CheckCircle2 className="h-4 w-4" /></button>
                            )}
                          </div>
                        ))}
                      </div>
                    );
                  })}
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <div className="mr-auto text-sm font-semibold">Total due: <span className="tabular text-red-600">{money(g.total)}</span></div>
                  {phone && (
                    <a href={`https://wa.me/${waNumber(phone)}?text=${encodeURIComponent(msg)}`} target="_blank" rel="noopener noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-600 px-2.5 text-xs font-medium text-white hover:bg-emerald-700">
                      <MessageSquare className="h-3.5 w-3.5" />Reminder
                    </a>
                  )}
                  {phone && <a href={`tel:${phone}`} aria-label="Call" title="Call" className="inline-flex h-8 items-center rounded-lg border border-[#e2dce7] bg-white px-2.5 text-ink-soft hover:bg-brand-50"><Phone className="h-3.5 w-3.5" /></a>}
                  {notInvoiced.length > 0 && (
                    <Button size="sm" variant="secondary" loading={busy} icon={<FilePlus2 className="h-3.5 w-3.5" />} onClick={() => invoice(g.id, notInvoiced)}>
                      Invoice {notInvoiced.length === g.rows.length ? 'all' : `the ${notInvoiced.length} not invoiced`}
                    </Button>
                  )}
                  <Link to={`/clients/${g.id}?tab=payments&receive=1`} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-brand-700 px-2.5 text-xs font-medium text-white hover:bg-brand-800"><Wallet className="h-3.5 w-3.5" />Payment received</Link>
                  <Link to={`/clients/${g.id}?tab=payments`} className="inline-flex h-8 items-center rounded-lg px-2.5 text-xs font-medium text-brand-700 hover:bg-brand-50">Open client</Link>
                </div>
              </div>
            )}
          </div>
        );
      })}
      <MarkPaidDialog payment={markPaid} onClose={() => setMarkPaid(null)} onDone={onChanged} />
    </div>
  );
}
