import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle, BellRing, CalendarClock, CheckCircle2, Clock, DollarSign, FileText, Loader2, Megaphone, PauseCircle,
  Receipt, Repeat, TrendingUp, Users, Wallet, Zap,
} from 'lucide-react';
import { useApi } from '@/lib/hooks';
import { api } from '@/lib/api';
import { useSettings } from '@/lib/settings';
import { useLiveRates, CURRENCY_FLAGS } from '@/lib/rates';
import { clientLabel, daysUntil, fmtDate, money } from '@/lib/format';
import type { Payment } from '@/lib/types';
import { CheckBox, Badge, Card, Empty, Spinner, Stat, cx, useAction } from '@/components/ui';
import { DuesByClient, sumOwing } from '@/components/DuesByClient';
import { DayHeader } from '@/components/DayHeader';

interface DashboardData {
  clients: { client_status: string; client_type: string; n: number }[];
  outstanding: { n: number; amount: number };
  /** Unpaid payments of active clients that are due this month or earlier. */
  due: Payment[];
  upcoming: Payment[];
  ledger: { balance: number; income: number; expense: number };
  tasks: { id: string; title: string; due_date: string | null; priority: string; client_id: string | null; client_name: string | null }[];
  posts: { id: string; post_date: string; note: string | null; client_id: string; client_name: string; business_name: string | null }[];
  received: { id: string; amount: number; paid_date: string; invoice_number: string; invoice_id: string; client_name: string | null; business_name: string | null }[];
  drafts: { id: string; invoice_number: string; title: string | null; total: number; due_date: string | null; created_by: string | null; client_name: string | null; business_name: string | null }[];
  reminders: { id: string; contract_type: string; reminder_date: string; notes: string | null; client_id: string; client_name: string; business_name: string | null }[];
  bills: { id: string; name: string; amount: number; currency: string; due_date: string; frequency: string; category: string }[];
}

export default function Dashboard() {
  const { data, loading, reload } = useApi<DashboardData>('/dashboard');

  return (
    <div>
      <div className="md:hidden"><DayHeader /></div>
      <div className="space-y-4 px-4 py-4 md:p-6">
        {loading && !data ? (
          <Spinner />
        ) : !data ? (
          <Empty title="Couldn't load the dashboard" />
        ) : (
          <DashboardBody data={data} reload={reload} />
        )}
      </div>
    </div>
  );
}

function DashboardBody({ data, reload }: { data: DashboardData; reload: () => void }) {
  const { run } = useAction();
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const active = data.clients.filter((c) => c.client_status === 'active').reduce((s, c) => s + c.n, 0);
  const recurring = data.clients.filter((c) => c.client_status === 'active' && c.client_type === 'recurring').reduce((s, c) => s + c.n, 0);
  const inactive = data.clients.filter((c) => c.client_status !== 'active').reduce((s, c) => s + c.n, 0);

  // The tick shows at once; if saving fails it is taken back
  const completeTask = async (id: string) => {
    if (ticked.has(id)) return;
    const mark = (on: boolean) => setTicked((s) => { const n = new Set(s); on ? n.add(id) : n.delete(id); return n; });
    mark(true);
    const ok = await run(async () => {
      await api(`/t/tasks/${id}`, { method: 'PATCH', body: { is_completed: 1, completed_at: new Date().toISOString() } });
      return true;
    }, 'Task done');
    if (ok) reload();
    else mark(false);
  };

  const dueClients = new Set(data.due.map((p) => p.client_id)).size;

  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Cash balance" value={money(data.ledger.balance)} tone="brand" sub={<Link to="/accounts?tab=ledger" className="hit hover:underline">Open ledger →</Link>} />
        <Stat label="This month in / out" value={<span className="text-emerald-700">{money(data.ledger.income)}</span>} sub={<span className="text-red-600">− {money(data.ledger.expense)}</span>} />
        <Stat label="Unpaid invoices" value={money(data.outstanding.amount)} tone={data.outstanding.amount > 0 ? 'neg' : undefined} sub={`${data.outstanding.n} open`} />
        <Stat label="Client payments due" value={money(sumOwing(data.due))} tone={data.due.length ? 'neg' : undefined} sub={`${dueClients} client${dueClients === 1 ? '' : 's'} · ${data.due.length} payments`} />
      </div>

      <RatesAndClocks />

      <Reminders data={data} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <ClientTile icon={<Users className="h-5 w-5 text-brand-700" />} tone="bg-brand-700/10" label="Active Clients" value={active} />
        <ClientTile icon={<Repeat className="h-5 w-5 text-emerald-600" />} tone="bg-emerald-50" label="Recurring" value={recurring} />
        <ClientTile icon={<Zap className="h-5 w-5 text-amber-500" />} tone="bg-amber-50" label="One-time" value={active - recurring} />
        <ClientTile icon={<PauseCircle className="h-5 w-5 text-ink-soft" />} tone="bg-[#efecf1]" label="Inactive" value={inactive} />
      </div>

      {/* Client payments: one line per client, only what is due this month or earlier */}
      <Card className={cx('p-4 md:p-5', data.due.length > 0 && 'border-red-300')}>
        <WidgetTitle icon={<DollarSign className="h-4 w-4 text-brand-700" />} title="Client Payments Due" extra={
          data.due.length > 0 && <Badge tone="red">{dueClients} client{dueClients === 1 ? '' : 's'}</Badge>
        } right={<span className="text-xs text-ink-soft">Total due this month and earlier: <span className="text-sm font-semibold text-ink">{money(sumOwing(data.due))}</span></span>} />
        {data.due.length === 0 ? <p className="py-3 text-sm text-ink-soft">No client payments are due.</p> : <DuesByClient rows={data.due} onChanged={reload} />}
        {data.upcoming.length > 0 && (
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer text-xs text-ink-soft hover:text-ink">Coming up in the next 30 days ({data.upcoming.length}), not in the total</summary>
            <ul className="mt-2 divide-y divide-[#efecf1]">
              {data.upcoming.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 py-1.5 text-xs text-ink-soft">
                  <Link to={`/clients/${p.client_id}?tab=payments`} className="min-w-0 truncate py-2.5 md:py-0 hover:underline">{clientLabel(p)} · {p.contract_type} · due {fmtDate(p.due_date)}</Link>
                  <span className="shrink-0 tabular">{money(p.amount - (p.amount_paid || 0))}</span>
                </li>
              ))}
            </ul>
          </details>
        )}
        <div className="mt-2 text-right">
          <Link to="/accounts?tab=receivables" className="hit text-xs font-medium text-brand-700 hover:underline">All receivables →</Link>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <WidgetTitle icon={<CheckCircle2 className="h-4 w-4 text-brand-700" />} title="Client Tasks" right={<Link to="/tasks" className="hit text-xs font-medium text-brand-700 hover:underline">All tasks</Link>} />
          {data.tasks.length === 0 ? (
            <p className="py-3 text-sm text-ink-soft">No open tasks due this week.</p>
          ) : (
            <ul className="space-y-1.5">
              {data.tasks.map((t) => {
                const d = t.due_date ? daysUntil(t.due_date) : null;
                return (
                  <li key={t.id} className="flex items-center gap-3 rounded-lg bg-[#f5f3f6]/60 p-2">
                    <CheckBox checked={ticked.has(t.id)} onChange={() => completeTask(t.id)} label={`Done: ${t.title}`} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm">{t.title}</div>
                      {t.client_name && <Link to={`/clients/${t.client_id}`} className="text-xs text-ink-faint hover:underline">{t.client_name}</Link>}
                    </div>
                    {d !== null && <Badge tone={d < 0 ? 'red' : d === 0 ? 'amber' : 'gray'}>{d < 0 ? `${-d}d late` : d === 0 ? 'Today' : fmtDate(t.due_date, 'day')}</Badge>}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card className="p-4">
          <div>
            <WidgetTitle icon={<Receipt className="h-4 w-4 text-emerald-600" />} title="Recently received" />
            {data.received.length === 0 ? (
              <p className="py-2 text-sm text-ink-soft">No invoice payments recorded yet.</p>
            ) : (
              <ul className="space-y-1.5">
                {data.received.map((r) => (
                  <li key={r.id}>
                    <Link to={`/accounts/invoices/${r.invoice_id}`} className="flex items-center gap-3 rounded-lg bg-[#f5f3f6]/60 p-2 hover:bg-[#efecf1]">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm">{clientLabel(r)}</div>
                        <div className="text-xs text-ink-faint">{r.invoice_number} · {fmtDate(r.paid_date)}</div>
                      </div>
                      <span className="text-sm font-semibold tabular text-emerald-700">{money(r.amount)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>
      </div>

      {data.posts.length > 0 && (
        <Card className="p-4">
          <WidgetTitle icon={<Megaphone className="h-4 w-4 text-brand-700" />} title="Upcoming Client Posts" />
          <div className="flex flex-wrap gap-2">
            {data.posts.map((p) => (
              <Link key={p.id} to={`/clients/${p.client_id}`} className="tile px-3 py-2 text-sm hover:bg-[#efecf1]">
                <span className="font-medium">{fmtDate(p.post_date, 'day')}</span> · {clientLabel(p)}
                {p.note && <span className="text-ink-faint"> — {p.note}</span>}
              </Link>
            ))}
          </div>
        </Card>
      )}

    </>
  );
}

function WidgetTitle({ icon, title, extra, right }: { icon: ReactNode; title: string; extra?: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2">
      {icon}
      <h3 className="text-sm font-semibold md:text-base">{title}</h3>
      {extra}
      {right && <div className="ml-auto">{right}</div>}
    </div>
  );
}

const ClientTile = ({ icon, tone, label, value }: { icon: ReactNode; tone: string; label: string; value: ReactNode }) => (
  <Link to="/clients" className="card flex items-center gap-3 p-4 transition-shadow hover:shadow-medium">
    <span className={cx('flex h-10 w-10 shrink-0 items-center justify-center rounded-lg', tone)}>{icon}</span>
    <span>
      <span className="block text-xs text-ink-soft">{label}</span>
      <span className="block text-xl font-bold tabular">{value}</span>
    </span>
  </Link>
);

// ───────────── Reminders: invoices to send, contract reminders, company bills ─────────────
function Reminders({ data }: { data: DashboardData }) {
  const items: { key: string; icon: ReactNode; to: string; text: ReactNode; badge: ReactNode }[] = [];
  for (const d of data.drafts) {
    items.push({
      key: `inv-${d.id}`,
      icon: <FileText className="h-4 w-4 text-brand-700" />,
      to: `/accounts/invoices/${d.id}`,
      text: <><span className="font-medium">Send invoice</span> {d.invoice_number} · {clientLabel(d)}{d.title ? ` · ${d.title.replace(/^Invoice — /, '')}` : ''} · {money(d.total)}</>,
      badge: <Badge tone="brand">{d.created_by === 'Monthly billing' ? 'Auto-prepared' : 'Draft'}</Badge>,
    });
  }
  for (const r of data.reminders) {
    const d = daysUntil(r.reminder_date);
    items.push({
      key: `rem-${r.id}`,
      icon: <BellRing className="h-4 w-4 text-amber-600" />,
      to: `/clients/${r.client_id}?tab=contracts`,
      text: <>{clientLabel(r)} — {r.contract_type}{r.notes ? <span className="text-ink-faint"> · {r.notes}</span> : null}</>,
      badge: <Badge tone={d < 0 ? 'red' : d === 0 ? 'amber' : 'gray'}>{d === 0 ? 'Today' : fmtDate(r.reminder_date, 'day')}</Badge>,
    });
  }
  for (const b of data.bills) {
    const d = daysUntil(b.due_date);
    items.push({
      key: `bill-${b.id}`,
      icon: <Wallet className="h-4 w-4 text-ink-soft" />,
      to: '/accounts?tab=bills',
      text: <><span className="font-medium">Pay</span> {b.name} · {b.currency} {b.amount.toLocaleString()}</>,
      badge: <Badge tone={d < 0 ? 'red' : d <= 3 ? 'amber' : 'gray'}>{d < 0 ? `${-d}d overdue` : d === 0 ? 'Today' : `in ${d}d`}</Badge>,
    });
  }
  const owingClients = new Set(data.due.map((p) => p.client_id)).size;
  if (data.due.length) {
    items.push({
      key: 'overdue',
      icon: <CalendarClock className="h-4 w-4 text-red-500" />,
      to: '/accounts?tab=receivables',
      text: <><span className="font-medium">Remind clients</span> — {owingClients} client{owingClients === 1 ? ' owes' : 's owe'} {money(sumOwing(data.due))}</>,
      badge: <Badge tone="red">Due</Badge>,
    });
  }

  return (
    <Card className="border-amber-300/60 bg-amber-50/40 p-4">
      <WidgetTitle icon={<AlertCircle className="h-4 w-4 text-amber-600" />} title="Reminders" extra={items.length > 0 && <Badge tone="amber">{items.length}</Badge>} />
      {items.length === 0 ? (
        <p className="text-sm text-ink-soft">Nothing to remind you about right now.</p>
      ) : (
        <ul className="space-y-1">
          {items.map((i) => (
            <li key={i.key}>
              <Link to={i.to} className="flex items-center gap-3 rounded-lg p-2 text-sm transition-colors hover:bg-white/70">
                {i.icon}
                <span className="min-w-0 flex-1 truncate">{i.text}</span>
                {i.badge}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

// ───────────── Live rates (LKR) and world clocks (V1 widget) ─────────────
function RatesAndClocks() {
  const settings = useSettings();
  const currencies = settings?.dashboard?.currencies ?? ['USD', 'GBP', 'AED', 'EUR'];
  const clocks = settings?.dashboard?.clocks ?? ['America/Los_Angeles', 'Asia/Dubai', 'Europe/London', 'Europe/Berlin'];
  const { rates, loading, updatedAt, error } = useLiveRates(currencies);
  if (!currencies.length && !clocks.length) return null;

  return (
    <div className="grid gap-3 xl:grid-cols-2">
      {currencies.length > 0 && (
        <Card className="p-3 md:p-4">
          <div className="mb-2 flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-brand-700" />
            <h3 className="text-sm font-semibold">Live Rates (LKR)</h3>
            {loading && <Loader2 className="h-3 w-3 animate-spin text-ink-faint" />}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {currencies.map((c) => (
              <div key={c} className="tile flex min-w-0 flex-col p-2">
                <span className="truncate text-[10px] uppercase tracking-wider text-ink-soft">{CURRENCY_FLAGS[c] || ''} 1 {c}</span>
                <span className="truncate text-base font-semibold tabular md:text-lg">{rates[c] ? rates[c].toFixed(2) : '—'}</span>
                <span className="text-[10px] text-ink-soft">LKR</span>
              </div>
            ))}
          </div>
          <p className="mt-2 text-[10px] text-ink-soft">{error ? `Couldn't load rates (${error})` : updatedAt ? `Updated ${new Date(updatedAt).toLocaleTimeString()}` : ''}</p>
        </Card>
      )}
      {clocks.length > 0 && (
        <Card className="p-3 md:p-4">
          <div className="mb-2 flex items-center gap-2">
            <Clock className="h-4 w-4 text-brand-700" />
            <h3 className="text-sm font-semibold">World Clocks</h3>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {clocks.map((tz) => <ClockTile key={tz} tz={tz} />)}
          </div>
        </Card>
      )}
    </div>
  );
}

function ClockTile({ tz }: { tz: string }) {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);
  let time = '—';
  let date = '';
  try {
    time = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit', hour12: true }).format(now);
    date = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', month: 'short', day: 'numeric' }).format(now);
  } catch {
    date = 'Unknown time zone';
  }
  return (
    <div className="tile flex min-w-0 flex-col p-3">
      <span className="truncate text-[10px] uppercase tracking-wider text-ink-soft">{tz.split('/').pop()?.replace(/_/g, ' ')}</span>
      <span className={cx('truncate font-semibold tabular text-lg md:text-xl')}>{time}</span>
      <span className="truncate text-[10px] text-ink-soft">{date}</span>
    </div>
  );
}
