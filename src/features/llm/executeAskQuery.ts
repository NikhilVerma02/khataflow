import {
  computeCardStatementSummary,
  computeRunningBalance,
  computeTransactionImpact,
  formatDisplayDate,
  formatDisplayMonth,
  formatPaise,
  getYearMonth,
  type CardStatementMeta,
  type Category,
  type PaymentApp,
  type PaymentSource,
  type Transaction,
} from '../../domain';
import type { AskDataQuery } from './llmClient';

export interface AskExecutionResult {
  headline: string;
  detail: string;
  matchedCount: number;
  appliedFilters: string[];
}

/**
 * Executes a validated AskDataQuery strictly LOCALLY using src/domain/.
 * No SQL is generated and results are NEVER sent back to the model.
 */
export function executeAskQueryLocally(input: {
  query: AskDataQuery;
  transactions: readonly Transaction[];
  categories: readonly Category[];
  apps: readonly PaymentApp[];
  sources: readonly PaymentSource[];
  statementMeta: readonly CardStatementMeta[];
  flatmateName: string;
  today: string;
}): AskExecutionResult {
  const { query, transactions, categories, apps, sources, statementMeta, flatmateName, today } = input;
  const active = transactions.filter((t) => !t.deletedAt);

  // Special metric: all-time flatmate balance
  if (query.metric === 'flatmate_balance') {
    const balance = computeRunningBalance(active);
    return {
      headline:
        balance === 0
          ? 'All settled up'
          : balance > 0
            ? `${flatmateName} owes ${formatPaise(balance)}`
            : `You owe ${formatPaise(Math.abs(balance))}`,
      detail: 'Running balance across all months including settlements & refunds.',
      matchedCount: active.filter((t) => t.splitMode !== 'only_mine' || t.paidBy === 'flatmate' || t.type === 'settlement').length,
      appliedFilters: ['All months'],
    };
  }

  // Special metric: credit card statement total
  if (query.metric === 'card_statement_total') {
    const cards = sources.filter((s) => s.type === 'credit_card' && s.statementDay && s.dueDay);
    const targetCard = query.source
      ? cards.find((c) => c.name.toLowerCase() === query.source!.toLowerCase())
      : cards[0];

    if (!targetCard) {
      return {
        headline: 'No matching credit card found',
        detail: 'Add your credit card in Settings or specify its nickname.',
        matchedCount: 0,
        appliedFilters: [],
      };
    }

    const stmtMonth = query.statementMonth ?? getYearMonth(today);
    const meta = statementMeta.find(
      (m) => m.sourceId === targetCard.id && m.statementMonth === stmtMonth,
    );
    const stmt = computeCardStatementSummary({
      card: targetCard,
      statementMonth: stmtMonth,
      transactions: active,
      statementMeta: meta,
    });

    return {
      headline: formatPaise(stmt.totalToPayBankPaise),
      detail: `${targetCard.name} · ${formatDisplayMonth(stmtMonth)} statement (due ${formatDisplayDate(stmt.dueDate)}, ${flatmateName} share ${formatPaise(stmt.flatmateSharePaise)})`,
      matchedCount: stmt.transactions.length,
      appliedFilters: [targetCard.name, formatDisplayMonth(stmtMonth)],
    };
  }

  // Filter local transactions
  const catId = query.category
    ? categories.find((c) => c.name.toLowerCase() === query.category!.toLowerCase())?.id
    : undefined;
  const appId = query.app
    ? apps.find((a) => a.name.toLowerCase() === query.app!.toLowerCase())?.id
    : undefined;
  const sourceId = query.source
    ? sources.find((s) => s.name.toLowerCase() === query.source!.toLowerCase())?.id
    : undefined;

  const filters: string[] = [];
  if (query.dateFrom || query.dateTo) {
    filters.push(
      `${query.dateFrom ? formatDisplayDate(query.dateFrom) : 'Start'} → ${query.dateTo ? formatDisplayDate(query.dateTo) : 'Today'}`,
    );
  }
  if (query.category) filters.push(query.category);
  if (query.merchant) filters.push(`"${query.merchant}"`);
  if (query.app) filters.push(query.app);
  if (query.source) filters.push(query.source);
  if (query.paidBy) filters.push(`Paid by ${query.paidBy === 'me' ? 'Me' : flatmateName}`);
  if (query.splitOnly) filters.push('Shared only');

  const matched = active.filter((tx) => {
    if (tx.type === 'settlement' || tx.type === 'transfer') return false;
    if (query.dateFrom && tx.date < query.dateFrom) return false;
    if (query.dateTo && tx.date > query.dateTo) return false;
    if (catId && tx.categoryId !== catId) return false;
    if (appId && tx.appId !== appId) return false;
    if (sourceId && tx.sourceId !== sourceId) return false;
    if (query.paidBy && tx.paidBy !== query.paidBy) return false;
    if (query.splitOnly && tx.splitMode === 'only_mine') return false;
    if (query.merchant && !tx.merchant.toLowerCase().includes(query.merchant.toLowerCase())) {
      return false;
    }
    return true;
  });

  if (query.metric === 'transaction_count' || query.metric === 'shared_items_count') {
    const count =
      query.metric === 'shared_items_count'
        ? matched.filter((t) => t.splitMode !== 'only_mine').length
        : matched.length;
    return {
      headline: `${count} ${count === 1 ? 'transaction' : 'transactions'}`,
      detail: 'Computed locally from your saved history.',
      matchedCount: count,
      appliedFilters: filters,
    };
  }

  if (query.metric === 'total_paid_by_me') {
    let total = 0;
    for (const tx of matched) {
      if (tx.paidBy !== 'me') continue;
      total += tx.type === 'refund' ? -tx.amountPaise : tx.amountPaise;
    }
    return {
      headline: formatPaise(total),
      detail: 'Total paid by you (gross expenses minus refunds).',
      matchedCount: matched.filter((t) => t.paidBy === 'me').length,
      appliedFilters: filters,
    };
  }

  // Default: my_expense
  let myExpense = 0;
  for (const tx of matched) {
    myExpense += computeTransactionImpact(tx).myExpensePaise;
  }

  return {
    headline: formatPaise(myExpense),
    detail: 'Your actual expense after splits & refunds (computed locally).',
    matchedCount: matched.length,
    appliedFilters: filters,
  };
}
