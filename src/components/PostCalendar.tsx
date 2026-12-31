import { useMemo, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { usDays } from '@/lib/usDays';
import { Card, cx } from './ui';

export interface CalendarPost { id: string; kind: string; title: string; media: string; post_at: string; status: string }
const DOT: Record<string, string> = { waiting: 'bg-amber-500', approved: 'bg-blue-600', posting: 'bg-brand-600', posted: 'bg-emerald-600', meta: 'bg-emerald-600', failed: 'bg-red-600', missed: 'bg-red-600', rejected: 'bg-gray-400' };
const LEGEND: [string, string][] = [['approved', 'Approved, will post'], ['waiting', 'Waiting for you'], ['posted', 'Posted, or scheduled in Meta'], ['rejected', 'Rejected'], ['failed', 'Failed or missed']];
/** The day and time in Sri Lanka. At 11:00 in New York it is the same date in both places. */
const day = (d: string | number) => new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' });
const time = (d: string) => new Date(d).toLocaleTimeString('en-US', { timeZone: 'Asia/Colombo', hour: 'numeric', minute: '2-digit' });

/** A month of posts: what goes out when, with US days marked. Press a day to see its posts below. */
export function PostCalendar({ posts, card }: { posts: CalendarPost[]; card: (id: string) => ReactNode }) {
  const today = day(Date.now());
  const [month, setMonth] = useState(today.slice(0, 7));
  const [picked, setPicked] = useState(today);
  const [y, m] = month.split('-').map(Number);
  const holidays = useMemo(() => usDays(y), [y]);
  const byDay = useMemo(() => posts.reduce((map, p) => map.set(day(p.post_at), [...(map.get(day(p.post_at)) ?? []), p]), new Map<string, CalendarPost[]>()), [posts]);
  const blanks = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const days = Array.from({ length: new Date(Date.UTC(y, m, 0)).getUTCDate() }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
  const move = (n: number) => {
    const next = new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
    setMonth(next);
    setPicked(next === today.slice(0, 7) ? today : `${next}-01`);
  };
  const chosen = byDay.get(picked) ?? [];
  const arrow = 'hit flex h-11 w-11 items-center justify-center rounded-lg hover:bg-brand-50';
  return (
    <div className="space-y-4">
      <Card className="p-3 md:p-4">
        <div className="mb-2 flex items-center justify-between">
          <button className={arrow} aria-label="Previous month" onClick={() => move(-1)}><ChevronLeft className="h-5 w-5" /></button>
          <h2 className="font-semibold" aria-live="polite">{new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' })}</h2>
          <button className={arrow} aria-label="Next month" onClick={() => move(1)}><ChevronRight className="h-5 w-5" /></button>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center text-xs text-ink-faint">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="py-1">{d}</div>)}</div>
        <div className="grid grid-cols-7 gap-1">
          {Array.from({ length: blanks }, (_, i) => <div key={`b${i}`} />)}
          {days.map((d) => {
            const list = byDay.get(d) ?? [];
            const special = holidays[d];
            return (
              <button key={d} onClick={() => setPicked(d)} aria-pressed={picked === d}
                aria-label={`${Number(d.slice(8))}${special ? `, ${special}` : ''}, ${list.length} ${list.length === 1 ? 'post' : 'posts'}`}
                className={cx('flex min-h-[56px] min-w-0 flex-col items-stretch gap-1 rounded-lg border p-1 text-left md:min-h-[104px] md:p-1.5', picked === d ? 'border-brand-600 bg-brand-50' : 'border-[#eee9f1] bg-white hover:bg-brand-50')}>
                <span className={cx('text-xs font-medium', d === today && 'flex h-5 w-5 items-center justify-center rounded-full bg-brand-600 text-white')}>{Number(d.slice(8))}</span>
                {special && <span className="hidden truncate rounded bg-pink-100 px-1 text-[11px] font-medium text-pink-800 md:block" title={special}>{special}</span>}
                {special && <span className="h-1.5 w-4 rounded-full bg-pink-400 md:hidden" />}
                <span className="flex flex-wrap gap-1 md:hidden">{list.map((p) => <i key={p.id} className={cx('h-2 w-2 rounded-full', DOT[p.status])} />)}</span>
                {list.map((p) => (
                  <span key={p.id} className={cx('hidden min-w-0 items-center gap-1 text-[11px] leading-tight md:flex', p.status === 'rejected' && 'text-ink-faint line-through')}>
                    <i className={cx('h-2 w-2 shrink-0 rounded-full', DOT[p.status])} /><span className="truncate" title={p.title}>{time(p.post_at)} {p.title}</span>
                  </span>
                ))}
              </button>
            );
          })}
        </div>
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-soft">
          {LEGEND.map(([k, l]) => <span key={k} className="inline-flex items-center gap-1"><i className={cx('h-2 w-2 rounded-full', DOT[k])} />{l}</span>)}
          <span className="inline-flex items-center gap-1"><i className="h-1.5 w-4 rounded-full bg-pink-400" />US special day</span>
          <span>Times are Sri Lanka time.</span>
        </div>
      </Card>
      <section>
        <h3 className="mb-2 font-semibold">{new Date(`${picked}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' })}{holidays[picked] ? `: ${holidays[picked]}` : ''}</h3>
        {chosen.length ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{chosen.map((p) => card(p.id))}</div> : <p className="text-sm text-ink-soft">No post on this day.</p>}
      </section>
    </div>
  );
}
