import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ExternalLink } from 'lucide-react';
import { api } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { SheetList, type Row } from '@/components/SheetList';
import { ask, Badge, Button, Card, PageHeader, SectionTitle, Spinner, Stat, Tabs, useAction, useToast } from '@/components/ui';

type Tab = 'overview' | 'fixes' | 'keywords' | 'blogs';
interface Line { keys?: string[]; clicks: number; impressions: number; ctr: number; position: number }
interface Stats {
  connected: boolean; at?: string;
  search?: { error?: string; total?: Line; queries?: Line[]; pages?: Line[] };
  visits?: { error?: string; property?: string; channels?: { name: string; sessions: number; users: number }[] };
}
const RESULT: Record<string, [string, 'ok' | 'err']> = {
  connected: ['Google stats are connected', 'ok'], cancelled: ['Sign-in was cancelled', 'err'], failed: ['Google did not finish the sign-in. Try again.', 'err'],
  permission: ['Tick both boxes on the Google screen, then try again', 'err'], keys: ['The Google keys are missing in Cloudflare', 'err'],
};
const num = (n: number) => n.toLocaleString('en-US');

export default function Seo() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'overview';
  const toast = useToast();
  const result = params.get('result');
  useEffect(() => {
    if (!result) return;
    if (RESULT[result]) toast(...RESULT[result]);
    setParams({}, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);
  return (
    <div>
      <PageHeader title="SEO" subtitle="How zenthoz.com does on Google, and what to fix" />
      <Tabs<Tab> full className="mb-4" value={tab} onChange={(t) => setParams({ tab: t }, { replace: true })} tabs={[{ value: 'overview', label: 'Overview' }, { value: 'fixes', label: 'To fix' }, { value: 'keywords', label: 'Keywords' }, { value: 'blogs', label: 'Blogs' }]} />
      {tab === 'overview' && <Overview />}
      {tab === 'fixes' && <SheetList tab="SEO fixes" badges={['Priority', 'Status']} empty="Nothing to fix" />}
      {tab === 'keywords' && <SheetList tab="Keywords" badges={['Priority']} empty="No keywords yet" />}
      {tab === 'blogs' && <SheetList tab="Blogs" badges={['Status']} empty="No blogs planned yet" />}
    </div>
  );
}

function Overview() {
  const scores = useApi<Row[]>('/marketing/sheet/Scores');
  const { data: g, error, reload } = useApi<Stats>('/marketing/stats');
  const { busy, run } = useAction();
  const last = scores.data?.at(-1);
  const before = scores.data?.at(-2);
  return (
    <div className="space-y-5">
      <section>
        <SectionTitle>Lighthouse, phones{last && <span className="ml-2 font-normal text-ink-soft">checked {last['Date']}</span>}</SectionTitle>
        {scores.error ? <Card className="p-4 text-sm text-red-600">{scores.error}</Card> : !scores.data ? <Spinner /> : !last ? <Card className="p-4 text-sm text-ink-soft">No scores yet.</Card> : (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {['Speed', 'SEO', 'Accessibility', 'Best practices'].map((k) => <Stat key={k} label={k} value={`${last[k]}/100`} tone={+last[k] >= 90 ? 'pos' : +last[k] < 50 ? 'neg' : 'brand'} sub={before ? `${before[k]} last time` : undefined} />)}
            </div>
            {last['Notes'] && <p className="mt-2 text-sm text-ink-soft">{last['Notes']}</p>}
          </>
        )}
      </section>
      <section>
        <SectionTitle action={g?.connected ? <Button size="sm" variant="ghost" onClick={async () => (await ask('Disconnect Google stats?')) && run(async () => { await api('/marketing/google', { method: 'DELETE' }); reload(); }, 'Disconnected')}>Disconnect</Button> : undefined}>Google Search and Analytics, last 28 days</SectionTitle>
        {error ? <Card className="p-4 text-sm"><p className="mb-3 text-red-600">{error}</p><a className="font-medium text-brand-700 underline" href="/api/marketing/google/connect">Connect again</a></Card> : !g ? <Spinner /> : !g.connected ? (
          <Card className="space-y-3 p-4 text-sm md:p-5">
            <p>Shows what people type to find zenthoz.com and where visitors come from. Zen Task can only read these numbers.</p>
            <Button onClick={() => { window.location.href = '/api/marketing/google/connect'; }}>Connect Google stats</Button>
          </Card>
        ) : (
          <div className="space-y-3">
            {g.search?.error ? <Card className="p-4 text-sm"><Badge tone="red">Search</Badge> {g.search.error}</Card> : g.search?.total && (
              <>
                <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                  <Stat label="Clicks" value={num(g.search.total.clicks)} /><Stat label="Times shown" value={num(g.search.total.impressions)} />
                  <Stat label="Click rate" value={`${(g.search.total.ctr * 100).toFixed(1)}%`} /><Stat label="Average position" value={g.search.total.position ? g.search.total.position.toFixed(1) : 'None'} />
                </div>
                <div className="grid gap-3 lg:grid-cols-2"><Lines title="What people typed" rows={g.search.queries ?? []} /><Lines title="Pages they saw" rows={g.search.pages ?? []} /></div>
              </>
            )}
            {g.visits?.error ? <Card className="p-4 text-sm"><Badge tone="red">Analytics</Badge> {g.visits.error}</Card> : g.visits?.channels && (
              <Card className="p-4"><h3 className="mb-2 font-semibold">Where visitors came from</h3>{!g.visits.channels.length && <p className="text-sm text-ink-soft">No visits recorded.</p>}<ul className="divide-y divide-[#eee9f1] text-sm">{g.visits.channels.map((x) => <li key={x.name} className="flex justify-between py-2"><span>{x.name}</span><span>{num(x.sessions)} visits</span></li>)}</ul></Card>
            )}
          </div>
        )}
        {busy && <Spinner />}
      </section>
      <div className="flex flex-wrap gap-4 text-sm">
        {[['PageSpeed test', 'https://pagespeed.web.dev/analysis?url=https%3A%2F%2Fwww.zenthoz.com%2F'], ['Search Console', 'https://search.google.com/search-console'], ['Google Analytics', 'https://analytics.google.com/'], ['Google Business Profile', 'https://business.google.com/']].map(([n, u]) => <a key={n} href={u} target="_blank" rel="noreferrer" className="hit inline-flex items-center gap-1 font-medium text-brand-700">{n} <ExternalLink className="h-3.5 w-3.5" /></a>)}
      </div>
    </div>
  );
}

const Lines = ({ title, rows }: { title: string; rows: Line[] }) => (
  <Card className="min-w-0 p-4">
    <h3 className="mb-2 font-semibold">{title}</h3>
    {!rows.length && <p className="text-sm text-ink-soft">Nothing yet.</p>}
    <ul className="divide-y divide-[#eee9f1] text-sm">{rows.map((r) => <li key={r.keys?.[0]} className="flex justify-between gap-3 py-2"><span className="min-w-0 truncate" title={r.keys?.[0]}>{r.keys?.[0]}</span><span className="shrink-0 text-ink-soft">{num(r.clicks)} clicks, shown {num(r.impressions)}</span></li>)}</ul>
  </Card>
);
