import { Lock, Unlock } from 'lucide-react';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Button, Input } from '../../components/ui';

const PIN_KEY = 'khataflow.applock.pin.v1';
const LOCK_MINUTES_KEY = 'khataflow.applock.idle.v1';

interface StoredPin {
  salt: string;
  hash: string;
}

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function hashPin(pin: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${pin}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return toHex(digest);
}

export function hasAppLockPin(): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  return Boolean(window.localStorage.getItem(PIN_KEY));
}

export function getAppLockIdleMinutes(): number {
  if (typeof window === 'undefined' || !window.localStorage) return 5;
  const raw = Number(window.localStorage.getItem(LOCK_MINUTES_KEY) ?? '5');
  return Number.isFinite(raw) && raw >= 1 && raw <= 60 ? raw : 5;
}

export function setAppLockIdleMinutes(minutes: number): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  window.localStorage.setItem(LOCK_MINUTES_KEY, String(Math.min(60, Math.max(1, Math.trunc(minutes)))));
}

export async function saveAppLockPin(pin: string): Promise<void> {
  if (!/^\d{4,6}$/.test(pin)) {
    throw new Error('PIN must be 4 to 6 digits.');
  }
  const saltBytes = new Uint8Array(12);
  crypto.getRandomValues(saltBytes);
  const salt = toHex(saltBytes.buffer);
  const hash = await hashPin(pin, salt);
  const payload: StoredPin = { salt, hash };
  window.localStorage.setItem(PIN_KEY, JSON.stringify(payload));
}

export function clearAppLockPin(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  window.localStorage.removeItem(PIN_KEY);
}

export async function verifyAppLockPin(pin: string): Promise<boolean> {
  const raw = window.localStorage.getItem(PIN_KEY);
  if (!raw) return true;
  try {
    const parsed = JSON.parse(raw) as StoredPin;
    const candidate = await hashPin(pin, parsed.salt);
    return candidate === parsed.hash;
  } catch {
    return false;
  }
}

export function AppLockGuard({ children }: { children: ReactNode }) {
  const [locked, setLocked] = useState(() => hasAppLockPin());
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let hiddenAt = 0;
    const onVisibility = () => {
      if (!hasAppLockPin()) return;
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now();
      } else if (hiddenAt > 0) {
        const idleMs = getAppLockIdleMinutes() * 60_000;
        if (Date.now() - hiddenAt >= idleMs) {
          setLocked(true);
          setPin('');
          setError('');
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  if (!locked) return <>{children}</>;

  const handleUnlock = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await verifyAppLockPin(pin);
    if (ok) {
      setLocked(false);
      setPin('');
      setError('');
    } else {
      setError('Incorrect PIN. Try again.');
      setPin('');
    }
  };

  return (
    <div className="min-h-dvh aurora-canvas flex items-center justify-center px-5">
      <form
        onSubmit={(e) => void handleUnlock(e)}
        className="w-full max-w-xs card-surface rounded-3xl border border-line p-6 space-y-5 text-center"
      >
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent-ink">
          <Lock className="h-6 w-6" />
        </div>
        <div>
          <h1 className="text-lg font-bold">KhataFlow Locked</h1>
          <p className="text-xs text-ink-muted mt-1">Enter your local PIN to continue.</p>
        </div>
        <Input
          type="password"
          inputMode="numeric"
          autoFocus
          maxLength={6}
          placeholder="••••"
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
          className="text-center text-xl tracking-[0.4em] font-bold"
        />
        {error && <p className="text-xs font-medium text-danger">{error}</p>}
        <Button type="submit" className="w-full min-h-[46px]">
          <Unlock className="h-4 w-4" />
          Unlock
        </Button>
      </form>
    </div>
  );
}
