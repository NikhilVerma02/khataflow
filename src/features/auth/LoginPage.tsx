import {
  ChevronDown,
  ChevronUp,
  CreditCard,
  Eye,
  EyeOff,
  ShieldCheck,
  Users,
  Wallet,
  WifiOff,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Button, Field, Input } from '../../components/ui';
import { formatUserError } from '../../data';
import { useAuth } from './AuthContext';

export function LoginPage() {
  const { serverUrl: defaultUrl, signIn, signUp, continueOffline } = useAuth();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [serverUrl, setServerUrl] = useState(defaultUrl);
  const [showServer, setShowServer] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (mode === 'register') {
        await signUp(serverUrl, email.trim(), password, username.trim());
      } else {
        await signIn(serverUrl, email.trim(), password);
      }
    } catch (err) {
      setError(
        formatUserError(
          err,
          'Could not reach the server. Check the server URL or continue offline.',
        ),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-dvh aurora-canvas text-ink flex flex-col lg:grid lg:grid-cols-12">
      {/* Editorial brand panel (desktop left side) */}
      <aside className="hidden lg:flex lg:col-span-6 xl:col-span-7 relative overflow-hidden bg-gradient-to-br from-[#061c20] via-[#0c3f3d] to-[#0f766e] text-white p-12 xl:p-16 flex-col justify-between">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 h-96 w-96 rounded-full bg-teal-300/20 blur-3xl animate-float"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-28 -left-16 h-80 w-80 rounded-full bg-indigo-400/20 blur-3xl animate-float"
        />

        <div className="relative flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/15 backdrop-blur-xs border border-white/20">
            <Wallet className="h-5 w-5 text-white" />
          </div>
          <div>
            <p className="text-lg font-bold tracking-[-0.025em] leading-none">KhataFlow</p>
            <p className="text-xs text-teal-100/80 mt-1">Personal finance &amp; shared splits</p>
          </div>
        </div>

        <div className="relative space-y-6 max-w-lg">
          <h1 className="text-4xl xl:text-5xl font-bold tracking-[-0.035em] leading-[1.12]">
            Track every rupee. Split effortlessly.
          </h1>
          <p className="text-base text-teal-50/85 leading-relaxed">
            Built for everyday UPI, RuPay &amp; credit card billing cycles — with a private 1-to-1 shared ledger so both you and your flatmate always see who owes what.
          </p>

          <ul className="space-y-3.5 pt-2">
            <li className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/12">
                <Users className="h-4 w-4 text-teal-200" />
              </div>
              <div>
                <p className="text-sm font-semibold">Separate accounts, shared splits</p>
                <p className="text-xs text-teal-100/75 mt-0.5">
                  Each flatmate logs in on their own phone and sees only the expenses split together.
                </p>
              </div>
            </li>
            <li className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/12">
                <CreditCard className="h-4 w-4 text-teal-200" />
              </div>
              <div>
                <p className="text-sm font-semibold">True card billing cycles</p>
                <p className="text-xs text-teal-100/75 mt-0.5">
                  RuPay UPI payments automatically roll into the exact card statement and due date.
                </p>
              </div>
            </li>
            <li className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/12">
                <ShieldCheck className="h-4 w-4 text-teal-200" />
              </div>
              <div>
                <p className="text-sm font-semibold">Private &amp; offline-first</p>
                <p className="text-xs text-teal-100/75 mt-0.5">
                  Argon2id passwords, HttpOnly cookies, and full offline access with zero tracking scripts.
                </p>
              </div>
            </li>
          </ul>
        </div>

        <p className="relative text-xs text-teal-100/60">
          Open-source · Free tier · Never stores card numbers or UPI PINs
        </p>
      </aside>

      {/* Login / Create account form panel */}
      <main className="flex-1 lg:col-span-6 xl:col-span-5 flex items-center justify-center px-5 py-10 sm:px-8">
        <div className="w-full max-w-md space-y-6 animate-enter">
          {/* Mobile brand header */}
          <div className="flex lg:hidden items-center justify-center gap-3 mb-2">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-accent text-accent-contrast shadow-sm">
              <Wallet className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xl font-bold tracking-[-0.03em] leading-none">KhataFlow</p>
              <p className="text-xs text-ink-soft mt-1">Expenses &amp; flatmate splits</p>
            </div>
          </div>

          <div className="card-surface rounded-3xl p-6 sm:p-8 space-y-6 border border-line/80">
            <div className="space-y-1">
              <h2 className="text-2xl font-bold tracking-[-0.03em]">
                {mode === 'login' ? 'Welcome back' : 'Create your account'}
              </h2>
              <p className="text-sm text-ink-muted">
                {mode === 'login'
                  ? 'Sign in to access your ledger and shared flatmate splits.'
                  : 'Get your own private ledger and link with your flatmate.'}
              </p>
            </div>

            {/* Mode switcher */}
            <div className="grid grid-cols-2 gap-1 rounded-2xl bg-surface-subtle p-1 border border-line">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError('');
                }}
                className={`min-h-[42px] rounded-xl text-sm font-semibold transition-all cursor-pointer ${
                  mode === 'login' ? 'bg-surface text-ink shadow-xs' : 'text-ink-muted hover:text-ink'
                }`}
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError('');
                }}
                className={`min-h-[42px] rounded-xl text-sm font-semibold transition-all cursor-pointer ${
                  mode === 'register' ? 'bg-surface text-ink shadow-xs' : 'text-ink-muted hover:text-ink'
                }`}
              >
                Create account
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              {mode === 'register' && (
                <Field label="Your name / username" htmlFor="auth-username">
                  <Input
                    id="auth-username"
                    type="text"
                    autoComplete="name"
                    required
                    minLength={2}
                    maxLength={60}
                    placeholder="e.g. Nikhil, Ashu, Sanjana"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                  />
                </Field>
              )}

              <Field
                label={mode === 'login' ? 'Email or username' : 'Email'}
                htmlFor="auth-email"
              >
                <Input
                  id="auth-email"
                  type={mode === 'login' ? 'text' : 'email'}
                  autoComplete="username"
                  required
                  placeholder={mode === 'login' ? 'you@example.com or admin' : 'you@example.com'}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </Field>

              <Field
                label={mode === 'register' ? 'Password (min 8 characters)' : 'Password'}
                htmlFor="auth-password"
              >
                <div className="relative">
                  <Input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                    required
                    minLength={mode === 'register' ? 8 : 1}
                    placeholder="Enter your password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="pr-11"
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-9 w-9 items-center justify-center rounded-xl text-ink-soft hover:text-ink cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </Field>

              {/* Collapsible server URL */}
              <div>
                <button
                  type="button"
                  onClick={() => setShowServer((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-muted hover:text-ink cursor-pointer"
                >
                  Server URL
                  {showServer ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                </button>
                {showServer && (
                  <div className="mt-2">
                    <Input
                      id="auth-server-url"
                      aria-label="Backend server URL"
                      placeholder="http://localhost:8000"
                      value={serverUrl}
                      onChange={(e) => setServerUrl(e.target.value)}
                    />
                  </div>
                )}
              </div>

              {error && (
                <p
                  role="alert"
                  className="rounded-2xl bg-danger-soft text-danger px-3.5 py-2.5 text-xs font-medium"
                >
                  {error}
                </p>
              )}

              <Button type="submit" disabled={busy} className="w-full min-h-[48px] text-[15px]">
                {busy
                  ? 'Please wait…'
                  : mode === 'register'
                    ? 'Create account'
                    : 'Sign in'}
              </Button>
            </form>

            <div className="relative flex items-center py-0.5">
              <div className="flex-grow border-t border-line" />
              <span className="shrink mx-3 text-[11px] font-medium uppercase tracking-wider text-ink-soft">
                or
              </span>
              <div className="flex-grow border-t border-line" />
            </div>

            <Button
              variant="secondary"
              onClick={continueOffline}
              className="w-full min-h-[46px]"
            >
              <WifiOff className="h-4 w-4 opacity-75" />
              Continue offline on this device
            </Button>
            <p className="text-[11px] text-center text-ink-soft leading-relaxed">
              Offline mode stores everything privately in this browser. You can sign in anytime from Settings to sync or share with a flatmate.
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
