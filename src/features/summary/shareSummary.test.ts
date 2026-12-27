import { describe, expect, it } from 'vitest';
import { computeCalendarMonthSummary, computeRunningBalance, type Transaction } from '../../domain';
import { buildFlatmateShareText } from './shareSummary';

describe('buildFlatmateShareText', () => {
  it('formats shared items, month split net, settlements, and overall balance cleanly', () => {
    const txs: Transaction[] = [
      {
        id: '1',
        type: 'expense',
        date: '2026-12-05',
        amountPaise: 100000,
        merchant: 'Zepto',
        categoryId: 'cat-groceries',
        paidBy: 'me',
        appId: 'app-gpay',
        sourceId: 'card-1',
        splitMode: 'partial',
        sharedPaise: 60000,
        note: '',
        createdAt: '2026-12-05T10:00:00.000Z',
        updatedAt: '2026-12-05T10:00:00.000Z',
      },
      {
        id: '2',
        type: 'expense',
        date: '2026-12-06',
        amountPaise: 40000,
        merchant: 'Swiggy',
        categoryId: 'cat-food',
        paidBy: 'flatmate',
        splitMode: 'half',
        sharedPaise: 40000,
        note: '',
        createdAt: '2026-12-06T10:00:00.000Z',
        updatedAt: '2026-12-06T10:00:00.000Z',
      },
    ];

    const summary = computeCalendarMonthSummary(txs, '2026-12');
    const balance = computeRunningBalance(txs);
    const text = buildFlatmateShareText({
      summary,
      flatmateName: 'Rohan',
      runningBalancePaise: balance,
    });

    expect(text).toContain('KhataFlow · December 2026 (Rohan)');
    expect(text).toContain('Zepto: ₹1,000');
    expect(text).toContain('+₹300');
    expect(text).toContain('Swiggy: ₹400');
    expect(text).toContain('-₹200');
    expect(text).toContain('December 2026 split net: Rohan owes ₹100');
    expect(text).toContain('Overall balance: Rohan owes ₹100');
  });

  it('handles months with no shared items gracefully', () => {
    const summary = computeCalendarMonthSummary([], '2026-12');
    const text = buildFlatmateShareText({
      summary,
      flatmateName: 'Rohan',
      runningBalancePaise: 0,
    });
    expect(text).toContain('No shared expenses this month.');
    expect(text).toContain('All settled up!');
  });
});
