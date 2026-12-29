import { Mic, MicOff } from 'lucide-react';
import { useRef, useState } from 'react';
import { useToast } from '../../components/Toast';

interface SpeechRecognitionResultLike {
  0: { transcript: string };
}
interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}
interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

/**
 * Free Hinglish/English voice input using the browser's built-in Web Speech API ($0).
 * Falls back gracefully with a short message when unsupported.
 */
export function VoiceMicButton({ onTranscript }: { onTranscript: (text: string) => void }) {
  const { showToast } = useToast();
  const [listening, setListening] = useState(false);
  const recRef = useRef<SpeechRecognitionLike | null>(null);

  const toggle = () => {
    if (listening && recRef.current) {
      recRef.current.stop();
      setListening(false);
      return;
    }

    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) {
      showToast({
        message: 'Voice input is not supported in this browser. Try Chrome on Android/desktop.',
      });
      return;
    }

    const rec = new Ctor();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (e) => {
      const text = e.results[0]?.[0]?.transcript?.trim();
      if (text) onTranscript(text);
    };
    rec.onerror = () => {
      setListening(false);
      showToast({ message: 'Could not hear clearly. Please try again or type it.' });
    };
    rec.onend = () => setListening(false);

    recRef.current = rec;
    setListening(true);
    try {
      rec.start();
    } catch {
      setListening(false);
    }
  };

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={listening ? 'Stop voice input' : 'Voice Quick Add'}
      title={listening ? 'Listening… tap to stop' : 'Speak expense (English / Hinglish)'}
      className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition-all cursor-pointer ${
        listening
          ? 'border-danger bg-danger-soft text-danger animate-pulse'
          : 'border-line bg-surface text-ink-muted hover:text-accent-ink hover:border-accent/40'
      }`}
    >
      {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
    </button>
  );
}
