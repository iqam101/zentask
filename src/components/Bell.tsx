import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell as BellIcon, ChevronRight } from 'lucide-react';
import { useApi } from '@/lib/hooks';
import { Empty, Modal, cx } from './ui';

interface Alert { id: string; title: string; body: string; path: string }
const KEY = 'zt_alerts_seen';
const EVERY = 15 * 60_000;
const readSeen = (): string[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; } };

/** The same news the Android app shows: posts that went out or failed, payments and tasks due. Asked for once, for both headers. */
export function useAlerts() {
  const { data, error, reload } = useApi<Alert[]>('/alerts');
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(readSeen);
  const asked = useRef(Date.now());
  useEffect(() => {
    const check = () => {
      if (document.visibilityState !== 'visible' || Date.now() - asked.current < EVERY) return;
      asked.current = Date.now();
      reload();
    };
    const t = setInterval(check, 60_000);
    document.addEventListener('visibilitychange', check);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', check); };
  }, [reload]);
  const list = data ?? [];
  const fresh = list.filter((a) => !seen.includes(a.id)).length;
  const show = () => { asked.current = Date.now(); reload(); setOpen(true); };
  const close = () => {
    const ids = list.map((a) => a.id);
    localStorage.setItem(KEY, JSON.stringify(ids)); // old ids drop off with the server's list
    setSeen(ids);
    setOpen(false);
  };
  return { list, error, seen, fresh, open, show, close };
}
type Alerts = ReturnType<typeof useAlerts>;

export function BellButton({ alerts, className }: { alerts: Alerts; className?: string }) {
  return (
    <button onClick={alerts.show} aria-label={alerts.fresh ? `Notifications, ${alerts.fresh} new` : 'Notifications'} className={cx('relative flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-ink-soft hover:bg-[#efecf1]', className)}>
      <BellIcon className="h-5 w-5" />
      {!!alerts.fresh && <span className="absolute right-1 top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[11px] font-bold text-white">{alerts.fresh}</span>}
    </button>
  );
}

export function AlertList({ alerts }: { alerts: Alerts }) {
  return (
    <Modal open={alerts.open} onClose={alerts.close} title="Notifications">
      {alerts.error && <p role="alert" className="mb-3 text-sm text-red-600">{alerts.error}</p>}
      {!alerts.list.length && !alerts.error && <Empty title="Nothing new">Posts that go out, payments due and tasks due show here.</Empty>}
      <ul className="space-y-2">
        {alerts.list.map((a) => (
          <li key={a.id}>
            <Link to={a.path} onClick={alerts.close} className="flex min-h-[56px] items-center gap-3 rounded-xl border border-[#e6e1e9] px-3 py-2.5 hover:bg-brand-50">
              <span aria-hidden className={cx('h-2.5 w-2.5 shrink-0 rounded-full', alerts.seen.includes(a.id) ? 'bg-gray-200' : 'bg-brand-600')} />
              <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{a.title}</span><span className="block text-sm text-ink-soft">{a.body}</span></span>
              <ChevronRight className="h-4 w-4 shrink-0 text-ink-faint" />
            </Link>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
