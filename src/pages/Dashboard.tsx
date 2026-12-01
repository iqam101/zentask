import { Link } from 'react-router-dom';
import { AlertTriangle, CalendarClock, CheckCircle2, CircleDollarSign, Megaphone, Receipt } from 'lucide-react';
import { useApi } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { clientLabel, daysUntil, fmtDate, fmtMonth, money } from '@/lib/format';
import { Badge, Card, Empty, PageHeader, SectionTitle, Spinner, Stat, StatusBadge, cx, useAction } from '@/components/ui';

interface DueRow {
  id: string;
  amount: number;
  amount_paid: number;
  due_date: string;
  payment_month: string | null;
  status: string;
  contract_type: string;
  client_id: string;
  client_name: string;
  business_name: string | null;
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
}

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};

export default function Dashboard() {
  const { user } = useAuth();
  const { data, loading, reload } = useApi<DashboardData>('/dashboard');
  const { run } = useAction();

  if (loading && !data) return <Spinner />;
  if (!data) return <Empty title="Couldn't load the dashboard" />;

  const active = data.clients.filter((c) => c.client_status === 'active').reduce((s, c) => s + c.n, 0);
  const recurring = data.clients.filter((c) => c.client_status === 'active' && c.client_type === 'recurring').reduce((s, c) => s + c.n, 0);

  const completeTask = (id: string) => run(async () => {
    await api(`/t/tasks/${id}`, { method: 'PATCH', body: { is_completed: 1, completed_at: new Date().toISOString() } });
    reload();
  }, 'Task done');

  return (
    <div>
      <PageHeader
        title={`${greeting()}, ${user?.name}`}
        subtitle={new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Cash balance" value={money(data.ledger.balance)} tone="brand" sub={<Link to="/accounts?tab=ledger" className="hover:underline">Open ledger →</Link>} />
        <Stat label="This month in / out" value={<span><span className="text-emerald-700">{money(data.ledger.income)}</span></span>} sub={<span className="text-red-600">− {money(data.ledger.expense)}</span>} />
        <Stat label="Unpaid invoices" value={money(data.outstanding.amount)} tone={data.outstanding.amount > 0 ? 'neg' : undefined} sub={`${data.outstanding.n} open`} />
        <Stat label="Active clients" value={active} sub={`${recurring} recurring · ${active - recurring} one-time`} />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <SectionTitle action={<Link to="/accounts?tab=receivables" className="text-xs font-medium text-brand-700 hover:underline">All receivables</Link>}>
            <span className="inline-flex items-center gap-1.5"><AlertTriangle className="h-4 w-4 text-red-500" /> Overdue & part-paid</span>
          </SectionTitle>
          {data.overdue.length === 0 ? (
            <p className="py-4 text-sm text-ink-soft">Nothing overdue. 🎉</p>
          ) : (
            <DueList rows={data.overdue} />
          )}
        </Card>

        <Card className="p-4">
          <SectionTitle>
            <span className="inline-flex items-center gap-1.5"><CalendarClock className="h-4 w-4 text-brand-600" /> Due in the next 14 days</span>
          </SectionTitle>
          {data.upcoming.length === 0 ? <p className="py-4 text-sm text-ink-soft">No payments due soon.</p> : <DueList rows={data.upcoming} />}
          <p className="mt-2 text-xs text-ink-faint">This month: {money(data.month_dues.amount)} still to collect across {data.month_dues.n} billing periods.</p>
        </Card>

        <Card className="p-4">
          <SectionTitle action={<Link to="/tasks" className="text-xs font-medium text-brand-700 hover:underline">All tasks</Link>}>
            <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="h-4 w-4 text-emerald-600" /> Tasks this week</span>
          </SectionTitle>
          {data.tasks.length === 0 ? (
            <p className="py-4 text-sm text-ink-soft">No open tasks due this week.</p>
          ) : (
            <ul className="divide-y divide-[#f3eef5]">
              {data.tasks.map((t) => {
                const d = t.due_date ? daysUntil(t.due_date) : null;
                return (
                  <li key={t.id} className="flex items-center gap-3 py-2">
                    <button onClick={() => completeTask(t.id)} className="h-5 w-5 shrink-0 rounded-md border-2 border-brand-300 hover:border-brand-600 hover:bg-brand-50" aria-label="Mark done" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm text-ink">{t.title}</div>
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
          <SectionTitle>
            <span className="inline-flex items-center gap-1.5"><CircleDollarSign className="h-4 w-4 text-emerald-600" /> Recently received</span>
          </SectionTitle>
          {data.received.length === 0 ? (
            <p className="py-4 text-sm text-ink-soft">No invoice payments recorded yet.</p>
          ) : (
            <ul className="divide-y divide-[#f3eef5]">
              {data.received.map((r) => (
                <li key={r.id} className="flex items-center gap-3 py-2">
                  <Receipt className="h-4 w-4 shrink-0 text-ink-faint" />
                  <Link to={`/accounts/invoices/${r.invoice_id}`} className="min-w-0 flex-1">
                    <div className="truncate text-sm text-ink">{clientLabel(r)}</div>
                    <div className="text-xs text-ink-faint">{r.invoice_number} · {fmtDate(r.paid_date)}</div>
                  </Link>
                  <span className="text-sm font-medium tabular text-emerald-700">{money(r.amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {data.posts.length > 0 && (
          <Card className="p-4 lg:col-span-2">
            <SectionTitle>
              <span className="inline-flex items-center gap-1.5"><Megaphone className="h-4 w-4 text-brand-600" /> Client posts this week</span>
            </SectionTitle>
            <div className="flex flex-wrap gap-2">
              {data.posts.map((p) => (
                <Link key={p.id} to={`/clients/${p.client_id}`} className="rounded-lg border border-[#ece6f0] px-3 py-2 text-sm hover:bg-brand-50">
                  <span className="font-medium">{fmtDate(p.post_date, 'day')}</span> · {clientLabel(p)}
                  {p.note && <span className="text-ink-faint"> — {p.note}</span>}
                </Link>
              ))}
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}

function DueList({ rows }: { rows: DueRow[] }) {
  return (
    <ul className="divide-y divide-[#f3eef5]">
      {rows.map((r) => (
        <li key={r.id}>
          <Link to={`/clients/${r.client_id}?tab=payments`} className="flex items-center gap-3 py-2 hover:bg-[#fcfbfd]">
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium text-ink">{clientLabel(r)}</div>
              <div className="truncate text-xs text-ink-faint">
                {r.contract_type} · {fmtMonth(r.payment_month || r.due_date)} · due {fmtDate(r.due_date, 'day')}
              </div>
            </div>
            <div className="text-right">
              <div className={cx('text-sm font-medium tabular', r.status === 'overdue' && 'text-red-600')}>{money(r.amount - (r.amount_paid || 0))}</div>
              <StatusBadge status={r.status} />
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}
