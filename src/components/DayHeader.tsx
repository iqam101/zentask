import { useEffect, useState, type ReactNode } from 'react';
import { Flame } from 'lucide-react';
import { useAuth } from '@/lib/auth';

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

// ───────────── Header: greeting, live clock, daily quote (as in V1) ─────────────
export function DayHeader({ bell }: { bell?: ReactNode }) {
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
        <div className="flex shrink-0 items-center gap-3">
        {bell}
        <div className="text-right">
          <p className="text-xl font-bold tabular sm:text-3xl">
            {pad(now.getHours())}:{pad(now.getMinutes())}
          </p>
          <p className="hidden text-xs text-ink-soft sm:block">{pad(now.getSeconds())} seconds</p>
        </div>
        </div>
      </div>
      <div className="flex items-center gap-3 rounded-lg border border-brand-700/20 bg-gradient-to-r from-brand-700/10 via-brand-700/5 to-transparent px-3 py-2 sm:px-4 sm:py-3">
        <Flame className="h-4 w-4 shrink-0 animate-pulse text-brand-700 sm:h-5 sm:w-5" />
        <p className="text-xs font-medium italic sm:text-sm">“{QUOTES[dayOfYear % QUOTES.length]}”</p>
      </div>
    </div>
  );
}
