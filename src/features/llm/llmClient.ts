import { z } from 'zod';
import { isValidLocalDate, isValidYearMonth } from '../../domain';
import { buildAuthHeaders, getSessionToken } from '../sync/syncClient';
import type { LLMConfig } from './llmConfig';

const rupeeStrSchema = z
  .string()
  .regex(/^\d+(?:\.\d{1,2})?$/)
  .nullable();

export const quickAddDraftSchema = z.object({
  amount: rupeeStrSchema,
  merchant: z.string().nullable(),
  category: z.string().nullable(),
  date: z
    .string()
    .refine(isValidLocalDate, 'Invalid date')
    .nullable(),
  paidBy: z.enum(['me', 'flatmate']).nullable(),
  app: z.string().nullable(),
  source: z.string().nullable(),
  splitMode: z.enum(['only_mine', 'half', 'partial']).nullable(),
  sharedAmount: rupeeStrSchema,
});

export type QuickAddDraft = z.infer<typeof quickAddDraftSchema>;

export const askDataQuerySchema = z.object({
  metric: z.enum([
    'my_expense',
    'total_paid_by_me',
    'transaction_count',
    'flatmate_balance',
    'card_statement_total',
    'shared_items_count',
  ]),
  dateFrom: z
    .string()
    .refine(isValidLocalDate, 'Invalid dateFrom')
    .nullable(),
  dateTo: z
    .string()
    .refine(isValidLocalDate, 'Invalid dateTo')
    .nullable(),
  statementMonth: z
    .string()
    .refine(isValidYearMonth, 'Invalid statementMonth')
    .nullable(),
  category: z.string().nullable(),
  merchant: z.string().nullable(),
  app: z.string().nullable(),
  source: z.string().nullable(),
  paidBy: z.enum(['me', 'flatmate']).nullable(),
  splitOnly: z.boolean().nullable(),
});

export type AskDataQuery = z.infer<typeof askDataQuerySchema>;

export const insightsResponseSchema = z.object({
  notes: z.array(z.string()).max(5),
});

export type InsightsResponse = z.infer<typeof insightsResponseSchema>;

export const ragChatResponseSchema = z.object({
  answer: z.string().min(1),
  highlights: z.array(z.string()).max(5),
  recommendations: z.array(z.string()).max(5),
});

export type RagChatResponse = z.infer<typeof ragChatResponseSchema>;

export async function requestRagChat(
  config: LLMConfig,
  input: {
    question: string;
    today: string;
    contextChunks: string[];
    history: Array<{ role: 'user' | 'assistant'; text: string }>;
  },
  allowSessionAuth = false,
): Promise<RagChatResponse> {
  return postJson(config, '/api/llm/rag-chat', input, ragChatResponseSchema, 22_000, allowSessionAuth);
}

export class LLMClientError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

function assertReady(config: LLMConfig, allowSessionAuth = false): string {
  if (!config.enabled || !config.consentAcceptedAt) {
    throw new LLMClientError(
      'disabled',
      'AI features are turned off. Enable them in Settings after reading the privacy notice.',
    );
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new LLMClientError('offline', 'You are offline. Manual entry still works normally.');
  }
  const baseUrl = config.backendUrl.trim().replace(/\/+$/, '');
  if (!baseUrl) {
    throw new LLMClientError('missing_url', 'Set your FastAPI backend URL in Settings.');
  }
  const hasToken = Boolean(config.accessToken.trim());
  const hasSession = allowSessionAuth || Boolean(getSessionToken());
  if (!hasToken && !hasSession) {
    throw new LLMClientError(
      'missing_token',
      'Sign in to your account or set your secret access token in Settings.',
    );
  }
  return baseUrl;
}

async function postJson<T>(
  config: LLMConfig,
  path: string,
  body: unknown,
  schema: z.ZodType<T>,
  timeoutMs = 18_000,
  allowSessionAuth = false,
): Promise<T> {
  const baseUrl = assertReady(config, allowSessionAuth);
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);

  const headers: Record<string, string> = buildAuthHeaders({
    'Content-Type': 'application/json',
  });
  if (config.accessToken.trim()) {
    headers['X-Access-Token'] = config.accessToken.trim();
  }

  let response: Response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new LLMClientError('timeout', 'AI request timed out. Your text is kept — try again.');
    }
    throw new LLMClientError(
      'network',
      'Could not reach the AI server. Check it is running and try again.',
    );
  } finally {
    globalThis.clearTimeout(timer);
  }

  if (!response.ok) {
    let serverMessage = '';
    try {
      const errJson = (await response.json()) as { detail?: { message?: string } };
      serverMessage = errJson?.detail?.message ?? '';
    } catch {
      // ignore non-JSON error body
    }
    if (response.status === 401) {
      throw new LLMClientError(
        'unauthorized',
        config.accessToken.trim()
          ? 'Invalid access token. Check Settings.'
          : 'Your session expired. Sign in again or set an access token in Settings.',
      );
    }
    if (response.status === 429) {
      throw new LLMClientError(
        'rate_limited',
        serverMessage || 'Free-tier rate limit reached. Wait a moment and try again.',
      );
    }
    if (response.status === 503) {
      throw new LLMClientError(
        'not_configured',
        serverMessage || 'AI server is not configured yet.',
      );
    }
    throw new LLMClientError(
      'server_error',
      serverMessage || 'AI could not parse that right now. Manual entry still works.',
    );
  }

  let json: unknown;
  try {
    json = await response.json();
  } catch {
    throw new LLMClientError('invalid_json', 'AI returned invalid data. Please try again.');
  }

  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    throw new LLMClientError('invalid_output', 'AI returned an unexpected format. Please try again.');
  }
  return parsed.data;
}

export async function requestQuickAddDraft(
  config: LLMConfig,
  payload: {
    text: string;
    today: string;
    categories: string[];
    apps: string[];
    sources: string[];
  },
  allowSessionAuth = false,
): Promise<QuickAddDraft> {
  return postJson(config, '/api/llm/quick-add', payload, quickAddDraftSchema, 18_000, allowSessionAuth);
}

export async function requestAskQuery(
  config: LLMConfig,
  payload: {
    question: string;
    today: string;
    categories: string[];
    apps: string[];
    sources: string[];
  },
  allowSessionAuth = false,
): Promise<AskDataQuery> {
  return postJson(config, '/api/llm/ask', payload, askDataQuerySchema, 18_000, allowSessionAuth);
}

export async function requestMonthlyInsights(
  config: LLMConfig,
  payload: {
    month: string;
    myExpenseRupees: string;
    totalPaidByMeRupees: string;
    budgetRupees: string | null;
    budgetLeftRupees: string | null;
    sharedBalanceDeltaRupees: string;
    categoryTotals: Array<{ category: string; amountRupees: string }>;
    cardTotalCount: number;
  },
  allowSessionAuth = false,
): Promise<InsightsResponse> {
  if (!config.monthlyInsightsEnabled) {
    throw new LLMClientError('insights_disabled', 'Monthly insights are turned off in Settings.');
  }
  return postJson(config, '/api/llm/insights', payload, insightsResponseSchema, 18_000, allowSessionAuth);
}

export async function checkBackendHealth(
  backendUrl: string,
): Promise<{ ok: boolean; model?: string; configured?: boolean; message: string }> {
  const base = backendUrl.trim().replace(/\/+$/, '');
  if (!base) return { ok: false, message: 'Enter a backend URL first.' };
  try {
    const res = await fetch(`${base}/health`);
    if (!res.ok) return { ok: false, message: `Server returned HTTP ${res.status}.` };
    const data = (await res.json()) as { status?: string; model?: string; configured?: boolean };
    return {
      ok: data.status === 'ok',
      model: data.model,
      configured: data.configured,
      message: data.configured
        ? `Connected (${data.model ?? 'model ready'})`
        : 'Server reachable, but GEMINI_API_KEY / API_ACCESS_TOKEN not configured yet.',
    };
  } catch {
    return { ok: false, message: 'Could not reach server. Make sure FastAPI is running.' };
  }
}
