import { useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  LayoutDashboard, Users, Wallet, CheckSquare, Building2, UserCog, Settings, LogOut, ExternalLink, Menu, Target,
} from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { Modal, cx } from './ui';

const NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/clients', label: 'Clients', icon: Users },
  { to: '/accounts', label: 'Accounts', icon: Wallet },
  { to: '/tasks', label: 'Tasks', icon: CheckSquare },
  { to: '/team', label: 'Team', icon: UserCog },
  { to: '/company', label: 'Company', icon: Building2 },
  { to: '/settings', label: 'Settings', icon: Settings },
];
const MOBILE_MAIN = NAV.slice(0, 4);

export function Layout({ children }: { children: ReactNode }) {
  const { user, logout, crmUrl } = useAuth();
  const [moreOpen, setMoreOpen] = useState(false);
  const loc = useLocation();
  const moreActive = !MOBILE_MAIN.some((n) => (n.end ? loc.pathname === n.to : loc.pathname.startsWith(n.to)));

  const crmLink = (className: string, onClick?: () => void) => (
    <a href={crmUrl} target="_blank" rel="noopener noreferrer" className={className} onClick={onClick}>
      <Target className="h-[18px] w-[18px]" />
      <span className="flex-1">CRM</span>
      <ExternalLink className="h-3.5 w-3.5 opacity-60" />
    </a>
  );

  return (
    <div className="min-h-dvh md:flex">
      {/* Desktop sidebar */}
      <aside className="hidden md:flex md:w-60 lg:w-64 shrink-0 flex-col border-r border-[#ece6f0] bg-white sticky top-0 h-dvh">
        <div className="flex items-center gap-2.5 px-5 py-5">
          <img src="/brand/icon.png" alt="" className="h-9 w-9 rounded-lg" />
          <div>
            <div className="text-[15px] font-semibold leading-tight text-ink">Zen Task</div>
            <div className="text-[11px] text-ink-faint">Zenthoz Technologies</div>
          </div>
        </div>
        <nav className="flex-1 space-y-0.5 px-3">
          {NAV.slice(0, 2).map((n) => <SideLink key={n.to} {...n} />)}
          {crmLink('flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-ink-soft hover:bg-brand-50 hover:text-ink')}
          {NAV.slice(2).map((n) => <SideLink key={n.to} {...n} />)}
        </nav>
        <div className="border-t border-[#f0ebf3] p-3">
          <div className="flex items-center gap-3 rounded-lg px-2 py-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-100 text-sm font-semibold text-brand-800">
              {user?.name?.[0]?.toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium text-ink">{user?.name}</div>
              <div className="truncate text-[11px] text-ink-faint">{user?.email}</div>
            </div>
            <button onClick={logout} className="rounded-lg p-1.5 text-ink-faint hover:bg-brand-50 hover:text-ink" title="Sign out" aria-label="Sign out">
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile top bar */}
      <header className="md:hidden sticky top-0 z-30 flex items-center gap-2.5 border-b border-[#ece6f0] bg-white/95 px-4 py-2.5 backdrop-blur">
        <img src="/brand/icon.png" alt="" className="h-7 w-7 rounded-md" />
        <span className="font-semibold text-ink">Zen Task</span>
      </header>

      <main className="min-w-0 flex-1 px-4 py-4 pb-24 md:px-6 md:py-6 md:pb-8 lg:px-8">
        <div className="mx-auto max-w-6xl">{children}</div>
      </main>

      {/* Mobile bottom nav */}
      <nav className="md:hidden fixed inset-x-0 bottom-0 z-40 border-t border-[#ece6f0] bg-white/95 backdrop-blur safe-bottom">
        <div className="grid grid-cols-5">
          {MOBILE_MAIN.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.end}
              className={({ isActive }) => cx('flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium', isActive ? 'text-brand-700' : 'text-ink-faint')}
            >
              <n.icon className="h-5 w-5" />
              {n.label}
            </NavLink>
          ))}
          <button onClick={() => setMoreOpen(true)} className={cx('flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium', moreActive ? 'text-brand-700' : 'text-ink-faint')}>
            <Menu className="h-5 w-5" />
            More
          </button>
        </div>
      </nav>

      <Modal open={moreOpen} onClose={() => setMoreOpen(false)} title="More">
        <div className="space-y-1">
          {crmLink('flex items-center gap-3 rounded-xl px-3 py-3 text-[15px] font-medium text-ink hover:bg-brand-50', () => setMoreOpen(false))}
          {NAV.slice(4).map((n) => (
            <NavLink key={n.to} to={n.to} onClick={() => setMoreOpen(false)} className="flex items-center gap-3 rounded-xl px-3 py-3 text-[15px] font-medium text-ink hover:bg-brand-50">
              <n.icon className="h-[18px] w-[18px]" />
              {n.label}
            </NavLink>
          ))}
          <button onClick={() => { setMoreOpen(false); logout(); }} className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-[15px] font-medium text-red-600 hover:bg-red-50">
            <LogOut className="h-[18px] w-[18px]" />
            Sign out ({user?.name})
          </button>
        </div>
      </Modal>
    </div>
  );
}

function SideLink({ to, label, icon: Icon, end }: { to: string; label: string; icon: typeof Users; end?: boolean }) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        cx('flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors', isActive ? 'bg-brand-700 text-white shadow-sm' : 'text-ink-soft hover:bg-brand-50 hover:text-ink')
      }
    >
      <Icon className="h-[18px] w-[18px]" />
      {label}
    </NavLink>
  );
}
