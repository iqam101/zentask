import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarDays, ExternalLink, FolderOpen, List, Maximize2, MessageCircle, Play, RefreshCw, Table2, X } from 'lucide-react';
import { api } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { SheetList } from '@/components/SheetList';
import { PostCalendar } from '@/components/PostCalendar';
import { PostViewer } from '@/components/PostViewer';
import { RejectDialog, type Rejecting } from '@/components/RejectDialog';
import { ask, Badge, Button, Card, cx, Empty, Field, Input, PageHeader, SectionTitle, Spinner, Tabs, useAction, useToast, type Tone } from '@/components/ui';

export interface MarketingStatus { sheet?: string; page?: string; folder?: string; meta: { page: string; instagram: string | null } | null; stats: boolean }
interface Post { id: string; kind: string; title: string; caption: string; media: string; platforms: string; post_at: string; status: string; approved_by: string | null; error: string | null; updated_at: string }
type Tab = 'posts' | 'ads' | 'replies' | 'research' | 'connect';

const KIND: Record<string, string> = { image: 'Image', motion: 'Motion', video: 'Video' };
const STATUS: Record<string, [string, Tone]> = { waiting: ['Waiting for you', 'amber'], approved: ['Approved', 'blue'], posting: ['Going out now', 'brand'], posted: ['Posted', 'green'], failed: ['Failed', 'red'], missed: ['Missed', 'red'], rejected: ['Rejected', 'gray'], meta: ['Scheduled in Meta', 'green'] };
interface Feedback { id: number; ref: string; title: string; kind: string; tags: string; reason: string; by_name: string; created_at: string }
const why = (f: Feedback) => [f.tags, f.reason].filter(Boolean).join('. ');
const at = (iso: string, timeZone: string) => new Date(iso).toLocaleString('en-GB', { timeZone, weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
const sheetUrl = (id: string) => `https://docs.google.com/spreadsheets/d/${id}/edit`;
const LINK = 'inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#e6e1e9] bg-white px-3 text-sm font-medium hover:bg-brand-50';

export default function Ads() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'posts';
  const { data: s, error, reload } = useApi<MarketingStatus>('/marketing/status');
  return (
    <div>
      <PageHeader title="Ads" subtitle="Posts and ads for Zenthoz" />
      <div className="mb-4 flex flex-wrap gap-2">
        {s?.page && <a className={LINK} href={s.page} target="_blank" rel="noreferrer"><ExternalLink className="h-4 w-4 text-brand-600" /> Live page</a>}
        {s?.sheet && <a className={LINK} href={sheetUrl(s.sheet)} target="_blank" rel="noreferrer"><Table2 className="h-4 w-4 text-brand-600" /> Planner sheet</a>}
        {s?.folder && <a className={LINK} href={s.folder} target="_blank" rel="noreferrer"><FolderOpen className="h-4 w-4 text-brand-600" /> Ready to post</a>}
        <a className={LINK} href="https://wa.me/13073012270" target="_blank" rel="noreferrer"><MessageCircle className="h-4 w-4 text-emerald-600" /> WhatsApp link</a>
      </div>
      <Tabs<Tab> full className="mb-4" value={tab} onChange={(t) => setParams({ tab: t }, { replace: true })} tabs={[{ value: 'posts', label: 'Posts' }, { value: 'ads', label: 'Paid ads' }, { value: 'replies', label: 'Replies' }, { value: 'research', label: 'Research' }, { value: 'connect', label: 'Connections' }]} />
      {error && <p role="alert" className="mb-3 text-sm text-red-600">{error}</p>}
      {tab === 'posts' && <Posts connected={!!s?.meta} known={!!s} />}
      {tab === 'ads' && <><p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">Zen Task can't start paid ads or spend money. You set these up and pay for them in Meta Ads Manager.</p><PaidAds /></>}
      {tab === 'replies' && <SheetList tab="Replies" badges={['When']} empty="No replies yet" />}
      {tab === 'research' && <SheetList tab="Research" badges={['Date']} empty="No research notes yet" />}
      {tab === 'connect' && s && <Connections s={s} reload={reload} />}
    </div>
  );
}

function PaidAds() {
  const { data, reload } = useApi<Feedback[]>('/marketing/feedback');
  const [rejecting, setRejecting] = useState<Rejecting | null>(null);
  return (
    <>
      <SheetList tab="Paid ads" badges={['For', 'Status']} empty="No paid ads planned yet" actions={(r, title) => {
        const media = /\/d\/([\w-]+)/.exec(r['Media file'] ?? '')?.[1];
        if (!media) return null;
        const f = data?.find((x) => x.kind === 'ad' && x.ref === title);
        return f ? <p className="mt-2 rounded-lg bg-gray-100 px-3 py-2 text-sm"><b>You rejected this.</b> {why(f)}</p> : <div className="mt-2"><Button size="sm" variant="secondary" onClick={() => setRejecting({ ad: title, media, title })}>Reject</Button></div>;
      }} />
      <RejectDialog item={rejecting} onClose={() => setRejecting(null)} onDone={reload} />
    </>
  );
}

type Show = 'yes' | 'no' | null;
const isApproved = (p: Post) => p.status !== 'waiting' && p.status !== 'rejected';

function Posts({ connected, known }: { connected: boolean; known: boolean }) {
  const { data, error, loading, reload } = useApi<Post[]>('/marketing/posts');
  const { data: notes, reload: reloadNotes } = useApi<Feedback[]>('/marketing/feedback');
  const [params, setParams] = useSearchParams();
  const calendar = params.get('view') === 'calendar';
  const show = (['yes', 'no'].includes(params.get('approved') ?? '') ? params.get('approved') : null) as Show;
  const go = (cal: boolean, only: Show) => setParams({ tab: 'posts', ...(cal && { view: 'calendar' }), ...(only && { approved: only }) }, { replace: true });
  const [rejecting, setRejecting] = useState<Rejecting | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const { busy, run } = useAction();
  const toast = useToast();
  if (loading && !data) return <Spinner />;
  if (error) return <Card className="p-5 text-sm"><p role="alert" className="mb-3 text-red-600">{error}</p><Button variant="secondary" onClick={reload}>Try again</Button></Card>;
  const posts = data ?? [];
  const nowIso = new Date().toISOString();
  const waiting = posts.filter((p) => p.status === 'waiting' && p.post_at > nowIso);
  const next = posts.filter((p) => ['waiting', 'approved', 'posting'].includes(p.status) || (p.status === 'meta' && p.post_at > nowIso));
  const turnedDown = posts.filter((p) => p.status === 'rejected');
  const done = posts.filter((p) => !next.includes(p) && p.status !== 'rejected' && p.post_at > new Date(Date.now() - 14 * 86400000).toISOString()).reverse();
  const listed = [...next, ...turnedDown, ...done];
  const fits = (p: Post) => !show || isApproved(p) === (show === 'yes');
  const sections = ([['Coming up', next], ['Rejected', turnedDown], ['Last two weeks', done]] as [string, Post[]][]).map(([title, list]) => [title, list.filter(fits)] as const).filter(([, list]) => list.length);
  const card = (p: Post) => <PostCard key={p.id} p={p} busy={busy} run={run} reload={reload} note={notes?.find((f) => f.ref === p.id)} view={() => setViewing(p.id)} approve={() => approve([p])} reject={() => setRejecting({ post: p.id, title: p.title })} />;
  const sync = () => run(async () => {
    const r = await api<{ changed: number; problems: string[] }>('/marketing/sync', { body: {} });
    await reload();
    toast(r.problems.length ? `Not added: ${r.problems.join('; ')}` : r.changed ? 'Posts updated from the sheet' : 'Already up to date', r.problems.length ? 'err' : 'ok');
  });
  const approve = (list: Post[]) => run(async () => { await api('/marketing/posts/approve', { body: { posts: list.map((p) => ({ id: p.id, seen: p.updated_at })) } }).finally(reload); }, list.length > 1 ? `${list.length} posts approved` : 'Post approved');
  const byId = (id: string) => posts.find((p) => p.id === id)!;
  return (
    <div className="space-y-5">
      {known && !connected && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">Facebook and Instagram aren't connected yet, so nothing goes out by itself. You can download the files and post them, or connect Meta under Connections.</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
        <Button disabled={!waiting.length} loading={busy} onClick={async () => (await ask(`Approve ${waiting.length === 1 ? 'this post' : `these ${waiting.length} posts`}? ${connected ? 'They go out on Facebook and Instagram at the times shown, without asking again.' : 'They go out at the times shown only if Meta is connected by then.'}`)) && approve(waiting)}>{waiting.length ? `Approve all ${waiting.length}` : 'Nothing to approve'}</Button>
          <div role="group" aria-label="Filter posts" className="flex flex-wrap gap-2">
            {([['yes', 'Approved'], ['no', 'Not approved']] as const).map(([v, label]) => (
              <button key={v} type="button" aria-pressed={show === v} onClick={() => go(calendar, show === v ? null : v)} className={cx('inline-flex min-h-[44px] items-center gap-2 rounded-lg border px-3 text-sm font-medium transition-colors', show === v ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-[#e6e1e9] bg-white hover:bg-brand-50')}>
                {label} <span className={cx('rounded-full px-1.5 text-xs', show === v ? 'bg-brand-600 text-white' : 'bg-gray-100 text-ink-soft')}>{listed.filter((p) => isApproved(p) === (v === 'yes')).length}</span>{show === v && <X className="h-4 w-4" />}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => go(!calendar, show)}>{calendar ? <><List className="h-4 w-4" /> List</> : <><CalendarDays className="h-4 w-4" /> Calendar</>}</Button>
        <Button variant="secondary" loading={busy} onClick={sync}><RefreshCw className="h-4 w-4" /> Get latest from sheet</Button>
        </div>
      </div>
      {!posts.length && <Card><Empty title="No posts yet">New posts come from the planner sheet.</Empty></Card>}
      {calendar && !!posts.length && <PostCalendar posts={posts.filter(fits)} card={(id) => { const p = posts.find((x) => x.id === id); return p && card(p); }} />}
      {!calendar && !!listed.length && !sections.length && <Card><Empty title={show === 'yes' ? 'No approved posts' : 'No posts left to approve'}><Button variant="secondary" onClick={() => go(false, null)}>Show all posts</Button></Empty></Card>}
      {!calendar && sections.map(([title, list]) => <section key={title}><SectionTitle>{title}</SectionTitle><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{list.map(card)}</div></section>)}
      <PostViewer
        posts={listed.filter((p) => fits(p) || p.id === viewing)} id={viewing} onMove={setViewing} onClose={() => setViewing(null)}
        info={(id) => { const p = byId(id); const [label, tone] = STATUS[p.status] ?? [p.status, 'gray' as Tone]; return <><div className="flex flex-wrap gap-1"><Badge>{KIND[p.kind] ?? p.kind}</Badge><Badge tone={tone}>{label}</Badge></div><p className="text-sm text-ink-soft">{at(p.post_at, 'America/New_York')} New York<br />{at(p.post_at, 'Asia/Colombo')} Sri Lanka</p></>; }}
        actions={(id) => { const p = byId(id); return <>
          {['waiting', 'approved', 'missed'].includes(p.status) && <Button variant="secondary" onClick={() => { setViewing(null); setRejecting({ post: p.id, title: p.title }); }}>Reject</Button>}
          {p.status === 'waiting' && <Button loading={busy} disabled={Date.parse(p.post_at) < Date.now()} onClick={() => approve([p])}>Approve</Button>}
        </>; }}
      />
      <RejectDialog item={rejecting} onClose={() => setRejecting(null)} onDone={() => { reload(); reloadNotes(); }} />
    </div>
  );
}

function PostCard({ p, busy, run, reload, note, view, approve, reject }: { p: Post; busy: boolean; run: ReturnType<typeof useAction>['run']; reload: () => void; note?: Feedback; view: () => void; approve: () => void; reject: () => void }) {
  const [all, setAll] = useState(false);
  const [label, tone] = STATUS[p.status] ?? [p.status, 'gray' as Tone];
  const src = `/api/drive/files/${p.media}`;
  const post = (what: string, ok: string) => run(async () => { await api(`/marketing/posts/${encodeURIComponent(p.id)}/${what}`, { body: {} }).finally(reload); }, ok);
  return (
    <Card className="flex flex-col overflow-hidden">
      <button type="button" onClick={view} aria-label={`${p.kind === 'image' ? 'View' : 'Play'} ${p.title}`} className="group relative flex h-72 w-full items-center justify-center bg-[#17112b]">
        {p.kind === 'image' ? <img src={`${src}/view`} alt="" loading="lazy" className="h-full w-full object-contain" /> : <img src={`${src}/thumb`} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.display = 'none'; }} className="h-full w-full object-contain" />}
        {p.kind === 'image'
          ? <span className="absolute bottom-2 right-2 rounded-full bg-black/60 p-2.5 text-white transition-transform group-hover:scale-110"><Maximize2 className="h-4 w-4" /></span>
          : <span className="absolute rounded-full bg-black/60 p-4 text-white transition-transform group-hover:scale-110"><Play className="h-7 w-7 fill-current" /></span>}
      </button>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex flex-wrap items-center gap-1"><Badge>{KIND[p.kind] ?? p.kind}</Badge><Badge tone={tone}>{label}</Badge></div>
        <h3 className="font-semibold">{p.title}</h3>
        <p className="text-sm text-ink-soft">{at(p.post_at, 'America/New_York')} New York<br />{at(p.post_at, 'Asia/Colombo')} Sri Lanka</p>
        <p className={all ? 'whitespace-pre-line text-sm' : 'line-clamp-3 whitespace-pre-line text-sm'}>{p.caption}</p>
        <button className="hit self-start text-sm font-medium text-brand-700" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show less' : 'Full caption'}</button>
        {p.status === 'rejected' && note && <p className="rounded-lg bg-gray-100 px-3 py-2 text-sm"><b>Why:</b> {why(note)}</p>}
        {p.status === 'waiting' && note && <p className="rounded-lg bg-brand-50 px-3 py-2 text-sm"><b>Your last note:</b> {why(note)}</p>}
        {p.error && <p className="text-sm text-red-600">{p.error}</p>}
        <div className="mt-auto flex flex-wrap gap-2 pt-2">
          {p.status === 'waiting' && <Button size="sm" loading={busy} disabled={Date.parse(p.post_at) < Date.now()} onClick={approve}>Approve</Button>}
          {(p.status === 'waiting' || p.status === 'approved' || p.status === 'missed') && <Button size="sm" variant="secondary" onClick={reject}>Reject</Button>}
          {p.status === 'rejected' && <Button size="sm" variant="secondary" loading={busy} onClick={() => post('unreject', 'Back to waiting')}>Undo</Button>}
          {p.status === 'approved' && <Button size="sm" variant="secondary" loading={busy} onClick={() => post('unapprove', 'Taken back')}>Take back</Button>}
          {(p.status === 'failed' || p.status === 'missed') && <Button size="sm" loading={busy} onClick={async () => (await ask('Post this now? It goes out within 15 minutes. Check Facebook and Instagram first, so it is not posted twice.')) && post('retry', 'It goes out within 15 minutes')}>Post now</Button>}
          <a className="hit inline-flex items-center px-2 text-sm font-medium text-brand-700" href={`${src}/download`}>Download</a>
          <button className="hit px-2 text-sm font-medium text-brand-700" onClick={() => run(() => navigator.clipboard.writeText(p.caption), 'Caption copied')}>Copy caption</button>
        </div>
      </div>
    </Card>
  );
}

function Connections({ s, reload }: { s: MarketingStatus; reload: () => void }) {
  const [sheet, setSheet] = useState(s.sheet ? sheetUrl(s.sheet) : '');
  const [page, setPage] = useState(s.page ?? '');
  const [folder, setFolder] = useState(s.folder ?? '');
  const [token, setToken] = useState('');
  const [choose, setChoose] = useState<{ id: string; name: string; instagram: string | null }[]>([]);
  const { busy, run } = useAction();
  const connect = (id?: string) => run(async () => {
    const r = await api<{ choose?: typeof choose }>('/marketing/meta', { method: 'PUT', body: { token, page: id } });
    if (r.choose) return setChoose(r.choose);
    setToken(''); setChoose([]); reload();
  });
  return (
    <div className="max-w-3xl space-y-4">
      <Card className="space-y-3 p-4 md:p-5">
        <h2 className="flex items-center gap-2 font-semibold">Facebook and Instagram <Badge tone={s.meta ? 'green' : 'gray'}>{s.meta ? 'Connected' : 'Not connected'}</Badge></h2>
        {s.meta && <p className="text-sm">Page: <b>{s.meta.page}</b>. Instagram: <b>{s.meta.instagram ? `@${s.meta.instagram}` : 'not linked to this page'}</b></p>}
        <ol className="list-decimal space-y-1 pl-5 text-sm text-ink-soft">
          <li>Instagram must be a professional account and linked to the Zenthoz Facebook page.</li>
          <li>Open <a className="text-brand-700 underline" href="https://developers.facebook.com/apps" target="_blank" rel="noreferrer">Meta for Developers</a> and create a Business app for Zenthoz.</li>
          <li>In <a className="text-brand-700 underline" href="https://business.facebook.com/settings/system-users" target="_blank" rel="noreferrer">Business settings, System users</a>, add a system user and give it the page, the Instagram account and the app.</li>
          <li>Generate a token with these permissions only: pages_show_list, pages_read_engagement, pages_manage_posts, instagram_basic, instagram_content_publish and business_management. Don't add ads_management.</li>
          <li>Paste the token here. It is stored encrypted and can't be read back.</li>
        </ol>
        <div className="flex flex-wrap items-end gap-2">
          <Field label={s.meta ? 'Replace the token' : 'Access token'} className="min-w-[220px] flex-1"><Input type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} /></Field>
          <Button loading={busy} disabled={!token.trim()} onClick={() => connect()}>Connect</Button>
          {s.meta && <Button variant="danger" onClick={async () => (await ask('Disconnect Facebook and Instagram? Approved posts will not go out.')) && run(async () => { await api('/marketing/meta', { method: 'DELETE' }); reload(); }, 'Disconnected')}>Disconnect</Button>}
        </div>
        {!!choose.length && <div className="space-y-2"><p className="text-sm font-medium">Which page is Zenthoz?</p>{choose.map((p) => <Button key={p.id} variant="secondary" loading={busy} onClick={() => connect(p.id)}>{p.name}{p.instagram ? ` (@${p.instagram})` : ''}</Button>)}</div>}
      </Card>
      <Card className="space-y-3 p-4 md:p-5">
        <h2 className="font-semibold">Google links</h2>
        <Field label="Planner sheet"><Input value={sheet} onChange={(e) => setSheet(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…" /></Field>
        <Field label="Live page (Apps Script)"><Input value={page} onChange={(e) => setPage(e.target.value)} placeholder="https://script.google.com/macros/s/…/exec" /></Field>
        <Field label="Ready to post folder"><Input value={folder} onChange={(e) => setFolder(e.target.value)} placeholder="https://drive.google.com/drive/folders/…" /></Field>
        <Button loading={busy} disabled={!sheet.trim()} onClick={() => run(async () => { await api('/marketing/config', { method: 'PUT', body: { sheet: sheet.trim(), page: page.trim(), folder: folder.trim() } }); reload(); }, 'Links saved')}>Save links</Button>
      </Card>
    </div>
  );
}
