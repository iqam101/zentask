import { useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import { monthKey, shiftMonth, todayISO } from '@/lib/format';
import { cx } from './ui';

/** Small month calendar in the sidebar, as in V1. */
export function MiniCalendar() {
  const [month, setMonth] = useState(monthKey());
  const [y, m] = month.split('-').map(Number);
  const lead = new Date(y, m - 1, 1).getDay();
  const days = new Date(y, m, 0).getDate();
  const today = todayISO();
  const nav = 'hit rounded p-1 text-ink-soft hover:bg-[#efecf1]';
  return (
    <div className="rounded-xl border border-[#e6e1e9] bg-white p-3 shadow-card">
      <div className="mb-2 flex items-center gap-1.5 text-sm">
        <Calendar className="h-4 w-4 text-brand-700" />
        <span className="mr-auto font-medium">Calendar</span>
        <button className={nav} onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Previous month"><ChevronLeft className="h-3.5 w-3.5" /></button>
        <span className="text-xs">{new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })}</span>
        <button className={nav} onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Next month"><ChevronRight className="h-3.5 w-3.5" /></button>
      </div>
      <div className="grid grid-cols-7 gap-y-0.5 text-center text-[11px]">
        {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => <span key={i} className="text-ink-faint">{d}</span>)}
        {Array.from({ length: lead }, (_, i) => <span key={`x${i}`} />)}
        {Array.from({ length: days }, (_, i) => {
          const isToday = `${month}-${String(i + 1).padStart(2, '0')}` === today;
          return <span key={i} className={cx('mx-auto flex h-6 w-6 items-center justify-center rounded-full tabular', isToday && 'bg-brand-700 font-semibold text-white')}>{i + 1}</span>;
        })}
      </div>
    </div>
  );
}
