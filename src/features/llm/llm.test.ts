import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PaymentSource, Transaction } from '../../domain';
import { executeAskQueryLocally } from './executeAskQuery';
import { LLMClientError, requestQuickAddDraft } from './llmClient';
import type { LLMConfig } from './llmConfig';
import { maskSensitiveText } from './maskSensitive';

const enabledConfig: LLMConfig = {
  enabled: true,
  consentAcceptedAt: '2026-12-26T10:00:00.000Z',
  monthlyInsightsEnabled: false,
  backendUrl: 'http://localhost:8000',
  accessToken: 'secret-token',
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('maskSensitiveText (on-device OCR privacy filter)', () => {
  it('masks UPI IDs, card tails, account/long numbers, UTR refs, emails, and phones', () => {
    const raw =
      'Paid Rs 420 to zepto.store@okaxis UTR 436112345678 Card XXXX1234 Acc 1234 5678 9012 3456 Phone +91 9876543210 Email user@example.com';
    const masked = maskSensitiveText(raw);

    expect(masked).not.toContain('okaxis');
    expect(masked).not.toContain('436112345678');
    expect(masked).not.toContain('XXXX1234');
    expect(masked).not.toContain('1234 5678 9012 3456');
    expect(masked).not.toContain('9876543210');
    expect(masked).not.toContain('user@example.com');
    expect(masked).toContain('[REF]');
    expect(masked).toContain('[CARD_OR_ACCT]');
    expect(masked).toContain('[PHONE]');
    expect(masked).toContain('420');
  });
});

describe('executeAskQueryLocally', () => {
  const card: PaymentSource = {
    id: 'card-rupay',
    name: 'RuPay Coral',
    type: 'credit_card',
    statementDay: 14,
    dueDay: 2,
    archived: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };

  const txs: Transaction[] = [
    {
      id: 't1',
      type: 'expense',
      date: '2026-12-05',
      amountPaise: 100000,
      merchant: 'Zepto',
      categoryId: 'cat-groceries',
      paidBy: 'me',
      appId: 'app-gpay',
      sourceId: 'card-rupay',
      splitMode: 'partial',
      sharedPaise: 60000,
      note: '',
      createdAt: '2026-12-05T10:00:00.000Z',
      updatedAt: '2026-12-05T10:00:00.000Z',
    },
    {
      id: 't2',
      type: 'expense',
      date: '2026-12-10',
      amountPaise: 40000,
      merchant: 'Swiggy',
      categoryId: 'cat-food',
      paidBy: 'me',
      appId: 'app-phonepe',
      sourceId: 'card-rupay',
      splitMode: 'only_mine',
      sharedPaise: 0,
      note: '',
      createdAt: '2026-12-10T10:00:00.000Z',
      updatedAt: '2026-12-10T10:00:00.000Z',
    },
  ];

  const categories = [
    { id: 'cat-groceries', name: 'Groceries', archived: false, createdAt: '', updatedAt: '' },
    { id: 'cat-food', name: 'Food & Dining', archived: false, createdAt: '', updatedAt: '' },
  ];

  it('computes category expense in December strictly locally', () => {
    const res = executeAskQueryLocally({
      query: {
        metric: 'my_expense',
        dateFrom: '2026-12-01',
        dateTo: '2026-12-31',
        statementMonth: null,
        category: 'Groceries',
        merchant: null,
        app: null,
        source: null,
        paidBy: null,
        splitOnly: null,
      },
      transactions: txs,
      categories,
      apps: [],
      sources: [card],
      statementMeta: [],
      flatmateName: 'Rohan',
      today: '2026-12-26',
    });
    expect(res.headline).toBe('₹700');
    expect(res.matchedCount).toBe(1);
  });

  it('computes card statement total and running balance locally', () => {
    const stmt = executeAskQueryLocally({
      query: {
        metric: 'card_statement_total',
        dateFrom: null,
        dateTo: null,
        statementMonth: '2026-12',
        category: null,
        merchant: null,
        app: null,
        source: 'RuPay Coral',
        paidBy: null,
        splitOnly: null,
      },
      transactions: txs,
      categories,
      apps: [],
      sources: [card],
      statementMeta: [],
      flatmateName: 'Rohan',
      today: '2026-12-26',
    });
    expect(stmt.headline).toBe('₹1,400');

    const bal = executeAskQueryLocally({
      query: {
        metric: 'flatmate_balance',
        dateFrom: null,
        dateTo: null,
        statementMonth: null,
        category: null,
        merchant: null,
        app: null,
        source: null,
        paidBy: null,
        splitOnly: null,
      },
      transactions: txs,
      categories,
      apps: [],
      sources: [card],
      statementMeta: [],
      flatmateName: 'Rohan',
      today: '2026-12-26',
    });
    expect(bal.headline).toBe('Rohan owes ₹300');
  });
});

describe('llmClient reliability & privacy checks', () => {
  it('blocks requests when LLM is switched off or consent missing', async () => {
    const off: LLMConfig = { ...enabledConfig, enabled: false };
    await expect(
      requestQuickAddDraft(off, {
        text: '420 zepto',
        today: '2026-12-26',
        categories: [],
        apps: [],
        sources: [],
      }),
    ).rejects.toMatchObject({ code: 'disabled' });
  });

  it('handles 429 rate limit and invalid JSON gracefully', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(
        new Response(JSON.stringify({ detail: { message: 'Slow down' } }), { status: 429 }),
      ),
    );
    await expect(
      requestQuickAddDraft(enabledConfig, {
        text: '420 zepto',
        today: '2026-12-26',
        categories: [],
        apps: [],
        sources: [],
      }),
    ).rejects.toBeInstanceOf(LLMClientError);

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(new Response('not-json', { status: 200 })),
    );
    await expect(
      requestQuickAddDraft(enabledConfig, {
        text: '420 zepto',
        today: '2026-12-26',
        categories: [],
        apps: [],
        sources: [],
      }),
    ).rejects.toMatchObject({ code: 'invalid_json' });
  });

  it('validates response schema and sends X-Access-Token header', async () => {
    const mockFetch = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          amount: '420',
          merchant: 'Zepto',
          category: 'Groceries',
          date: '2026-12-26',
          paidBy: 'me',
          app: 'Google Pay',
          source: null,
          splitMode: 'half',
          sharedAmount: null,
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal('fetch', mockFetch);

    const draft = await requestQuickAddDraft(enabledConfig, {
      text: '420 zepto gpay split half',
      today: '2026-12-26',
      categories: ['Groceries'],
      apps: ['Google Pay'],
      sources: ['RuPay Coral'],
    });
    expect(draft.amount).toBe('420');
    expect(draft.source).toBeNull();
    expect(mockFetch).toHaveBeenCalledWith(
      'http://localhost:8000/api/llm/quick-add',
      expect.objectContaining({
        headers: expect.objectContaining({ 'X-Access-Token': 'secret-token' }),
      }),
    );
  });

  it('allows signed-in requests without a manual access token', async () => {
    const mockFetch = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          amount: '420',
          merchant: 'Zepto',
          category: 'Groceries',
          date: '2026-12-26',
          paidBy: 'me',
          app: 'Google Pay',
          source: null,
          splitMode: 'half',
          sharedAmount: null,
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal('fetch', mockFetch);

    const noTokenConfig: LLMConfig = { ...enabledConfig, accessToken: '' };
    const draft = await requestQuickAddDraft(
      noTokenConfig,
      {
        text: '420 zepto gpay cash split half',
        today: '2026-12-26',
        categories: ['Groceries'],
        apps: ['Google Pay'],
        sources: ['Cash wallet'],
      },
      true,
    );
    expect(draft.amount).toBe('420');
    const callInit = mockFetch.mock.calls[0]?.[1] as RequestInit | undefined;
    const headers = (callInit?.headers ?? {}) as Record<string, string>;
    expect(headers['X-Access-Token']).toBeUndefined();
    expect(callInit?.credentials).toBe('include');
  });

  it('rejects unauthenticated requests when access token is missing', async () => {
    const noTokenConfig: LLMConfig = { ...enabledConfig, accessToken: '' };
    await expect(
      requestQuickAddDraft(
        noTokenConfig,
        {
          text: '420 zepto',
          today: '2026-12-26',
          categories: [],
          apps: [],
          sources: [],
        },
        false,
      ),
    ).rejects.toMatchObject({ code: 'missing_token' });
  });
});
