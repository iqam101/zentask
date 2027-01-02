import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigationType } from 'react-router-dom';
import {
  CheckSquare, ClipboardList, Users, ListChecks, UserCheck, Building2, Table2, Wallet, Settings, LogOut, ExternalLink, Megaphone, Menu, Search, HardDrive, ChevronLeft, ChevronRight,
} from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { EASE, animate } from '@/lib/motion';
import { AlertList, BellButton, useAlerts } from './Bell';
import { DayHeader } from './DayHeader';
import { MiniCalendar } from './MiniCalendar';
import { Modal, cx } from './ui';

// The desktop sidebar shows Settings and Logout at the bottom, like V1.
// `gap` starts a new small group: daily work, marketing, the company, then money and files.
// Same names, icons and order as V1 (Leads → CRM, which opens the Zenthoz CRM).
const NAV = [
  { to: '/', label: 'Dashboard', icon: CheckSquare, end: true },
  { to: '/clients', label: 'Clients', icon: Users },
  { to: '/tasks', label: 'Client Tasks', icon: ListChecks },
  { to: '/plans', label: 'Plan Board', icon: ClipboardList },
  { to: '/ads', label: 'Ads', icon: Megaphone, gap: true },
  { to: '/seo', label: 'SEO', icon: Search },
  { to: '/team', label: 'Employees', icon: UserCheck, gap: true },
  { to: '/company', label: 'Zenthoz', icon: Building2 },
  { to: 'crm', label: 'CRM', icon: Table2, external: true },
  { to: '/accounts', label: 'Accounts', icon: Wallet, gap: true },
  { to: '/drive', label: 'Drive', icon: HardDrive },
  { to: '/settings', label: 'Settings', icon: Settings },
] as const;

const BUILT = new Date(__BUILD_TIME__).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const MOBILE_MAIN = [
  { to: '/', label: 'Dashboard', icon: CheckSquare, end: true },
  { to: '/clients', label: 'Clients', icon: Users },
  { to: '/accounts', label: 'Accounts', icon: Wallet },
  { to: '/tasks', label: 'Tasks', icon: ListChecks },
];

export function Layout({ children }: { children: ReactNode }) {
  const { user, logout, crmUrl } = useAuth();
  const [moreOpen, setMoreOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('zt_sidebar_collapsed') === '1');
  const alerts = useAlerts();
  const loc = useLocation();
  const moreActive = !MOBILE_MAIN.some((n) => (n.end ? loc.pathname === n.to : loc.pathname.startsWith(n.to)));

  // A new page starts at the top and rises in; going back keeps the browser's own scroll position
  const page = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  const how = useNavigationType();
  useLayoutEffect(() => {
    if (first.current) { first.current = false; return; }
    if (how !== 'POP') window.scrollTo(0, 0);
    animate(page.current, [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: EASE.out });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loc.pathname]);

  useEffect(() => localStorage.setItem('zt_sidebar_collapsed', collapsed ? '1' : '0'), [collapsed]);

  const itemClass = (active: boolean) =>
    cx(
      'flex w-full items-center gap-3 rounded-lg px-3 py-2.5 font-medium transition-colors',
      collapsed && 'justify-center px-0',
      active ? 'bg-brand-500 text-white shadow-card' : 'text-[#3d2f49] hover:bg-[#efecf1]',
    );

  return (
    <div className="min-h-dvh md:flex">
      {/* Desktop sidebar (V1 style) */}
      <aside className={cx('hidden md:flex shrink-0 flex-col border-r border-[#e6e1e9] bg-sidebar sticky top-0 h-dvh transition-all duration-300', collapsed ? 'w-16' : 'w-64')}>
        <div className="flex items-center justify-between border-b border-[#e6e1e9] p-4">
          {!collapsed && (
            <div>
              <h1 className="text-xl font-bold text-gradient">Zen Task</h1>
              <p className="text-xs text-ink-soft">Zenthoz Technologies</p>
              <p className="text-[10px] text-ink-faint" title="When this version of Zen Task was built">Updated {BUILT}</p>
            </div>
          )}
          <button onClick={() => setCollapsed((v) => !v)} className="ml-auto rounded-lg p-2 text-ink-soft hover:bg-[#efecf1]" aria-label={collapsed ? 'Expand menu' : 'Collapse menu'}>
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto p-2 text-[15px]">
          {NAV.filter((n) => n.label !== 'Settings').map((n) =>
            'external' in n ? (
              <a key={n.label} href={crmUrl} target="_blank" rel="noopener noreferrer" className={itemClass(false)} title={n.label}>
                <n.icon className="h-5 w-5 shrink-0" />
                {!collapsed && (
                  <>
                    <span className="flex-1">{n.label}</span>
                    <ExternalLink className="h-3.5 w-3.5 opacity-60" />
                  </>
                )}
              </a>
            ) : (
              <NavLink key={n.to} to={n.to} end={'end' in n && n.end} className={({ isActive }) => cx(itemClass(isActive), 'gap' in n && '!mt-4')} title={n.label}>
                <n.icon className="h-5 w-5 shrink-0" />
                {!collapsed && <span>{n.label}</span>}
              </NavLink>
            ),
          )}
        </nav>

        {!collapsed && <div className="hidden border-t border-[#e6e1e9] p-2 [@media(min-height:740px)]:block"><MiniCalendar /></div>}

        <div className="space-y-1 border-t border-[#e6e1e9] p-2 text-[15px]">
          <NavLink to="/settings" className={({ isActive }) => itemClass(isActive)} title="Settings">
            <Settings className="h-5 w-5 shrink-0" />
            {!collapsed && <span>Settings</span>}
          </NavLink>
          <button onClick={logout} className={cx(itemClass(false), '!text-red-500')} title={`Log out (${user?.name})`}>
            <LogOut className="h-5 w-5 shrink-0" />
            {!collapsed && <span>Logout</span>}
          </button>
        </div>
      </aside>

      {/* Mobile top bar */}
      <header className="md:hidden sticky top-0 z-30 flex items-center gap-2 border-b border-[#e6e1e9] bg-white/95 px-4 py-3 backdrop-blur">
        <button onClick={() => setMoreOpen(true)} className="-my-2 -ml-3 rounded-lg p-3 text-ink-soft hover:bg-[#efecf1]" aria-label="Menu">
          <Menu className="h-5 w-5" />
        </button>
        <h1 className="text-lg font-bold text-gradient">Zen Task</h1>
        <BellButton alerts={alerts} className="-my-2 -mr-2 ml-auto" />
      </header>

      <main className="min-w-0 flex-1 pb-24 md:pb-8">
        <div className="hidden md:block"><DayHeader bell={<BellButton alerts={alerts} />} /></div>
        <div ref={page}>{children}</div>
      </main>

      {/* Mobile bottom nav */}
      <nav className="md:hidden fixed inset-x-0 bottom-0 z-40 border-t border-[#e6e1e9] bg-white/95 backdrop-blur safe-bottom">
        <div className="grid grid-cols-5">
          {MOBILE_MAIN.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.end}
              className={({ isActive }) => bottomClass(isActive)}
            >
              {({ isActive }) => <><BottomIcon icon={n.icon} on={isActive} />{n.label}</>}
            </NavLink>
          ))}
          <button onClick={() => setMoreOpen(true)} className={bottomClass(moreActive)}>
            <BottomIcon icon={Menu} on={moreActive} />
            More
          </button>
        </div>
      </nav>

      <AlertList alerts={alerts} />

      <Modal open={moreOpen} onClose={() => setMoreOpen(false)} title="Menu">
        {/* Only what the bottom bar doesn't have, as big targets near the thumb */}
        <div className="grid grid-cols-3 gap-2">
          {NAV.filter((n) => !MOBILE_MAIN.some((m) => m.to === n.to)).map((n) => {
            const tile = 'flex min-h-[88px] flex-col items-center justify-center gap-1.5 rounded-xl border px-2 text-center text-[13px] font-medium transition-colors';
            return 'external' in n ? (
              <a key={n.label} href={crmUrl} target="_blank" rel="noopener noreferrer" onClick={() => setMoreOpen(false)} className={cx(tile, 'border-[#e6e1e9] active:bg-brand-50')}>
                <n.icon className="h-6 w-6 text-brand-600" />
                <span className="inline-flex items-center gap-1">{n.label}<ExternalLink className="h-3 w-3 opacity-60" /></span>
              </a>
            ) : (
              <NavLink key={n.to} to={n.to} onClick={() => setMoreOpen(false)} className={({ isActive }) => cx(tile, isActive ? 'border-brand-300 bg-brand-50 text-brand-700' : 'border-[#e6e1e9] active:bg-brand-50')}>
                <n.icon className="h-6 w-6 text-brand-600" />
                {n.label}
              </NavLink>
            );
          })}
        </div>
        <button onClick={() => { setMoreOpen(false); logout(); }} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl px-3 py-3 text-[15px] font-medium text-red-600 hover:bg-red-50">
          <LogOut className="h-5 w-5" />
          Log out ({user?.name})
        </button>
      </Modal>
    </div>
  );
}

const bottomClass = (on: boolean) => cx('flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors active:bg-brand-50', on ? 'text-brand-600' : 'text-ink-soft');

/** Bottom bar icon: a soft pill springs open behind the page you are on. */
const BottomIcon = ({ icon: Icon, on }: { icon: typeof Menu; on: boolean }) => (
  <span className="relative isolate flex h-7 w-14 items-center justify-center">
    <span className={cx('absolute inset-0 -z-10 rounded-full bg-brand-100 transition-all duration-300 ease-spring', on ? 'scale-100 opacity-100' : 'scale-x-50 opacity-0')} />
    <Icon className="h-5 w-5" />
  </span>
);

/** Page body padding. The dashboard uses its own full-width header, so pages wrap themselves in this. */
export function PageBody({ children }: { children: ReactNode }) {
  return <div className="px-4 py-4 md:p-6">{children}</div>;
}
