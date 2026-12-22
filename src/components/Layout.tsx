import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  CheckSquare, ClipboardList, Users, ListChecks, UserCheck, Building2, Table2, Wallet, Settings, LogOut, ExternalLink, Menu, HardDrive, ChevronLeft, ChevronRight,
} from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { DayHeader } from './DayHeader';
import { MiniCalendar } from './MiniCalendar';
import { Modal, cx } from './ui';

// The desktop sidebar shows Settings and Logout at the bottom, like V1.
// Same names, icons and order as V1 (Leads → CRM, which opens the Zenthoz CRM).
const NAV = [
  { to: '/', label: 'Dashboard', icon: CheckSquare, end: true },
  { to: '/clients', label: 'Clients', icon: Users },
  { to: '/tasks', label: 'Client Tasks', icon: ListChecks },
  { to: '/plans', label: 'Plan Board', icon: ClipboardList },
  { to: '/team', label: 'Employees', icon: UserCheck },
  { to: '/company', label: 'Zenthoz', icon: Building2 },
  { to: 'crm', label: 'CRM', icon: Table2, external: true },
  { to: '/accounts', label: 'Accounts', icon: Wallet },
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
  const loc = useLocation();
  const moreActive = !MOBILE_MAIN.some((n) => (n.end ? loc.pathname === n.to : loc.pathname.startsWith(n.to)));

  useEffect(() => localStorage.setItem('zt_sidebar_collapsed', collapsed ? '1' : '0'), [collapsed]);

  const itemClass = (active: boolean) =>
    cx(
      'flex w-full items-center gap-3 rounded-lg px-3 py-2.5 font-medium transition-all duration-200',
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
              <NavLink key={n.to} to={n.to} end={'end' in n && n.end} className={({ isActive }) => itemClass(isActive)} title={n.label}>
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
        <button onClick={() => setMoreOpen(true)} className="-ml-1 rounded-lg p-1.5 text-ink-soft hover:bg-[#efecf1]" aria-label="Menu">
          <Menu className="h-5 w-5" />
        </button>
        <h1 className="text-lg font-bold text-gradient">Zen Task</h1>
      </header>

      <main className="min-w-0 flex-1 pb-24 md:pb-8">
        <div className="hidden md:block"><DayHeader /></div>
        {children}
      </main>

      {/* Mobile bottom nav */}
      <nav className="md:hidden fixed inset-x-0 bottom-0 z-40 border-t border-[#e6e1e9] bg-white/95 backdrop-blur safe-bottom">
        <div className="grid grid-cols-5">
          {MOBILE_MAIN.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.end}
              className={({ isActive }) => cx('flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium', isActive ? 'text-brand-500' : 'text-ink-faint')}
            >
              <n.icon className="h-5 w-5" />
              {n.label}
            </NavLink>
          ))}
          <button onClick={() => setMoreOpen(true)} className={cx('flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium', moreActive ? 'text-brand-500' : 'text-ink-faint')}>
            <Menu className="h-5 w-5" />
            More
          </button>
        </div>
      </nav>

      <Modal open={moreOpen} onClose={() => setMoreOpen(false)} title="Menu">
        <div className="space-y-1">
          {NAV.map((n) =>
            'external' in n ? (
              <a key={n.label} href={crmUrl} target="_blank" rel="noopener noreferrer" onClick={() => setMoreOpen(false)} className="flex items-center gap-3 rounded-xl px-3 py-3 text-[15px] font-medium text-ink hover:bg-[#efecf1]">
                <n.icon className="h-5 w-5" />
                <span className="flex-1">{n.label}</span>
                <ExternalLink className="h-3.5 w-3.5 opacity-60" />
              </a>
            ) : (
              <NavLink
                key={n.to}
                to={n.to}
                end={'end' in n && n.end}
                onClick={() => setMoreOpen(false)}
                className={({ isActive }) => cx('flex items-center gap-3 rounded-xl px-3 py-3 text-[15px] font-medium', isActive ? 'bg-brand-500 text-white' : 'text-ink hover:bg-[#efecf1]')}
              >
                <n.icon className="h-5 w-5" />
                {n.label}
              </NavLink>
            ),
          )}
          <button onClick={() => { setMoreOpen(false); logout(); }} className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-[15px] font-medium text-red-600 hover:bg-red-50">
            <LogOut className="h-5 w-5" />
            Log out ({user?.name})
          </button>
        </div>
      </Modal>
    </div>
  );
}

/** Page body padding. The dashboard uses its own full-width header, so pages wrap themselves in this. */
export function PageBody({ children }: { children: ReactNode }) {
  return <div className="px-4 py-4 md:p-6">{children}</div>;
}
