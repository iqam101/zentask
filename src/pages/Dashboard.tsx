import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle, BellRing, CalendarClock, CheckCircle2, Clock, DollarSign, FileText, Flame, Loader2, Megaphone, MessageSquare, Phone,
  Receipt, TrendingUp, Users, Wallet,
} from 'lucide-react';
import { useApi } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { useSettings, bankText } from '@/lib/settings';
import { useLiveRates, CURRENCY_FLAGS } from '@/lib/rates';
import { reminderWhatsApp } from '@/lib/invoice';
import { clientLabel, daysUntil, fmtDate, fmtMonth, money, waNumber } from '@/lib/format';
import type { Payment } from '@/lib/types';
import { Badge, Card, Empty, Spinner, Stat, cx, useAction } from '@/components/ui';
import { MarkPaidDialog } from './ClientDetail';

interface DueRow {
  id: string;
  amount: number;
  amount_paid: number;
  due_date: string;
  payment_month: string | null;
  status: string;
  invoice_id: string | null;
  contract_type: string;
  client_id: string;
  client_name: string;
  business_name: string | null;
  phone_whatsapp: string | null;
  phone_number: string | null;
  email: string | null;
}

interface DashboardData {
  clients: { client_status: string; client_type: string; n: number }[];
  outstanding: { n: number; amount: number };
  month_dues: { n: number; amount: number };
  overdue: DueRow[];
  upcoming: DueRow[];
  ledger: { balance: number; income: number; expense: number };
  tasks: { id: string; title: string; due_date: string | null; priority: string; client_id: string | null; client_name: string | null }[];
  posts: { id: string; post_date: string; note: string | null; client_id: string; client_name: string; business_name: string | null }[];
  received: { id: string; amount: number; paid_date: string; invoice_number: string; invoice_id: string; client_name: string | null; business_name: string | null }[];
  drafts: { id: string; invoice_number: string; title: string | null; total: number; due_date: string | null; created_by: string | null; client_name: string | null; business_name: string | null }[];
  reminders: { id: string; contract_type: string; reminder_date: string; notes: string | null; client_id: string; client_name: string; business_name: string | null }[];
  bills: { id: string; name: string; amount: number; currency: string; due_date: string; frequency: string; category: string }[];
}

const QUOTES = [
  'Execute today. Dominate tomorrow.',
  'Discipline beats motivation. Show up anyway.',
  'Comfort is the enemy of greatness.',
  'Results speak. Excuses don’t.',
  'Build empires, not excuses.',
  'Champions train when no one’s watching.',
  'Average is a choice. Reject it.',
  'Dreams don’t work unless you do.',
  'Finish what you started. No excuses.',
  'Your only limit is your discipline.',
  'Action crushes doubt. Move now.',
  'Own your day or it owns you.',
  'Progress over perfection. Always.',
  'Legacy is built daily.',
  'Victory loves preparation.',
];

export default function Dashboard() {
  const { data, loading, reload } = useApi<DashboardData>('/dashboard');

  return (
    <div>
      <DashboardHeader />
      <div className="mx-auto max-w-7xl space-y-4 px-4 py-4 md:px-6">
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

// ───────────── Header: greeting, live clock, daily quote (as in V1) ─────────────
function DashboardHeader() {
  const { user } = useAuth();
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  const h = now.getHours();
  const greeting = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  const dayOfYear = Math.floor((now.getTime() - new Date(now.getFullYear(), 0, 0).getTime()) / 86400000);
  const pad = (n: number) => String(n).padStart(2, '0');

  return (
    <div className="space-y-2 border-b border-[#e6e1e9] bg-white/50 px-4 py-3 sm:space-y-3 sm:px-6 sm:py-4">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-lg font-bold sm:text-2xl">
            {greeting}, <span className="text-brand-700">{user?.name}</span>
          </h1>
          <p className="text-xs text-ink-soft sm:text-sm">
            {now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-xl font-bold tabular sm:text-3xl">
            {pad(now.getHours())}:{pad(now.getMinutes())}
          </p>
          <p className="hidden text-xs text-ink-soft sm:block">{pad(now.getSeconds())} seconds</p>
        </div>
      </div>
      <div className="flex items-center gap-3 rounded-lg border border-brand-700/20 bg-gradient-to-r from-brand-700/10 via-brand-700/5 to-transparent px-3 py-2 sm:px-4 sm:py-3">
        <Flame className="h-4 w-4 shrink-0 animate-pulse text-brand-700 sm:h-5 sm:w-5" />
        <p className="text-xs font-medium italic sm:text-sm">“{QUOTES[dayOfYear % QUOTES.length]}”</p>
      </div>
    </div>
  );
}

function DashboardBody({ data, reload }: { data: DashboardData; reload: () => void }) {
  const { run } = useAction();
  const [markPaid, setMarkPaid] = useState<Payment | null>(null);
  const active = data.clients.filter((c) => c.client_status === 'active').reduce((s, c) => s + c.n, 0);
  const recurring = data.clients.filter((c) => c.client_status === 'active' && c.client_type === 'recurring').reduce((s, c) => s + c.n, 0);
  const inactive = data.clients.filter((c) => c.client_status !== 'active').reduce((s, c) => s + c.n, 0);

  const completeTask = (id: string) =>
    run(async () => {
      await api(`/t/tasks/${id}`, { method: 'PATCH', body: { is_completed: 1, completed_at: new Date().toISOString() } });
      reload();
    }, 'Task done');

  const dues = [...data.overdue, ...data.upcoming];
  const duesTotal = dues.reduce((s, r) => s + r.amount - (r.amount_paid || 0), 0);

  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Cash balance" value={money(data.ledger.balance)} tone="brand" sub={<Link to="/accounts?tab=ledger" className="hover:underline">Open ledger →</Link>} />
        <Stat label="This month in / out" value={<span className="text-emerald-700">{money(data.ledger.income)}</span>} sub={<span className="text-red-600">− {money(data.ledger.expense)}</span>} />
        <Stat label="Unpaid invoices" value={money(data.outstanding.amount)} tone={data.outstanding.amount > 0 ? 'neg' : undefined} sub={`${data.outstanding.n} open`} />
        <Stat label="Still to collect this month" value={money(data.month_dues.amount)} sub={`${data.month_dues.n} billing periods`} />
      </div>

      <RatesAndClocks />

      <Reminders data={data} />

      {/* Upcoming client payments (V1 widget, with reminder / call / mark paid) */}
      <Card className="p-4">
        <WidgetTitle icon={<DollarSign className="h-4 w-4 text-brand-700" />} title="Upcoming Client Payments" extra={
          <>
            <Badge tone="gray">Next 30 days</Badge>
            {data.overdue.length > 0 && <Badge tone="red"><AlertCircle className="mr-1 inline h-3 w-3" />{data.overdue.length} overdue</Badge>}
          </>
        } right={<span className="text-xs text-ink-soft">Total: <span className="font-semibold text-ink">{money(duesTotal)}</span></span>} />
        {dues.length === 0 ? (
          <p className="py-3 text-sm text-ink-soft">No client payments due in the next 30 days.</p>
        ) : (
          <div className="space-y-2">
            {dues.map((r) => (
              <DueItem key={r.id} r={r} onMarkPaid={() => setMarkPaid(r as unknown as Payment)} />
            ))}
          </div>
        )}
        <div className="mt-2 text-right">
          <Link to="/accounts?tab=receivables" className="text-xs font-medium text-brand-700 hover:underline">All receivables →</Link>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <WidgetTitle icon={<CheckCircle2 className="h-4 w-4 text-brand-700" />} title="Client Tasks" right={<Link to="/tasks" className="text-xs font-medium text-brand-700 hover:underline">All tasks</Link>} />
          {data.tasks.length === 0 ? (
            <p className="py-3 text-sm text-ink-soft">No open tasks due this week.</p>
          ) : (
            <ul className="space-y-1.5">
              {data.tasks.map((t) => {
                const d = t.due_date ? daysUntil(t.due_date) : null;
                return (
                  <li key={t.id} className="flex items-center gap-3 rounded-lg bg-[#f5f3f6]/60 p-2">
                    <button onClick={() => completeTask(t.id)} className="h-5 w-5 shrink-0 rounded-md border-2 border-brand-300 hover:border-brand-600 hover:bg-brand-50" aria-label="Mark done" />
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
          <WidgetTitle icon={<Users className="h-4 w-4 text-brand-700" />} title="Clients" right={<Link to="/clients" className="text-xs font-medium text-brand-700 hover:underline">All clients</Link>} />
          <div className="grid grid-cols-3 gap-2">
            <Tile label="Recurring" value={recurring} />
            <Tile label="One-time" value={active - recurring} />
            <Tile label="Inactive" value={inactive} />
          </div>
          <div className="mt-4">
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

      <MarkPaidDialog payment={markPaid} onClose={() => setMarkPaid(null)} onDone={() => { setMarkPaid(null); reload(); }} />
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

const Tile = ({ label, value }: { label: string; value: ReactNode }) => (
  <div className="tile p-2.5">
    <div className="text-[10px] uppercase tracking-wider text-ink-soft">{label}</div>
    <div className="text-lg font-semibold tabular">{value}</div>
  </div>
);

function DueItem({ r, onMarkPaid }: { r: DueRow; onMarkPaid: () => void }) {
  const settings = useSettings();
  const days = daysUntil(r.due_date);
  const left = r.amount - (r.amount_paid || 0);
  const phone = r.phone_whatsapp || r.phone_number;
  const msg = reminderWhatsApp(r.client_name, [r as unknown as Payment], null, settings ? bankText(settings.bank) : undefined);
  return (
    <div className="flex items-center justify-between gap-2 rounded-lg bg-[#f5f3f6]/60 p-2 transition-colors hover:bg-[#efecf1]">
      <Link to={`/clients/${r.client_id}?tab=payments`} className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="truncate text-sm font-medium">{clientLabel(r)}</span>
          <span className="truncate text-xs text-ink-soft">• {r.contract_type}</span>
          {days < 0 ? <Badge tone="red">{-days}d overdue</Badge> : days === 0 ? <Badge tone="red">Due today</Badge> : <Badge tone={days <= 7 ? 'amber' : 'gray'}>in {days}d</Badge>}
          {r.status === 'partial' && <Badge tone="amber">Part-paid</Badge>}
        </div>
        <p className="text-xs text-ink-soft">{fmtMonth(r.payment_month || r.due_date)} · due {fmtDate(r.due_date)}</p>
      </Link>
      <div className="flex shrink-0 items-center gap-0.5">
        <span className="mr-1 text-sm font-semibold tabular">{money(left)}</span>
        {phone && (
          <a href={`https://wa.me/${waNumber(phone)}?text=${encodeURIComponent(msg)}`} target="_blank" rel="noopener noreferrer" title="Send WhatsApp reminder" className="rounded-md p-1.5 text-emerald-600 hover:bg-white">
            <MessageSquare className="h-4 w-4" />
          </a>
        )}
        {phone && (
          <a href={`tel:${phone}`} title="Call" className="hidden rounded-md p-1.5 text-ink-soft hover:bg-white sm:inline-flex">
            <Phone className="h-4 w-4" />
          </a>
        )}
        <button onClick={onMarkPaid} title="Mark paid" className="rounded-md p-1.5 text-emerald-600 hover:bg-white">
          <CheckCircle2 className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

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
  if (data.overdue.length) {
    items.push({
      key: 'overdue',
      icon: <CalendarClock className="h-4 w-4 text-red-500" />,
      to: '/accounts?tab=receivables',
      text: <><span className="font-medium">Remind clients</span> — {data.overdue.length} overdue payment{data.overdue.length === 1 ? '' : 's'} ({money(data.overdue.reduce((s, r) => s + r.amount - (r.amount_paid || 0), 0))})</>,
      badge: <Badge tone="red">Overdue</Badge>,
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
