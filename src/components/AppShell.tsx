import {
  BarChart3,
  Clock,
  Home,
  Layers,
  LogIn,
  LogOut,
  Moon,
  Plus,
  Settings,
  Shield,
  Sun,
  Users,
  Wallet,
  WifiOff,
  Wrench,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthContext';
import { FinanceChatbot } from '../features/rag/FinanceChatbot';
import { RemindersBell } from '../features/reminders/RemindersBell';
import { AutoSyncRunner } from '../features/sync/AutoSyncRunner';
import { getLiveSyncStatus, onSyncStatusChange } from '../features/sync/syncClient';
import { SyncStatusPill } from './SyncStatusPill';
import { useTheme } from './ThemeProvider';

const navItems = [
  { to: '/', label: 'Home', icon: Home },
  { to: '/history', label: 'History', icon: Clock },
  { to: '/summary', label: 'Summary', icon: BarChart3 },
  { to: '/settings', label: 'Settings', icon: Settings },
] as const;

const sidebarNavItems = [
  { to: '/', label: 'Home', icon: Home },
  { to: '/history', label: 'History', icon: Clock },
  { to: '/people', label: 'People', icon: Users },
  { to: '/groups', label: 'Groups', icon: Layers },
  { to: '/summary', label: 'Summary', icon: BarChart3 },
  { to: '/tools', label: 'Tools', icon: Wrench },
  { to: '/settings', label: 'Settings', icon: Settings },
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  const location = useLocation();
  const { resolvedTheme, setTheme } = useTheme();
  const { user, signOut, openLoginPage } = useAuth();
  const isAddRoute = location.pathname.startsWith('/add') || location.pathname.startsWith('/edit');
  const [online, setOnline] = useState(
    () => (typeof navigator === 'undefined' ? true : navigator.onLine),
  );
  const [syncStatus, setSyncStatus] = useState(() => getLiveSyncStatus());

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    const unsubSync = onSyncStatusChange(setSyncStatus);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      unsubSync();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const toggleQuickTheme = () => {
    void setTheme(resolvedTheme === 'dark' ? 'light' : 'dark');
  };

  return (
    <div className="min-h-dvh flex aurora-canvas text-ink">
      <AutoSyncRunner />
      <SyncStatusPill />
      {/* Desktop sidebar */}
      <aside className="hidden lg:flex lg:w-[264px] lg:flex-col lg:fixed lg:inset-y-0 border-r border-line glass-bar px-4 py-6 z-30">
        <NavLink to="/" className="flex items-center gap-3 px-2.5 mb-8 group">
          <div className="relative flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-accent to-teal-500 text-accent-contrast btn-glow transition-transform duration-200 group-hover:scale-105 group-hover:rotate-3">
            <Wallet className="h-5 w-5" />
          </div>
          <div>
            <p className="text-[18px] font-bold tracking-[-0.03em] leading-none">KhataFlow</p>
            <p className="text-[11px] font-medium text-ink-soft mt-1">Smart finance &amp; splits</p>
          </div>
        </NavLink>

        <NavLink
          to="/add"
          className="flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-b from-accent to-accent-hover text-accent-contrast min-h-[48px] text-sm font-semibold btn-glow transition-all duration-200 hover:-translate-y-0.5 active:scale-[0.98] mb-6"
        >
          <Plus className="h-5 w-5 stroke-[2.4]" />
          Add transaction
        </NavLink>

        <nav aria-label="Primary" className="space-y-1.5 flex-1">
          {sidebarNavItems.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              className={({ isActive }) =>
                `relative flex items-center gap-3 rounded-2xl px-3.5 min-h-[46px] text-sm font-medium transition-all duration-200 ${
                  isActive
                    ? 'bg-accent-soft text-accent-ink font-semibold shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--brand-accent)_22%,transparent)]'
                    : 'text-ink-muted hover:bg-surface-subtle/80 hover:text-ink hover:translate-x-0.5'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 top-1/2 -translate-y-1/2 h-6 w-1 rounded-r-full bg-accent"
                    />
                  )}
                  <Icon className="h-[18px] w-[18px]" />
                  {label}
                </>
              )}
            </NavLink>
          ))}
          {user?.isAdmin && (
            <NavLink
              to="/admin"
              className={({ isActive }) =>
                `relative flex items-center gap-3 rounded-2xl px-3.5 min-h-[46px] text-sm font-medium transition-all duration-200 ${
                  isActive
                    ? 'bg-warn-soft text-warn font-semibold'
                    : 'text-ink-muted hover:bg-surface-subtle/80 hover:text-ink hover:translate-x-0.5'
                }`
              }
            >
              <Shield className="h-[18px] w-[18px]" />
              Admin Console
            </NavLink>
          )}
        </nav>

        <div className="pt-4 border-t border-line space-y-2.5">
          {user ? (
            <div className="flex items-center justify-between gap-2.5 rounded-2xl bg-surface-subtle/85 border border-line px-3 py-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent-ink text-xs font-bold uppercase">
                  {(user.username || user.email)[0] ?? 'U'}
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-soft leading-none">
                    Signed in
                  </p>
                  <p
                    className="text-xs font-semibold text-ink truncate mt-1"
                    title={user.username ? `${user.username} (${user.email})` : user.email}
                  >
                    {user.username || user.email}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Sign out"
                title="Sign out"
                onClick={() => void signOut()}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-danger-soft hover:text-danger transition-colors cursor-pointer"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={openLoginPage}
              className="w-full flex items-center justify-center gap-2 rounded-2xl border border-line bg-surface-subtle/80 px-3 min-h-[42px] text-xs font-semibold text-ink hover:border-accent/40 hover:bg-surface transition-all cursor-pointer"
            >
              <LogIn className="h-3.5 w-3.5" />
              Sign in / Sync
            </button>
          )}

          <div className="flex items-center justify-between px-1.5">
            <span
              className="inline-flex items-center gap-2 text-xs text-ink-soft font-medium"
              title={syncStatus.state === 'error' ? syncStatus.lastError ?? 'Sync failed' : undefined}
            >
              {!online ? (
                <>
                  <WifiOff className="h-3.5 w-3.5 text-warn" />
                  <span className="text-warn font-semibold">Offline mode</span>
                </>
              ) : user && syncStatus.state === 'error' ? (
                <>
                  <span className="h-2 w-2 rounded-full bg-danger" />
                  <span className="text-danger font-semibold">Sync issue</span>
                </>
              ) : (
                <>
                  <span
                    className={`h-2 w-2 rounded-full ${
                      syncStatus.state === 'syncing'
                        ? 'bg-amber-400 animate-pulse-soft'
                        : 'bg-emerald-500 animate-pulse-soft'
                    }`}
                  />
                  <span>
                    {user
                      ? syncStatus.state === 'syncing'
                        ? 'Syncing…'
                        : 'Live sync ready'
                      : 'Saved offline'}
                  </span>
                </>
              )}
            </span>
            <div className="flex items-center gap-1">
              <RemindersBell />
              <button
                type="button"
                onClick={toggleQuickTheme}
                aria-label={`Switch to ${resolvedTheme === 'dark' ? 'light' : 'dark'} theme`}
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-transparent text-ink-muted hover:border-line hover:bg-surface-subtle hover:text-ink transition-all cursor-pointer"
              >
                {resolvedTheme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Main content area */}
      <div className="flex-1 lg:pl-[264px] flex flex-col min-w-0">
        {/* Compact mobile top brand bar */}
        <header className="lg:hidden sticky top-0 z-20 glass-bar border-b border-line/70 px-4 h-15 flex items-center justify-between">
          <NavLink to="/" className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-accent to-teal-500 text-accent-contrast shadow-sm">
              <Wallet className="h-4 w-4" />
            </div>
            <span className="text-base font-bold tracking-[-0.025em]">KhataFlow</span>
            {!online && (
              <span className="inline-flex items-center gap-1 rounded-full bg-warn-soft px-2 py-0.5 text-[10px] font-bold text-warn">
                <WifiOff className="h-3 w-3" />
                Offline
              </span>
            )}
          </NavLink>
          <div className="flex items-center gap-1">
            <RemindersBell compact />
            {user?.isAdmin && (
              <NavLink
                to="/admin"
                aria-label="Admin Console"
                title="Admin Console"
                className={({ isActive }) =>
                  `inline-flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${
                    isActive
                      ? 'bg-warn-soft text-warn'
                      : 'text-ink-muted hover:bg-surface-subtle hover:text-ink'
                  }`
                }
              >
                <Shield className="h-[18px] w-[18px]" />
              </NavLink>
            )}
            <NavLink
              to="/people"
              aria-label="People"
              title="People"
              className={({ isActive }) =>
                `inline-flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${
                  isActive
                    ? 'bg-accent-soft text-accent-ink'
                    : 'text-ink-muted hover:bg-surface-subtle hover:text-ink'
                }`
              }
            >
              <Users className="h-[18px] w-[18px]" />
            </NavLink>
            <NavLink
              to="/groups"
              aria-label="Groups"
              title="Groups"
              className={({ isActive }) =>
                `inline-flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${
                  isActive
                    ? 'bg-accent-soft text-accent-ink'
                    : 'text-ink-muted hover:bg-surface-subtle hover:text-ink'
                }`
              }
            >
              <Layers className="h-[18px] w-[18px]" />
            </NavLink>
            <NavLink
              to="/tools"
              aria-label="Tools"
              title="Tools"
              className={({ isActive }) =>
                `inline-flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${
                  isActive
                    ? 'bg-accent-soft text-accent-ink'
                    : 'text-ink-muted hover:bg-surface-subtle hover:text-ink'
                }`
              }
            >
              <Wrench className="h-[18px] w-[18px]" />
            </NavLink>
            {user ? (
              <button
                type="button"
                aria-label="Sign out"
                onClick={() => void signOut()}
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-ink-muted hover:bg-surface-subtle hover:text-danger transition-colors cursor-pointer"
              >
                <LogOut className="h-[18px] w-[18px]" />
              </button>
            ) : (
              <button
                type="button"
                aria-label="Sign in"
                onClick={openLoginPage}
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-ink-muted hover:bg-surface-subtle hover:text-ink transition-colors cursor-pointer"
              >
                <LogIn className="h-[18px] w-[18px]" />
              </button>
            )}
            <button
              type="button"
              onClick={toggleQuickTheme}
              aria-label={`Switch to ${resolvedTheme === 'dark' ? 'light' : 'dark'} theme`}
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-ink-muted hover:bg-surface-subtle hover:text-ink transition-colors cursor-pointer"
            >
              {resolvedTheme === 'dark' ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
            </button>
          </div>
        </header>

        <main
          key={location.pathname}
          className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-28 lg:pb-12 animate-enter"
        >
          {children}
        </main>
      </div>

      {/* Mobile floating bottom navigation */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed inset-x-0 bottom-0 z-30 glass-bar border-t border-line pb-safe"
      >
        <div className="grid grid-cols-5 items-center max-w-lg mx-auto px-1 pt-1.5">
          {navItems.slice(0, 2).map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              className={({ isActive }) =>
                `relative flex flex-col items-center justify-center gap-1 min-h-[48px] rounded-xl text-[11px] font-medium transition-colors ${
                  isActive ? 'text-accent-ink font-semibold' : 'text-ink-muted'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute top-0 h-0.5 w-6 rounded-full bg-accent"
                    />
                  )}
                  <Icon className="h-5 w-5" />
                  <span>{label}</span>
                </>
              )}
            </NavLink>
          ))}

          <div className="flex items-center justify-center">
            <NavLink
              to="/add"
              aria-label="Add transaction"
              className={`-mt-6 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-accent to-teal-500 text-accent-contrast float-surface transition-all duration-200 hover:scale-105 active:scale-95 ${
                isAddRoute ? 'ring-4 ring-accent-soft' : ''
              }`}
            >
              <Plus className="h-7 w-7 stroke-[2.5]" />
            </NavLink>
          </div>

          {navItems.slice(2).map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `relative flex flex-col items-center justify-center gap-1 min-h-[48px] rounded-xl text-[11px] font-medium transition-colors ${
                  isActive ? 'text-accent-ink font-semibold' : 'text-ink-muted'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute top-0 h-0.5 w-6 rounded-full bg-accent"
                    />
                  )}
                  <Icon className="h-5 w-5" />
                  <span>{label}</span>
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>

      {/* Floating bottom-right RAG AI Assistant */}
      <FinanceChatbot />
    </div>
  );
}
