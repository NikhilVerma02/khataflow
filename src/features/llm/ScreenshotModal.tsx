import { Camera, ShieldCheck, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '../../components/ui';
import { maskSensitiveText } from './maskSensitive';

/**
 * On-device payment screenshot OCR using lazy-loaded Tesseract.js.
 * Always masks account/card/UPI/phone/ref numbers and shows text for user review
 * BEFORE sending anything to the LLM proxy.
 */
export function ScreenshotModal({
  open,
  onClose,
  onUseText,
  initialFile,
}: {
  open: boolean;
  onClose: () => void;
  onUseText: (reviewedMaskedText: string) => void;
  initialFile?: File | null;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [maskedText, setMaskedText] = useState('');
  const [error, setError] = useState('');
  const lastInitialRef = useRef<File | null>(null);

  useEffect(() => {
    if (open && initialFile && initialFile !== lastInitialRef.current) {
      lastInitialRef.current = initialFile;
      void handleFile(initialFile);
    }
  }, [open, initialFile]);

  if (!open) return null;

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setError('');
    setProcessing(true);
    setProgress(5);
    try {
      const { createWorker } = await import('tesseract.js');
      const worker = await createWorker('eng', 1, {
        logger: (m) => {
          if (m.status === 'recognizing text' && typeof m.progress === 'number') {
            setProgress(Math.round(15 + m.progress * 80));
          }
        },
      });
      const result = await worker.recognize(file);
      await worker.terminate();
      const masked = maskSensitiveText(result.data.text).trim();
      setMaskedText(masked);
      setProgress(100);
    } catch {
      setError('Could not read text from this image. Try a clearer screenshot or type manually.');
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="screenshot-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-t-3xl sm:rounded-3xl border border-line bg-surface p-6 space-y-4 float-surface animate-enter"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="screenshot-title" className="text-lg font-bold tracking-[-0.02em]">
              Screenshot to draft
            </h2>
            <p className="text-xs text-ink-muted mt-0.5">
              Text is read on your device with Tesseract.js, then sensitive numbers are masked before review.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close screenshot reader"
            onClick={onClose}
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-ink-muted hover:bg-surface-subtle cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            void handleFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />

        <Button
          variant="secondary"
          className="w-full"
          disabled={processing}
          onClick={() => fileRef.current?.click()}
        >
          <Camera className="h-4 w-4" />
          {processing ? `Reading screenshot… ${progress}%` : 'Choose payment screenshot'}
        </Button>

        {processing && (
          <div className="h-2 w-full rounded-full bg-surface-subtle overflow-hidden">
            <div
              className="h-full bg-accent transition-all duration-200"
              style={{ width: `${progress}%` }}
            />
          </div>
        )}

        {error && <p className="text-xs font-medium text-danger">{error}</p>}

        {maskedText && (
          <div className="space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-accent-ink">
              <ShieldCheck className="h-4 w-4" />
              Review masked text before sending to AI
            </div>
            <textarea
              value={maskedText}
              onChange={(e) => setMaskedText(e.target.value)}
              rows={5}
              className="w-full rounded-2xl border border-line bg-surface-subtle p-3 text-xs text-ink font-mono outline-none focus:border-accent"
            />
          </div>
        )}

        <div className="flex gap-2 pt-1">
          <Button variant="secondary" className="flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button
            className="flex-1"
            disabled={!maskedText.trim() || processing}
            onClick={() => {
              onUseText(maskedText.trim());
              onClose();
            }}
          >
            Send to Quick Add
          </Button>
        </div>
      </div>
    </div>
  );
}
