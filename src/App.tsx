import { Wallet } from 'lucide-react';
import { useEffect, useState } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ThemeProvider } from './components/ThemeProvider';
import { ToastProvider } from './components/Toast';
import { ensureSeeded, requestPersistentStorage } from './data';
import { AddTransactionPage } from './features/add/AddTransactionPage';
import { AdminPage } from './features/admin/AdminPage';
import { AuthProvider, useAuth } from './features/auth/AuthContext';
import { LoginPage } from './features/auth/LoginPage';
import { HistoryPage } from './features/history/HistoryPage';
import { GroupsPage } from './features/groups/GroupsPage';
import { HomePage } from './features/home/HomePage';
import { PeoplePage } from './features/people/PeoplePage';
import { AppLockGuard } from './features/security/AppLockGuard';
import { SettingsPage } from './features/settings/SettingsPage';
import { SummaryPage } from './features/summary/SummaryPage';
import { ToolsPage } from './features/tools/ToolsPage';

function AppRoutes() {
  const { status, bootError, retrySessionCheck, openLoginPage, continueOffline } = useAuth();
  const [slowBoot, setSlowBoot] = useState(false);

  useEffect(() => {
    if (status !== 'loading') {
      setSlowBoot(false);
      return;
    }
    const timer = window.setTimeout(() => setSlowBoot(true), 3000);
    return () => window.clearTimeout(timer);
  }, [status]);

  if (status === 'loading') {
    return (
      <div className="min-h-dvh aurora-canvas flex flex-col items-center justify-center gap-4 px-6 text-center text-ink">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent text-accent-contrast shadow-sm animate-pulse">
          <Wallet className="h-6 w-6" />
        </div>
        <div className="space-y-1">
          <p className="text-sm font-semibold text-ink">
            {bootError ? 'Still connecting to server' : 'Loading KhataFlow…'}
          </p>
          {(slowBoot || bootError) && (
            <p className="text-xs text-ink-muted max-w-xs">
              {bootError ??
                'Waking up the free Render server (~30s when idle). You can wait or jump right in:'}
            </p>
          )}
        </div>
        {(slowBoot || bootError) && (
          <div className="flex flex-wrap items-center justify-center gap-2">
            {bootError && (
              <button
                type="button"
                onClick={retrySessionCheck}
                className="rounded-xl bg-accent text-accent-contrast px-4 min-h-[40px] text-xs font-semibold cursor-pointer"
              >
                Retry
              </button>
            )}
            <button
              type="button"
              onClick={openLoginPage}
              className={`rounded-xl px-4 min-h-[40px] text-xs font-semibold cursor-pointer ${
                bootError
                  ? 'border border-line bg-surface text-ink'
                  : 'bg-accent text-accent-contrast'
              }`}
            >
              Sign in now
            </button>
            <button
              type="button"
              onClick={continueOffline}
              className="rounded-xl border border-line bg-surface px-4 min-h-[40px] text-xs font-semibold text-ink cursor-pointer"
            >
              Continue offline
            </button>
          </div>
        )}
      </div>
    );
  }

  if (status === 'unauthenticated') {
    return <LoginPage />;
  }

  return (
    <AppLockGuard>
      <AppShell>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/add" element={<AddTransactionPage />} />
          <Route path="/edit/:id" element={<AddTransactionPage />} />
          <Route path="/history" element={<HistoryPage />} />
          <Route path="/people" element={<PeoplePage />} />
          <Route path="/groups" element={<GroupsPage />} />
          <Route path="/tools" element={<ToolsPage />} />
          <Route path="/summary" element={<SummaryPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/admin" element={<AdminPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AppShell>
    </AppLockGuard>
  );
}

export function App() {
  useEffect(() => {
    void ensureSeeded();
    void requestPersistentStorage();
  }, []);

  return (
    <ErrorBoundary>
      <HashRouter>
        <ThemeProvider>
          <ToastProvider>
            <AuthProvider>
              <AppRoutes />
            </AuthProvider>
          </ToastProvider>
        </ThemeProvider>
      </HashRouter>
    </ErrorBoundary>
  );
}
