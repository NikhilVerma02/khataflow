import { describe, expect, it } from 'vitest';
import { computeBalancesByPerson, DEFAULT_PERSON_ID } from './people';
import type { Person, Transaction } from './types';

describe('computeBalancesByPerson', () => {
  const people: Person[] = [
    { id: DEFAULT_PERSON_ID, name: 'Rohan', note: 'Flatmate', archived: false, createdAt: '', updatedAt: '' },
    { id: 'p-priya', name: 'Priya', note: 'Friend', archived: false, createdAt: '', updatedAt: '' },
  ];

  const baseTx: Omit<Transaction, 'id' | 'amountPaise' | 'splitMode' | 'sharedPaise' | 'paidBy' | 'splitWithId'> = {
    type: 'expense',
    date: '2026-12-20',
    merchant: 'Dinner',
    note: '',
    createdAt: '',
    updatedAt: '',
  };

  it('tracks independent balances per person and routes legacy entries without splitWithId to fallback', () => {
    const txs: Transaction[] = [
      // Legacy transaction (no splitWithId) -> Rohan owes ₹300
      { ...baseTx, id: 't1', amountPaise: 100000, paidBy: 'me', splitMode: 'partial', sharedPaise: 60000 },
      // Priya owes ₹200
      { ...baseTx, id: 't2', amountPaise: 40000, paidBy: 'me', splitMode: 'half', sharedPaise: 40000, splitWithId: 'p-priya' },
      // I owe Priya ₹100 (she paid ₹200 50/50) -> Priya net +₹100
      { ...baseTx, id: 't3', amountPaise: 20000, paidBy: 'flatmate', splitMode: 'half', sharedPaise: 20000, splitWithId: 'p-priya' },
      // Private expense -> excluded from balances
      { ...baseTx, id: 't4', amountPaise: 50000, paidBy: 'me', splitMode: 'only_mine', sharedPaise: 0 },
    ];

    const summary = computeBalancesByPerson(txs, people);
    const byId = new Map(summary.map((s) => [s.personId, s]));

    expect(byId.get(DEFAULT_PERSON_ID)?.balancePaise).toBe(30000);
    expect(byId.get(DEFAULT_PERSON_ID)?.transactionCount).toBe(1);
    expect(byId.get('p-priya')?.balancePaise).toBe(10000);
    expect(byId.get('p-priya')?.transactionCount).toBe(2);
  });
});
