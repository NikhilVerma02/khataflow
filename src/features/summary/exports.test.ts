import { describe, expect, it } from 'vitest';
import { computeCalendarMonthSummary, type Transaction } from '../../domain';
import { buildCalendarMonthCsv, sanitizeCsvCell } from './exports';

describe('CSV export & formula injection protection', () => {
  it('escapes formula injection payloads with leading single quote', () => {
    expect(sanitizeCsvCell('=SUM(A1:A10)')).toBe('"\'=SUM(A1:A10)"');
    expect(sanitizeCsvCell('+cmd|"/C calc"!A0')).toBe('"\'+cmd|""/C calc""!A0"');
    expect(sanitizeCsvCell('-2+3')).toBe('"\'-2+3"');
    expect(sanitizeCsvCell('@HYPERLINK("http://evil")')).toBe('"\'@HYPERLINK(""http://evil"")"');
    expect(sanitizeCsvCell('  =1+1')).toBe('"\'  =1+1"');
    expect(sanitizeCsvCell('Zepto')).toBe('"Zepto"');
  });

  it('builds calendar month CSV with safe escaped merchant and note values', () => {
    const txs: Transaction[] = [
      {
        id: 'tx-1',
        type: 'expense',
        date: '2026-12-12',
        amountPaise: 100000,
        merchant: '=HYPERLINK("http://bad")',
        categoryId: 'cat-groceries',
        paidBy: 'me',
        appId: 'app-gpay',
        sourceId: 'card-1',
        splitMode: 'partial',
        sharedPaise: 60000,
        note: '+note',
        createdAt: '2026-12-12T00:00:00.000Z',
        updatedAt: '2026-12-12T00:00:00.000Z',
      },
    ];
    const summary = computeCalendarMonthSummary(txs, '2026-12');
    const csv = buildCalendarMonthCsv(summary, {
      flatmateName: 'Rohan',
      categories: new Map([['cat-groceries', 'Groceries']]),
      apps: new Map([['app-gpay', 'Google Pay']]),
      sources: new Map([['card-1', 'RuPay Coral']]),
    });

    expect(csv).toContain('"\'=HYPERLINK(""http://bad"")"');
    expect(csv).toContain('"\'+note"');
    expect(csv).toContain('"1000.00"');
    expect(csv).toContain('"700.00"');
    expect(csv).toContain('"300.00"');
  });
});
