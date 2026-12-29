import { CheckCircle2, QrCode, ShieldCheck, Trash2, Upload } from 'lucide-react';
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useToast } from '../../components/Toast';
import { Button, Card, Field, Input } from '../../components/ui';
import { formatUserError, updateSettings, type StoredSettings } from '../../data';
import { isValidUpiId, normalizeUpiId } from '../../domain';
import { compressQrImageToDataUrl, decodeUpiQrFromFile } from '../upi/qrTools';

/**
 * Per-user Receive UPI Payments card (Settings).
 * - Each user sets up their OWN receiving UPI ID & optional QR screenshot once.
 * - Uploading a QR screenshot auto-reads the UPI ID locally via BarcodeDetector / jsQR.
 * - Synced privately ONLY to actively connected friends so they can pay splits in 1 tap.
 */
export function UpiReceiveCard({ settings }: { settings?: StoredSettings }) {
  const { showToast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [upiId, setUpiId] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState<string | undefined>(undefined);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [scanNote, setScanNote] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!settings || loaded) return;
    setUpiId(settings.upiId ?? '');
    setQrDataUrl(settings.upiQrDataUrl);
    setLoaded(true);
  }, [settings, loaded]);

  const handleQrUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setBusy(true);
    setError('');
    setScanNote('');
    try {
      // Strictly validate that the uploaded image actually contains a valid UPI receive QR
      const decoded = await decodeUpiQrFromFile(file);
      if (!decoded?.upiId) {
        setError(
          'This is not a valid UPI receive QR code. Please upload a valid PhonePe, GPay, Paytm, or BHIM QR screenshot to receive money.',
        );
        return;
      }
      const compressed = await compressQrImageToDataUrl(file);
      setQrDataUrl(compressed);
      setUpiId(decoded.upiId);
      setScanNote(`Verified UPI QR! Detected ID: ${decoded.upiId}`);
    } catch (err) {
      setError(formatUserError(err, 'Could not process that QR image.'));
    } finally {
      setBusy(false);
    }
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    const cleaned = normalizeUpiId(upiId);
    if (cleaned && !isValidUpiId(cleaned)) {
      setError('Enter a valid UPI ID (for example: nikhil@ybl or 9876543210@okaxis).');
      return;
    }

    setBusy(true);
    try {
      await updateSettings({
        upiId: cleaned || undefined,
        upiQrDataUrl: qrDataUrl || undefined,
      });
      showToast({
        message: 'Receive UPI profile saved! Connected friends will see it when settling up.',
        tone: 'success',
      });
    } catch (err) {
      setError(formatUserError(err, 'Could not save UPI settings.'));
    } finally {
      setBusy(false);
    }
  };

  const handleClear = async () => {
    setBusy(true);
    setError('');
    setScanNote('');
    try {
      setUpiId('');
      setQrDataUrl(undefined);
      await updateSettings({ upiId: '', upiQrDataUrl: '' });
      showToast({ message: 'Removed your receive UPI details', tone: 'success' });
    } catch (err) {
      setError(formatUserError(err, 'Could not clear UPI settings.'));
    } finally {
      setBusy(false);
    }
  };

  const isConfigured = Boolean(upiId.trim() || qrDataUrl);

  return (
    <Card className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold inline-flex items-center gap-2">
            <QrCode className="h-4 w-4 text-accent-ink" />
            Receive UPI Payments (For Friends to Pay You)
          </h2>
          <p className="text-xs text-ink-muted mt-0.5">
            Upload <strong>your own</strong> PhonePe / GPay / Paytm receive QR or enter your UPI ID once. When connected friends owe you, they get a 1-tap <strong>Pay via UPI</strong> button and your QR automatically.
          </p>
        </div>
        <span
          className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
            isConfigured ? 'bg-accent-soft text-accent-ink' : 'bg-surface-subtle text-ink-muted'
          }`}
        >
          {isConfigured ? 'Ready' : 'Optional'}
        </span>
      </div>

      <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
        <div className="grid sm:grid-cols-[1fr_auto] gap-4 items-start">
          <div className="space-y-3">
            <Field
              label="Your UPI ID"
              htmlFor="my-upi-id"
              hint="Public receive handle only — never enter a UPI PIN, card number, or password."
            >
              <Input
                id="my-upi-id"
                placeholder="e.g. nikhil@ybl or 9876543210@okaxis"
                value={upiId}
                onChange={(e) => {
                  setUpiId(e.target.value);
                  if (error) setError('');
                }}
              />
            </Field>

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() => fileRef.current?.click()}
              >
                <Upload className="h-4 w-4" />
                {qrDataUrl ? 'Replace QR screenshot' : 'Upload QR screenshot'}
              </Button>
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => void handleQrUpload(e)}
                className="hidden"
                aria-label="Upload your UPI QR screenshot"
              />
              {qrDataUrl && (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => {
                    setQrDataUrl(undefined);
                    setScanNote('');
                  }}
                >
                  Remove QR
                </Button>
              )}
            </div>

            {scanNote && (
              <p className="inline-flex items-center gap-1.5 text-xs font-medium text-accent-ink">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                {scanNote}
              </p>
            )}
          </div>

          {qrDataUrl && (
            <div className="rounded-2xl border border-line bg-white p-2.5 w-36 mx-auto sm:mx-0 shadow-xs">
              <img
                src={qrDataUrl}
                alt="Your uploaded UPI receive QR code"
                className="w-full h-auto rounded-lg object-contain"
              />
              <p className="text-[10px] text-center text-slate-600 font-medium mt-1.5">
                Preview
              </p>
            </div>
          )}
        </div>

        <p className="rounded-xl bg-surface-subtle/80 border border-line px-3 py-2 text-[11px] text-ink-muted inline-flex items-start gap-2 w-full">
          <ShieldCheck className="h-4 w-4 shrink-0 text-accent-ink mt-0.5" />
          <span>
            QR scanning runs 100% offline in your browser. Your UPI ID &amp; QR are shared <strong>only with accepted connected friends</strong> — never publicly.
          </span>
        </p>

        {error && (
          <p role="alert" className="text-xs font-medium text-danger">
            {error}
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy}>
            {busy ? 'Saving…' : 'Save receive UPI profile'}
          </Button>
          {(settings?.upiId || settings?.upiQrDataUrl) && (
            <Button
              type="button"
              variant="danger"
              disabled={busy}
              onClick={() => void handleClear()}
            >
              <Trash2 className="h-4 w-4" />
              Clear
            </Button>
          )}
        </div>
      </form>
    </Card>
  );
}
