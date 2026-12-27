const STORAGE_KEY = 'khataflow.llm.config.v1';

export interface LLMConfig {
  /** Off by default until the user reads the privacy notice and opts in. */
  enabled: boolean;
  /** ISO timestamp when the user accepted the Google free-tier data notice. */
  consentAcceptedAt: string | null;
  /** Separate opt-in for monthly insights (aggregated totals only). Off by default. */
  monthlyInsightsEnabled: boolean;
  /** FastAPI proxy base URL (e.g. http://localhost:8000 or https://api.example.com). */
  backendUrl: string;
  /** Secret access token sent as X-Access-Token. Never stored inside JSON backups. */
  accessToken: string;
}

const DEFAULT_BACKEND_URL = (
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() || 'http://localhost:8000'
).replace(/\/+$/, '');

export const DEFAULT_LLM_CONFIG: LLMConfig = {
  enabled: false,
  consentAcceptedAt: null,
  monthlyInsightsEnabled: false,
  backendUrl: DEFAULT_BACKEND_URL,
  accessToken: '',
};

export function loadLLMConfig(): LLMConfig {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_LLM_CONFIG };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_LLM_CONFIG };
    const parsed = JSON.parse(raw) as Partial<LLMConfig>;
    return {
      enabled: Boolean(parsed.enabled && parsed.consentAcceptedAt),
      consentAcceptedAt: typeof parsed.consentAcceptedAt === 'string' ? parsed.consentAcceptedAt : null,
      monthlyInsightsEnabled: Boolean(parsed.monthlyInsightsEnabled),
      backendUrl: typeof parsed.backendUrl === 'string' ? parsed.backendUrl : DEFAULT_LLM_CONFIG.backendUrl,
      accessToken: typeof parsed.accessToken === 'string' ? parsed.accessToken : '',
    };
  } catch {
    return { ...DEFAULT_LLM_CONFIG };
  }
}

export function saveLLMConfig(config: LLMConfig): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const safe: LLMConfig = {
    ...config,
    enabled: Boolean(config.enabled && config.consentAcceptedAt),
    backendUrl: config.backendUrl.trim().replace(/\/+$/, ''),
  };
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(safe));
}
