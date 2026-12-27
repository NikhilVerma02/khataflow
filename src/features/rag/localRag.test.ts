import { describe, expect, it } from 'vitest';
import {
  answerLocallyWithRag,
  buildRagChunks,
  retrieveRelevantChunks,
  type RagSnapshot,
} from './localRag';

function makeSnapshot(): RagSnapshot {
  const now = '2026-12-27T10:00:00Z';
  return {
    today: '2026-12-27',
    settings: {
      monthlyBudgetPaise: 1000000, // ₹10,000
      flatmateName: 'Ashu',
      theme: 'dark',
    },
    categories: [
      { id: 'cat-groc', name: 'Groceries', archived: false, monthlyLimitPaise: 300000, createdAt: now, updatedAt: now },
      { id: 'cat-food', name: 'Food & Dining', archived: false, createdAt: now, updatedAt: now },
    ],
    apps: [{ id: 'app-gpay', name: 'Google Pay', archived: false, createdAt: now, updatedAt: now }],
    sources: [
      {
        id: 'src-rupay',
        name: 'RuPay Coral',
        type: 'credit_card',
        statementDay: 14,
        dueDay: 2,
        archived: false,
        createdAt: now,
        updatedAt: now,
      },
    ],
    people: [
      {
        id: 'person-ashu',
        name: 'Ashu',
        note: 'Flatmate',
        archived: false,
        createdAt: now,
        updatedAt: now,
      },
    ],
    statementMeta: [],
    recurring: [],
    goals: [],
    transactions: [
      {
        id: 'tx-1',
        type: 'expense',
        date: '2026-12-20',
        amountPaise: 400000, // ₹4,000
        merchant: 'Zepto',
        categoryId: 'cat-groc',
        paidBy: 'me',
        appId: 'app-gpay',
        sourceId: 'src-rupay',
        splitMode: 'half',
        sharedPaise: 400000, // my expense ₹2,000, Ashu owes ₹2,000
        splitWithId: 'person-ashu',
        note: 'Monthly veggies',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'tx-2',
        type: 'expense',
        date: '2026-12-22',
        amountPaise: 250000, // ₹2,500
        merchant: 'Swiggy',
        categoryId: 'cat-food',
        paidBy: 'me',
        appId: 'app-gpay',
        sourceId: 'src-rupay',
        splitMode: 'only_mine',
        sharedPaise: 0,
        note: 'Dinner',
        createdAt: now,
        updatedAt: now,
      },
    ],
  };
}

describe('localRag', () => {
  it('anonymizes split partner names when preparing chunks for Gemini free tier', () => {
    const snap = makeSnapshot();
    const cloudChunks = buildRagChunks(snap, { anonymizeForCloud: true });
    const joined = cloudChunks.map((c) => c.text).join('\n');
    expect(joined).not.toContain('Ashu');

    const localChunks = buildRagChunks(snap, { anonymizeForCloud: false });
    expect(localChunks.map((c) => c.text).join('\n')).toContain('Ashu');
  });

  it('retrieves relevant transaction chunks for merchant queries', () => {
    const snap = makeSnapshot();
    const chunks = buildRagChunks(snap);
    const hits = retrieveRelevantChunks(chunks, 'How much did I spend on Zepto?', 10);
    expect(hits.some((h) => h.id === 'tx-1')).toBe(true);
  });

  it('answers spending, split balance, card bill, and recommendation queries accurately', () => {
    const snap = makeSnapshot();

    const zeptoAns = answerLocallyWithRag(snap, 'How much on Zepto?');
    expect(zeptoAns.answer).toContain('₹2,000');
    expect(zeptoAns.answer).toContain('Zepto');

    const balanceAns = answerLocallyWithRag(snap, 'Who owes me money?');
    expect(balanceAns.answer).toContain('₹2,000');
    expect(balanceAns.highlights.join(' ')).toContain('Ashu');

    const analysisAns = answerLocallyWithRag(snap, 'Analyze my spending and give recommendations');
    expect(analysisAns.answer).toContain('₹4,500');
    expect(analysisAns.recommendations.length).toBeGreaterThan(0);

    const cardAns = answerLocallyWithRag(snap, 'What are my upcoming credit card bills?');
    expect(cardAns.answer).toContain('₹6,500');
    expect(cardAns.highlights.join(' ')).toContain('RuPay Coral');
  });

  it('handles greetings, admin user counts, and unmatched prompts distinctly', () => {
    const snap = makeSnapshot();
    snap.adminStats = {
      users: 3,
      sessions: 2,
      transactions: 14,
      sharedEntries: 4,
      connections: 1,
      paymentSources: 2,
      paymentApps: 3,
      categories: 5,
      recurringExpenses: 1,
      savingsGoals: 1,
      userEmails: ['admin', 'nikhil@example.com', 'ashu@example.com'],
    };

    const hi = answerLocallyWithRag(snap, 'Hi');
    expect(hi.answer).toContain('3 registered users');
    expect(hi.answer).not.toContain('don’t have any expenses');

    const usersAns = answerLocallyWithRag(snap, 'How many users I have for now?');
    expect(usersAns.answer).toContain('3 registered users');
    expect(usersAns.highlights.join(' ')).toContain('nikhil@example.com');

    const other = answerLocallyWithRag(snap, 'What is the weather in Goa?');
    expect(other.answer).toContain('didn’t find a specific match');
    expect(other.answer).not.toContain('don’t have any expenses');
  });
});
