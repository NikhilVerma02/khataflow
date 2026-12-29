import { KeyRound, Laptop, Lock, ShieldCheck, Trash2, Upload } from 'lucide-react';
import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { useToast } from '../../components/Toast';
import { Button, Card, Field, Input } from '../../components/ui';
import {
  createBackupPayload,
  formatUserError,
  parseAndValidateBackup,
  restoreFromBackup,
  triggerFileDownload,
} from '../../data';
import { useAuth } from '../auth/AuthContext';
import {
  listActiveSessions,
  revokeActiveSession,
  type ActiveSessionDevice,
} from '../sync/syncClient';
import {
  clearAppLockPin,
  getAppLockIdleMinutes,
  hasAppLockPin,
  saveAppLockPin,
  setAppLockIdleMinutes,
} from './AppLockGuard';
import { decryptBackupJson, encryptBackupJson } from './encryptedBackup';

export function SecuritySettingsCard() {
  const { showToast } = useToast();
  const { user, serverUrl } = useAuth();
  const restoreRef = useRef<HTMLInputElement>(null);

  const [backupPw, setBackupPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Local PIN lock state
  const [pinEnabled, setPinEnabled] = useState(() => hasAppLockPin());
  const [newPin, setNewPin] = useState('');
  const [idleMinutes, setIdleMinutes] = useState(() => getAppLockIdleMinutes());

  // Active server devices
  const [sessions, setSessions] = useState<ActiveSessionDevice[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(false);

  const refreshSessions = async () => {
    if (!user) return;
    setLoadingSessions(true);
    try {
      const list = await listActiveSessions(serverUrl);
      setSessions(list);
    } catch {
      // silent when offline
    } finally {
      setLoadingSessions(false);
    }
  };

  useEffect(() => {
    if (user) void refreshSessions();
  }, [user, serverUrl]);

  const handleEncryptedExport = async () => {
    setError('');
    if (backupPw.length < 6) {
      setError('Enter a backup password (at least 6 characters).');
      return;
    }
    setBusy(true);
    try {
      const payload = await createBackupPayload();
      const enc = await encryptBackupJson(JSON.stringify(payload), backupPw);
      triggerFileDownload(enc, `khataflow-backup.kfbak`, 'application/json');
      showToast({ message: 'Encrypted .kfbak backup downloaded!', tone: 'success' });
    } catch (err) {
      setError(formatUserError(err, 'Could not encrypt backup.'));
    } finally {
      setBusy(false);
    }
  };

  const handleEncryptedRestore = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    if (!backupPw) {
      setError('Enter your backup password above before restoring a .kfbak file.');
      return;
    }
    setBusy(true);
    try {
      const text = await file.text();
      const plain = await decryptBackupJson(text, backupPw);
      const validated = parseAndValidateBackup(plain);
      await restoreFromBackup(validated);
      showToast({ message: 'Encrypted backup restored safely!', tone: 'success' });
    } catch (err) {
      setError(formatUserError(err, 'Could not decrypt or restore backup.'));
    } finally {
      setBusy(false);
    }
  };

  const handleSetPin = async () => {
    setError('');
    try {
      await saveAppLockPin(newPin);
      setAppLockIdleMinutes(idleMinutes);
      setPinEnabled(true);
      setNewPin('');
      showToast({ message: 'Local PIN app lock enabled!', tone: 'success' });
    } catch (err) {
      setError(formatUserError(err, 'Enter a 4–6 digit PIN.'));
    }
  };

  const handleClearPin = () => {
    clearAppLockPin();
    setPinEnabled(false);
    showToast({ message: 'Local PIN lock removed', tone: 'success' });
  };

  const handleRevoke = async (sessionId: string) => {
    if (!user) return;
    try {
      await revokeActiveSession(serverUrl, sessionId, user.csrfToken);
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
      showToast({ message: 'Device signed out', tone: 'success' });
    } catch (err) {
      showToast({ message: formatUserError(err, 'Could not revoke device.'), tone: 'danger' });
    }
  };

  return (
    <Card className="space-y-5">
      <div>
        <h2 className="text-base font-semibold inline-flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-accent-ink" />
          Security: Encrypted Backups, PIN Lock &amp; Devices
        </h2>
        <p className="text-xs text-ink-muted mt-0.5">
          AES-256-GCM password-encrypted backups (safe for Google Drive / WhatsApp), optional local PIN lock, and per-device sign-out.
        </p>
      </div>

      {/* Encrypted Backup */}
      <div className="rounded-2xl bg-surface-subtle/60 border border-line p-4 space-y-3">
        <p className="text-xs font-bold uppercase tracking-wide text-ink-soft inline-flex items-center gap-1.5">
          <KeyRound className="h-3.5 w-3.5" />
          Encrypted Backup (.kfbak)
        </p>
        <Field label="Backup password (min 6 characters)" htmlFor="enc-backup-pw">
          <Input
            id="enc-backup-pw"
            type="password"
            placeholder="Never forgotten — not stored anywhere"
            value={backupPw}
            onChange={(e) => setBackupPw(e.target.value)}
          />
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy} onClick={() => void handleEncryptedExport()}>
            <Lock className="h-4 w-4" />
            Export .kfbak
          </Button>
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => restoreRef.current?.click()}
          >
            <Upload className="h-4 w-4" />
            Restore .kfbak
          </Button>
          <input
            ref={restoreRef}
            type="file"
            accept=".kfbak,application/json"
            onChange={(e) => void handleEncryptedRestore(e)}
            className="hidden"
          />
        </div>
      </div>

      {/* Local PIN Lock */}
      <div className="rounded-2xl bg-surface-subtle/60 border border-line p-4 space-y-3">
        <div className="flex items-center justify-between">
          <p className="text-xs font-bold uppercase tracking-wide text-ink-soft inline-flex items-center gap-1.5">
            <Lock className="h-3.5 w-3.5" />
            Local PIN App Lock
          </p>
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
              pinEnabled ? 'bg-accent-soft text-accent-ink' : 'bg-surface text-ink-soft border border-line'
            }`}
          >
            {pinEnabled ? 'Active' : 'Off'}
          </span>
        </div>
        <div className="grid sm:grid-cols-[1fr_130px_auto] gap-2 items-end">
          <Field label={pinEnabled ? 'Change PIN (4–6 digits)' : 'Set PIN (4–6 digits)'} htmlFor="app-lock-pin">
            <Input
              id="app-lock-pin"
              type="password"
              inputMode="numeric"
              maxLength={6}
              placeholder="••••"
              value={newPin}
              onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
            />
          </Field>
          <Field label="Idle (min)" htmlFor="app-lock-idle">
            <Input
              id="app-lock-idle"
              type="number"
              min={1}
              max={60}
              value={idleMinutes}
              onChange={(e) => setIdleMinutes(Number(e.target.value) || 5)}
            />
          </Field>
          <Button variant="secondary" onClick={() => void handleSetPin()}>
            Save PIN
          </Button>
        </div>
        {pinEnabled && (
          <Button variant="danger" className="min-h-[36px] text-xs px-3" onClick={handleClearPin}>
            Disable PIN lock
          </Button>
        )}
      </div>

      {/* Active Devices */}
      {user && (
        <div className="rounded-2xl bg-surface-subtle/60 border border-line p-4 space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold uppercase tracking-wide text-ink-soft inline-flex items-center gap-1.5">
              <Laptop className="h-3.5 w-3.5" />
              Active Signed-In Devices
            </p>
            <button
              type="button"
              onClick={() => void refreshSessions()}
              className="text-[11px] font-semibold text-accent-ink hover:underline cursor-pointer"
            >
              {loadingSessions ? 'Loading…' : 'Refresh'}
            </button>
          </div>
          {sessions.length === 0 ? (
            <p className="text-xs text-ink-muted">No session info loaded yet.</p>
          ) : (
            <div className="space-y-2">
              {sessions.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface px-3 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-ink truncate">
                      {s.deviceLabel}{' '}
                      {s.isCurrent && (
                        <span className="ml-1 rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-bold text-accent-ink">
                          This device
                        </span>
                      )}
                    </p>
                    <p className="text-[11px] text-ink-soft mt-0.5">
                      Last active: {s.lastUsedAt.slice(0, 10)}
                    </p>
                  </div>
                  {!s.isCurrent && (
                    <button
                      type="button"
                      onClick={() => void handleRevoke(s.id)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-soft hover:bg-danger-soft hover:text-danger cursor-pointer"
                      aria-label={`Revoke ${s.deviceLabel}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {error && (
        <p role="alert" className="text-xs font-medium text-danger">
          {error}
        </p>
      )}
    </Card>
  );
}
