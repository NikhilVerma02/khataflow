import {
  Bot,
  ChevronDown,
  ChevronUp,
  Lightbulb,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  getSettings,
  listCardStatementMeta,
  listCategories,
  listPaymentApps,
  listPaymentSources,
  listPeople,
  listRecurringExpenses,
  listSavingsGoals,
  listTransactions,
} from '../../data';
import { getTodayLocalDate } from '../../domain';
import { fetchAdminOverview, fetchAdminUsers } from '../admin/adminClient';
import { useAuth } from '../auth/AuthContext';
import { requestRagChat } from '../llm/llmClient';
import { loadLLMConfig } from '../llm/llmConfig';
import {
  answerLocallyWithRag,
  buildRagChunks,
  retrieveRelevantChunks,
  type RagAdminStats,
  type RagChunk,
  type RagSnapshot,
} from './localRag';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  highlights?: string[];
  recommendations?: string[];
  sources?: RagChunk[];
  mode?: 'gemini' | 'local';
  fallbackNote?: string;
}

const SUGGESTIONS = [
  'Analyze my spending',
  'Give me savings recommendations',
  'Where do I spend most?',
  'Upcoming card bills',
  'Who owes me money?',
  'How much budget is left?',
] as const;

async function loadRagSnapshot(
  isAdmin: boolean,
  serverUrl: string,
): Promise<RagSnapshot> {
  const today = getTodayLocalDate();
  const [
    transactions,
    categories,
    apps,
    sources,
    people,
    statementMeta,
    recurring,
    goals,
    settings,
  ] = await Promise.all([
    listTransactions(),
    listCategories({ includeArchived: true }),
    listPaymentApps({ includeArchived: true }),
    listPaymentSources({ includeArchived: true }),
    listPeople({ includeArchived: true }),
    listCardStatementMeta(),
    listRecurringExpenses(),
    listSavingsGoals(),
    getSettings(),
  ]);

  let adminStats: RagAdminStats | null = null;
  if (isAdmin && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
    try {
      const [ov, users] = await Promise.all([
        fetchAdminOverview(serverUrl),
        fetchAdminUsers(serverUrl),
      ]);
      adminStats = { ...ov, userEmails: users.map((u) => u.email) };
    } catch {
      // Ignore silently if offline or unreachable
    }
  }

  return {
    today,
    transactions,
    categories,
    apps,
    sources,
    people,
    statementMeta,
    recurring,
    goals,
    settings,
    adminStats,
  };
}

function WelcomeMessage(): ChatMessage {
  return {
    id: 'welcome',
    role: 'assistant',
    text: 'Hi! I’m your KhataFlow AI finance assistant. Ask anything about your expenses, splits, budgets, or credit card bills — or tap “Analyze my spending” for personalized recommendations.',
    mode: 'local',
  };
}

/**
 * Floating bottom-right RAG Chatbot toggle button + pop-up window.
 * - Uses Gemini free tier with retrieved anonymized RAG chunks when AI is enabled in Settings.
 * - Seamlessly falls back to the private offline local RAG engine & recommendations advisor.
 */
export function FinanceChatbot() {
  const { user, serverUrl } = useAuth();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [aiReady, setAiReady] = useState(() => {
    const cfg = loadLLMConfig();
    return Boolean(cfg.enabled && cfg.consentAcceptedAt && (cfg.accessToken.trim() || user));
  });
  const [messages, setMessages] = useState<ChatMessage[]>(() => [WelcomeMessage()]);
  const [expandedSourcesId, setExpandedSourcesId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const cfg = loadLLMConfig();
    setAiReady(Boolean(cfg.enabled && cfg.consentAcceptedAt && (cfg.accessToken.trim() || user)));
    window.setTimeout(() => inputRef.current?.focus(), 80);
  }, [open, user]);

  useEffect(() => {
    if (!open) return;
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, busy, open]);

  const askQuestion = async (rawQuestion: string) => {
    const question = rawQuestion.trim();
    if (!question || busy) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: question,
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setBusy(true);

    try {
      const snap = await loadRagSnapshot(Boolean(user?.isAdmin), serverUrl);
      const cfg = loadLLMConfig();
      const canUseGemini = Boolean(
        cfg.enabled &&
          cfg.consentAcceptedAt &&
          (cfg.accessToken.trim() || user) &&
          cfg.backendUrl.trim() &&
          (typeof navigator === 'undefined' || navigator.onLine !== false),
      );

      if (canUseGemini) {
        const cloudChunks = buildRagChunks(snap, { anonymizeForCloud: true });
        const retrieved = retrieveRelevantChunks(cloudChunks, question, 14);
        try {
          const res = await requestRagChat(
            cfg,
            {
              question,
              today: snap.today,
              contextChunks: retrieved.map((c) => `${c.title}: ${c.text}`),
              history: nextHistory
                .filter((m) => m.id !== 'welcome')
                .slice(-6)
                .map((m) => ({ role: m.role, text: m.text.slice(0, 500) })),
            },
            Boolean(user),
          );
          setMessages((prev) => [
            ...prev,
            {
              id: `a-${Date.now()}`,
              role: 'assistant',
              text: res.answer,
              highlights: res.highlights,
              recommendations: res.recommendations,
              sources: retrieved,
              mode: 'gemini',
            },
          ]);
          return;
        } catch (err) {
          const reason = err instanceof Error ? err.message : 'AI unavailable right now.';
          const fallback = answerLocallyWithRag(
            snap,
            question,
            `Answered locally (${reason})`,
          );
          setMessages((prev) => [
            ...prev,
            {
              id: `a-${Date.now()}`,
              role: 'assistant',
              text: fallback.answer,
              highlights: fallback.highlights,
              recommendations: fallback.recommendations,
              sources: fallback.sources,
              mode: 'local',
              fallbackNote: fallback.fallbackNote,
            },
          ]);
          return;
        }
      }

      // 100% private local RAG answer & recommendations
      const localAns = answerLocallyWithRag(snap, question);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: localAns.answer,
          highlights: localAns.highlights,
          recommendations: localAns.recommendations,
          sources: localAns.sources,
          mode: 'local',
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: 'Sorry, I couldn’t read your local expense data right now. Please try again.',
          mode: 'local',
        },
      ]);
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void askQuestion(input);
  };

  return (
    <>
      {/* Pop-up RAG Chat Window */}
      {open && (
        <section
          role="dialog"
          aria-label="KhataFlow AI assistant"
          className="fixed right-3 bottom-24 lg:right-6 lg:bottom-24 z-40 w-[calc(100vw-1.5rem)] sm:w-[400px] h-[min(560px,calc(100dvh-8.5rem))] rounded-3xl border border-line-strong bg-surface-elevated shadow-2xl flex flex-col overflow-hidden animate-enter"
        >
          {/* Header */}
          <div className="hero-vault px-4 py-3.5 flex items-center justify-between gap-2 shrink-0 border-b border-white/10">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/15 border border-white/20">
                <Sparkles className="h-4 w-4 text-teal-200" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <p className="text-sm font-bold text-white leading-none">KhataFlow AI</p>
                  <span className="rounded-full bg-teal-400/20 border border-teal-300/30 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-teal-200">
                    {aiReady ? 'Gemini RAG' : 'Local RAG'}
                  </span>
                </div>
                <p className="text-[11px] text-teal-100/75 truncate mt-1">
                  {aiReady ? (
                    'Powered by your data + Gemini free tier'
                  ) : (
                    <>
                      Private offline mode ·{' '}
                      <Link
                        to="/settings"
                        onClick={() => setOpen(false)}
                        className="underline font-semibold text-teal-200 hover:text-white"
                      >
                        Turn on Gemini
                      </Link>
                    </>
                  )}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                title="Clear chat"
                aria-label="Clear chat"
                onClick={() => setMessages([WelcomeMessage()])}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-white/75 hover:bg-white/15 hover:text-white cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                title="Close chat"
                aria-label="Close AI chat"
                onClick={() => setOpen(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-white/80 hover:bg-white/15 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Messages area */}
          <div ref={scrollRef} className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-canvas/50">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed ${
                    m.role === 'user'
                      ? 'bg-accent text-accent-contrast rounded-br-md font-medium shadow-sm'
                      : 'bg-surface border border-line text-ink rounded-bl-md shadow-xs space-y-2.5'
                  }`}
                >
                  <p>{m.text}</p>

                  {m.highlights && m.highlights.length > 0 && (
                    <ul className="space-y-1 pt-1.5 border-t border-line text-xs text-ink-muted">
                      {m.highlights.map((h, i) => (
                        <li key={i} className="flex items-start gap-1.5">
                          <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-accent shrink-0" />
                          <span>{h}</span>
                        </li>
                      ))}
                    </ul>
                  )}

                  {m.recommendations && m.recommendations.length > 0 && (
                    <div className="rounded-xl bg-accent-soft/55 border border-accent/25 p-2.5 space-y-1.5">
                      <p className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-accent-ink">
                        <Lightbulb className="h-3 w-3" />
                        AI recommendations
                      </p>
                      <ul className="space-y-1 text-[11px] text-ink leading-snug">
                        {m.recommendations.map((rec, i) => (
                          <li key={i} className="flex items-start gap-1.5">
                            <span className="text-accent-ink font-bold">•</span>
                            <span>{rec}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {m.fallbackNote && (
                    <p className="text-[10px] text-warn font-medium">{m.fallbackNote}</p>
                  )}

                  {m.sources && m.sources.length > 0 && (
                    <div className="pt-0.5">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedSourcesId((prev) => (prev === m.id ? null : m.id))
                        }
                        className="inline-flex items-center gap-1 text-[10px] font-semibold text-ink-soft hover:text-accent-ink cursor-pointer"
                      >
                        {m.sources.length} data {m.sources.length === 1 ? 'source' : 'sources'} used
                        {expandedSourcesId === m.id ? (
                          <ChevronUp className="h-3 w-3" />
                        ) : (
                          <ChevronDown className="h-3 w-3" />
                        )}
                      </button>
                      {expandedSourcesId === m.id && (
                        <div className="mt-1.5 space-y-1 max-h-28 overflow-y-auto pr-1">
                          {m.sources.map((src) => (
                            <p
                              key={src.id}
                              className="rounded-lg bg-surface-subtle px-2 py-1 text-[10px] text-ink-muted"
                            >
                              <strong className="text-ink">{src.title}:</strong> {src.text}
                            </p>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}

            {busy && (
              <div className="flex items-start">
                <div className="rounded-2xl rounded-bl-md bg-surface border border-line px-4 py-3 flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-accent animate-bounce" />
                  <span className="h-2 w-2 rounded-full bg-accent animate-bounce [animation-delay:120ms]" />
                  <span className="h-2 w-2 rounded-full bg-accent animate-bounce [animation-delay:240ms]" />
                </div>
              </div>
            )}
          </div>

          {/* Quick prompts */}
          <div className="px-3 py-2 border-t border-line bg-surface flex gap-1.5 overflow-x-auto shrink-0">
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                type="button"
                disabled={busy}
                onClick={() => void askQuestion(s)}
                className="shrink-0 rounded-full border border-line bg-surface-subtle px-2.5 py-1 text-[11px] font-medium text-ink-muted hover:border-accent/45 hover:text-accent-ink hover:bg-accent-soft/40 transition-colors cursor-pointer disabled:opacity-50"
              >
                {s}
              </button>
            ))}
          </div>

          {/* Input bar */}
          <form
            onSubmit={handleSubmit}
            className="p-3 border-t border-line bg-surface flex items-center gap-2 shrink-0"
          >
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about your spends, splits, bills…"
              aria-label="Ask KhataFlow AI"
              className="flex-1 min-h-[42px] rounded-xl border border-line bg-surface-subtle px-3.5 text-sm text-ink placeholder:text-ink-soft outline-none focus:border-accent focus:bg-surface"
            />
            <button
              type="submit"
              disabled={busy || !input.trim()}
              aria-label="Send message"
              className="inline-flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-accent to-teal-500 text-accent-contrast btn-glow transition-transform active:scale-95 disabled:opacity-45 cursor-pointer"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </section>
      )}

      {/* Floating Bottom-Right Toggle Button */}
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={open ? 'Close AI assistant' : 'Open AI finance assistant'}
        title="Ask KhataFlow AI"
        className={`fixed right-4 bottom-24 lg:right-6 lg:bottom-6 z-40 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-[#0f766e] via-teal-500 to-indigo-500 text-white float-surface transition-all duration-200 hover:scale-105 active:scale-95 cursor-pointer ${
          open ? 'ring-4 ring-accent-soft' : ''
        }`}
      >
        {open ? (
          <X className="h-6 w-6 stroke-[2.4]" />
        ) : (
          <span className="relative flex items-center justify-center">
            <Bot className="h-6 w-6" />
            <span className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-amber-300 ring-2 ring-[#0f766e] animate-pulse-soft" />
          </span>
        )}
      </button>
    </>
  );
}
