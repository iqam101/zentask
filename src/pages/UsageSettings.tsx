import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { api } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { ask, Badge, Button, Card, Field, Input, Spinner, cx, useAction } from '@/components/ui';

interface Day { date: string; rowsWritten: number; rowsRead: number; requests: number; appRequests: number; neurons: number }
interface Usage {
  connected: true;
  checkedAt: string;
  resetsAt: string;
  limits: { rowsWritten: number; rowsRead: number; requests: number; neurons: number; storage: number };
  today: Day & { storage: number };
  days: Day[];
  parts: { part: string; rowsWritten: number; rowsRead: number; queries: number }[];
}

const n = (v: number) => Math.round(v).toLocaleString('en-US');
const size = (b: number) => (b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(2)} GB` : b >= 1024 ** 2 ? `${(b / 1024 ** 2).toFixed(1)} MB` : `${Math.round(b / 1024)} KB`);
const pct = (v: number, max: number) => (v / max) * 100;
const pctText = (p: number) => (p === 0 ? '0%' : p < 0.1 ? '<0.1%' : p < 10 ? `${p.toFixed(1)}%` : `${Math.round(p)}%`);
const barTone = (p: number) => (p >= 80 ? 'bg-red-500' : p >= 60 ? 'bg-amber-500' : 'bg-emerald-500');

const Bar = ({ p }: { p: number }) => (
  <div className="h-2 overflow-hidden rounded-full bg-[#eee9f1]"><div className={cx('h-full rounded-full', barTone(p))} style={{ width: `${Math.min(100, p ? Math.max(p, 1) : 0)}%` }} /></div>
);

function Meter({ label, used, max, hint, show = n }: { label: string; used: number; max: number; hint?: string; show?: (v: number) => string }) {
  const p = pct(used, max);
  return (
    <div>
      <div className="mb-1.5 flex justify-between text-sm font-medium"><span>{label}</span><span className="tabular">{pctText(p)}</span></div>
      <Bar p={p} />
      <div className="mt-1 text-xs text-ink-faint">{show(used)} of {show(max)}{hint ? ` · ${hint}` : ''}</div>
    </div>
  );
}

function TokenForm({ onSaved, connected }: { onSaved: () => void; connected?: boolean }) {
  const [token, setToken] = useState('');
  const { busy, run } = useAction();
  const save = () =>
    run(async () => {
      await api('/usage/token', { method: 'PUT', body: { token } });
      setToken('');
      onSaved();
    }, 'Connected to Cloudflare');
  return (
    <div className="space-y-3 text-sm">
      <ol className="list-decimal space-y-1 pl-5 text-ink-soft">
        <li>Sign in to the Cloudflare account that runs Zen Task, open <a className="text-brand-700 underline" href="https://dash.cloudflare.com/profile/api-tokens" target="_blank" rel="noreferrer">API Tokens</a> and click <b>Create Token</b>, then <b>Create Custom Token</b>.</li>
        <li>Permissions: <b>Account</b>, <b>Account Analytics</b>, <b>Read</b>. This token can only read usage numbers.</li>
        <li>Account Resources: <b>Include</b>, then that account. Create the token, copy it and paste it here.</li>
      </ol>
      <div className="flex flex-wrap items-end gap-2">
        <Field label="API token" className="min-w-[220px] flex-1"><Input type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} /></Field>
        <Button loading={busy} disabled={!token.trim()} onClick={save}>Save and test</Button>
        {connected && (
          <Button variant="danger" onClick={async () => (await ask('Remove the saved Cloudflare token?')) && run(async () => { await api('/usage/token', { method: 'DELETE' }); onSaved(); }, 'Token removed')}>Remove</Button>
        )}
      </div>
    </div>
  );
}

export default function UsageSettings() {
  const { data, error, loading, reload } = useApi<Usage | { connected: false }>('/usage');
  if (error)
    return (
      <Card className="max-w-3xl space-y-4 p-4 md:p-5">
        <p role="alert" className="text-sm text-red-600">{error}</p>
        <Button variant="secondary" onClick={reload}>Try again</Button>
        <TokenForm connected onSaved={reload} />
      </Card>
    );
  if (!data) return <Spinner />;
  if (!data.connected)
    return (
      <Card className="max-w-3xl p-4 md:p-5">
        <div className="mb-3 flex items-center gap-2 font-semibold">Cloudflare usage <Badge>Not connected</Badge></div>
        <p className="mb-3 text-sm text-ink-soft">See how much of Cloudflare's free daily limits Zen Task has used, and which part of it uses the most.</p>
        <TokenForm onSaved={reload} />
      </Card>
    );
  const { limits: L, today: t } = data;
  const left = Math.max(0, new Date(data.resetsAt).getTime() - Date.now());
  const th = 'px-3 py-2 text-xs font-medium text-ink-faint';
  const cell = (v: number, max: number) => <td className="px-3 py-2 text-right tabular">{n(v)}<div className="text-xs text-ink-faint">{v ? pctText(pct(v, max)) : ''}</div></td>;
  return (
    <div className="space-y-4">
      <Card className="p-4 md:p-5">
        <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1">
          <h3 className="flex-1 font-semibold">Cloudflare usage today</h3>
          <span className="text-xs text-ink-faint">Resets in {Math.floor(left / 3600_000)}h {Math.floor(left / 60_000) % 60}m (00:00 UTC) · checked {new Date(data.checkedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span>
          <Button size="sm" variant="secondary" loading={loading} icon={<RefreshCw className="h-3.5 w-3.5" />} onClick={reload}>Refresh</Button>
        </div>
        <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
          <Meter label="Database rows written" used={t.rowsWritten} max={L.rowsWritten} />
          <Meter label="Database rows read" used={t.rowsRead} max={L.rowsRead} />
          <Meter label="App requests" used={t.requests} max={L.requests} hint={t.requests > t.appRequests ? `${n(t.appRequests)} from Zen Task` : 'pages and files are free and not counted'} />
          <Meter label="Workers AI" used={t.neurons} max={L.neurons} show={(v) => `${n(v)} neurons`} hint="Zen Task does not use it" />
          <Meter label="Database size" used={t.storage} max={L.storage} show={size} hint="total, not daily" />
        </div>
      </Card>
      <Card className="overflow-x-auto">
        <h3 className="px-4 pt-4 font-semibold">Where today's database use comes from</h3>
        <table className="mt-2 w-full min-w-[560px] text-sm">
          <thead className="border-b border-[#efecf1] text-left"><tr><th className={th}>Part of Zen Task</th><th className={cx(th, 'w-1/4')}>Share of a daily limit</th><th className={cx(th, 'text-right')}>Rows written</th><th className={cx(th, 'text-right')}>Rows read</th><th className={cx(th, 'text-right')}>Queries</th></tr></thead>
          <tbody className="divide-y divide-[#efecf1]">
            {data.parts.map((p) => (
              <tr key={p.part}>
                <td className="px-3 py-2 font-medium">{p.part}</td>
                <td className="px-3 py-2"><Bar p={Math.max(pct(p.rowsWritten, L.rowsWritten), pct(p.rowsRead, L.rowsRead))} /></td>
                {cell(p.rowsWritten, L.rowsWritten)}{cell(p.rowsRead, L.rowsRead)}
                <td className="px-3 py-2 text-right tabular">{n(p.queries)}</td>
              </tr>
            ))}
            {!data.parts.length && <tr><td colSpan={5} className="px-3 py-4 text-ink-faint">No database use yet today.</td></tr>}
          </tbody>
        </table>
      </Card>
      <Card className="p-4">
        <details>
          <summary className="cursor-pointer text-sm font-medium">Last 7 days</summary>
          <div className="overflow-x-auto"><table className="mt-2 w-full min-w-[480px] text-sm">
            <thead className="text-left"><tr><th className={th}>Day (UTC)</th>{['Rows written', 'Rows read', 'Requests'].map((h) => <th key={h} className={cx(th, 'text-right')}>{h}</th>)}</tr></thead>
            <tbody>{data.days.map((d) => <tr key={d.date}><td className="px-3 py-1.5">{fmtDate(d.date)}</td>{[d.rowsWritten, d.rowsRead, d.requests].map((v, i) => <td key={i} className="px-3 py-1.5 text-right tabular">{n(v)}</td>)}</tr>)}</tbody>
          </table></div>
        </details>
        <details className="mt-3"><summary className="cursor-pointer text-sm font-medium">Change the Cloudflare token</summary><div className="mt-3"><TokenForm connected onSaved={reload} /></div></details>
      </Card>
    </div>
  );
}
