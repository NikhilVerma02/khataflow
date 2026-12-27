import {
  addMonths,
  computeBalancesByPerson,
  computeBudgetStatus,
  computeCalendarMonthSummary,
  computeCardStatementSummary,
  computeCategoryLimitStatuses,
  computeGoalProgress,
  computeRunningBalance,
  computeTransactionImpact,
  formatDisplayDate,
  formatDisplayMonth,
  formatPaise,
  getDueRecurringExpenses,
  getStatementMonthForDate,
  getYearMonth,
  type CardStatementMeta,
  type Category,
  type LocalDate,
  type PaymentApp,
  type PaymentSource,
  type Person,
  type RecurringExpense,
  type SavingsGoal,
  type Settings,
  type Transaction,
} from '../../domain';

export interface RagAdminStats {
  users: number;
  sessions: number;
  transactions: number;
  sharedEntries: number;
  connections: number;
  paymentSources: number;
  paymentApps: number;
  categories: number;
  recurringExpenses: number;
  savingsGoals: number;
  userEmails: string[];
}

export interface RagSnapshot {
  today: LocalDate;
  transactions: Transaction[];
  categories: Category[];
  apps: PaymentApp[];
  sources: PaymentSource[];
  people: Person[];
  statementMeta: CardStatementMeta[];
  recurring: RecurringExpense[];
  goals: SavingsGoal[];
  settings: Settings;
  adminStats?: RagAdminStats | null;
}

export interface RagChunk {
  id: string;
  title: string;
  text: string;
  keywords: string[];
  alwaysInclude?: boolean;
}

export interface RagAnswer {
  answer: string;
  highlights: string[];
  recommendations: string[];
  sources: RagChunk[];
  mode: 'gemini' | 'local';
  fallbackNote?: string;
}

const STOP_WORDS = new Set([
  'the', 'is', 'a', 'an', 'in', 'on', 'at', 'to', 'for', 'of', 'my', 'me', 'i',
  'and', 'or', 'how', 'much', 'what', 'which', 'who', 'did', 'do', 'was', 'were',
  'are', 'with', 'about', 'tell', 'show', 'give', 'please', 'can', 'should', 'all',
  'this', 'that', 'from', 'have', 'has', 'been', 'any', 'some', 'more', 'spend',
  'spent', 'spending', 'money', 'expense', 'expenses',
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
}

/**
 * Builds structured RAG context chunks from the user's live local IndexedDB data.
 * When `anonymizeForCloud` is true (Gemini free tier), replaces real partner names
 * with generic labels ("Split partner") to honor AGENTS.md §9.5 privacy guarantees.
 */
export function buildRagChunks(
  snap: RagSnapshot,
  options: { anonymizeForCloud?: boolean } = {},
): RagChunk[] {
  const anonymize = Boolean(options.anonymizeForCloud);
  const currentMonth = getYearMonth(snap.today);
  const prevMonth = addMonths(currentMonth, -1);
  const monthLabel = formatDisplayMonth(currentMonth);
  const prevMonthLabel = formatDisplayMonth(prevMonth);

  const catMap = new Map(snap.categories.map((c) => [c.id, c.name]));
  const appMap = new Map(snap.apps.map((a) => [a.id, a.name]));
  const sourceMap = new Map(snap.sources.map((s) => [s.id, s.name]));

  const summary = computeCalendarMonthSummary(snap.transactions, currentMonth);
  const prevSummary = computeCalendarMonthSummary(snap.transactions, prevMonth);
  const budget = computeBudgetStatus({
    monthlyBudgetPaise: snap.settings.monthlyBudgetPaise,
    myExpensePaise: summary.myExpensePaise,
    month: currentMonth,
    today: snap.today,
  });
  const runningBal = computeRunningBalance(snap.transactions);
  const personBalances = computeBalancesByPerson(snap.transactions, snap.people);
  const limitStatuses = computeCategoryLimitStatuses(snap.categories, summary.byCategory);

  const chunks: RagChunk[] = [];

  // 1. Always-included monthly overview
  const momText =
    prevSummary.myExpensePaise > 0
      ? ` Last month (${prevMonthLabel}): ${formatPaise(prevSummary.myExpensePaise)} (${Math.round(((summary.myExpensePaise - prevSummary.myExpensePaise) * 100) / prevSummary.myExpensePaise)}% change).`
      : '';
  chunks.push({
    id: 'overview-current',
    title: `${monthLabel} overview`,
    text: `In ${monthLabel} (as of ${formatDisplayDate(snap.today)}), my actual expense is ${formatPaise(summary.myExpensePaise)}, total paid by me is ${formatPaise(summary.totalPaidByMePaise)}, across ${summary.transactions.filter((t) => t.type === 'expense').length} expense entries.${momText}`,
    keywords: ['month', 'total', 'summary', 'overview', 'analyze', 'analysis', 'trend', 'compare', currentMonth.toLowerCase()],
    alwaysInclude: true,
  });

  // 2. Budget & pacing
  if (budget.hasBudget && budget.monthlyBudgetPaise !== null && budget.leftPaise !== null) {
    chunks.push({
      id: 'budget-status',
      title: 'Monthly budget',
      text: `Monthly budget: ${formatPaise(budget.monthlyBudgetPaise)}. Spent: ${formatPaise(summary.myExpensePaise)} (${budget.percentUsed}%). ${
        budget.isOverBudget
          ? `Over budget by ${formatPaise(Math.abs(budget.leftPaise))}.`
          : `Remaining: ${formatPaise(budget.leftPaise)} with ${budget.daysRemaining} days left. Safe to spend per day: ${formatPaise(budget.safeToSpendPerDayPaise ?? 0)}.`
      }`,
      keywords: ['budget', 'safe', 'daily', 'limit', 'remaining', 'left', 'over', 'save', 'recommend', 'recommendation'],
      alwaysInclude: true,
    });
  } else {
    chunks.push({
      id: 'budget-unset',
      title: 'Monthly budget',
      text: 'No monthly budget is configured yet. Setting one unlocks safe-to-spend-per-day pacing and 80%/100% alerts.',
      keywords: ['budget', 'limit', 'safe', 'save', 'recommend'],
      alwaysInclude: true,
    });
  }

  // 3. Categories breakdown
  if (summary.byCategory.length > 0) {
    const topCats = summary.byCategory
      .filter((c) => c.myExpensePaise > 0)
      .slice(0, 8)
      .map((c) => {
        const name = c.key === 'uncategorized' ? 'Other' : (catMap.get(c.key) ?? 'Other');
        const share =
          summary.myExpensePaise > 0
            ? Math.round((c.myExpensePaise * 100) / summary.myExpensePaise)
            : 0;
        return `${name}: ${formatPaise(c.myExpensePaise)} (${share}%, ${c.count} entries)`;
      })
      .join('; ');
    chunks.push({
      id: 'categories-current',
      title: `${monthLabel} categories`,
      text: `Top spending categories in ${monthLabel}: ${topCats}.`,
      keywords: ['category', 'categories', 'where', 'most', 'top', 'breakdown', ...summary.byCategory.map((c) => (catMap.get(c.key) ?? '').toLowerCase())],
      alwaysInclude: true,
    });
  }

  // 4. Category limits
  if (limitStatuses.length > 0) {
    const text = limitStatuses
      .map(
        (l) =>
          `${l.categoryName}: ${formatPaise(l.spentPaise)} of ${formatPaise(l.limitPaise)} (${l.percentUsed}%, status: ${l.level})`,
      )
      .join('; ');
    chunks.push({
      id: 'category-limits',
      title: 'Category limits',
      text: `Category monthly limits: ${text}.`,
      keywords: ['limit', 'limits', 'category', 'exceeded', 'warning', 'budget'],
    });
  }

  // 5. Top merchants
  if (summary.byMerchant.length > 0) {
    const topM = summary.byMerchant
      .slice(0, 10)
      .map((m) => `${m.key}: ${formatPaise(m.myExpensePaise)} (${m.count}x)`)
      .join('; ');
    chunks.push({
      id: 'merchants-current',
      title: 'Top merchants',
      text: `Top merchants in ${monthLabel}: ${topM}.`,
      keywords: ['merchant', 'shop', 'store', 'most', 'frequent', ...summary.byMerchant.map((m) => m.key.toLowerCase())],
      alwaysInclude: true,
    });
  }

  // 6. Payment apps & sources
  if (summary.byApp.length > 0 || summary.bySource.length > 0) {
    const appsText = summary.byApp
      .slice(0, 6)
      .map((a) => `${appMap.get(a.key) ?? 'Other'}: ${formatPaise(a.amountPaise)}`)
      .join('; ');
    const srcText = summary.bySource
      .slice(0, 6)
      .map((s) => `${sourceMap.get(s.key) ?? 'Other'}: ${formatPaise(s.amountPaise)}`)
      .join('; ');
    chunks.push({
      id: 'payment-methods',
      title: 'Apps & accounts',
      text: `Paid via apps: ${appsText || 'none'}. Paid from accounts/cards: ${srcText || 'none'}.`,
      keywords: ['upi', 'phonepe', 'gpay', 'google', 'kotak', 'app', 'bank', 'card', 'cash', 'source', 'method'],
    });
  }

  // 7. Credit card statements
  const cards = snap.sources.filter((s) => s.type === 'credit_card' && !s.archived);
  if (cards.length > 0) {
    const lines = cards.map((card) => {
      const stmtMonth = getStatementMonthForDate(snap.today, card.statementDay ?? 14);
      const meta = snap.statementMeta.find(
        (m) => m.sourceId === card.id && m.statementMonth === stmtMonth,
      );
      const st = computeCardStatementSummary({
        card,
        statementMonth: stmtMonth,
        transactions: snap.transactions,
        statementMeta: meta,
      });
      return `${card.name} (${formatDisplayMonth(stmtMonth)}): total ${formatPaise(st.totalToPayBankPaise)}, due ${formatDisplayDate(st.dueDate)}, partner share ${formatPaise(st.flatmateSharePaise)}`;
    });
    chunks.push({
      id: 'credit-cards',
      title: 'Credit card bills',
      text: `Active credit card statements: ${lines.join('; ')}.`,
      keywords: ['card', 'credit', 'rupay', 'bill', 'statement', 'due', 'pay'],
      alwaysInclude: true,
    });
  }

  // 8. Split balances (anonymized if sent to Gemini free tier)
  const activeBalances = personBalances.filter((b) => b.balancePaise !== 0);
  if (activeBalances.length > 0 || runningBal !== 0) {
    const label = anonymize
      ? `Net split balance across all members: ${
          runningBal === 0
            ? 'All settled up'
            : runningBal > 0
              ? `Split partners owe me ${formatPaise(runningBal)}`
              : `I owe split partners ${formatPaise(Math.abs(runningBal))}`
        } (${activeBalances.length} unsettled member(s)).`
      : `Net split balance: ${
          runningBal === 0
            ? 'All settled up'
            : runningBal > 0
              ? `Owed to me ${formatPaise(runningBal)}`
              : `I owe ${formatPaise(Math.abs(runningBal))}`
        }. Breakdown: ${activeBalances
          .map((b) =>
            b.balancePaise > 0
              ? `${b.name} owes me ${formatPaise(b.balancePaise)}`
              : `I owe ${b.name} ${formatPaise(Math.abs(b.balancePaise))}`,
          )
          .join('; ')}.`;
    chunks.push({
      id: 'split-balances',
      title: 'Split balances',
      text: label,
      keywords: [
        'owe', 'owes', 'balance', 'split', 'flatmate', 'settle', 'collect', 'who',
        ...(anonymize ? [] : activeBalances.map((b) => b.name.toLowerCase())),
      ],
      alwaysInclude: true,
    });
  }

  // 9. Recurring expenses
  const activeRecurring = snap.recurring.filter((r) => r.active && !r.deletedAt);
  if (activeRecurring.length > 0) {
    const dueNow = getDueRecurringExpenses(activeRecurring, snap.today);
    const totalMonthlyPaise = activeRecurring.reduce((sum, r) => sum + r.amountPaise, 0);
    chunks.push({
      id: 'recurring-bills',
      title: 'Recurring bills',
      text: `Active recurring bills (${activeRecurring.length}): total ${formatPaise(totalMonthlyPaise)}/cycle. ${dueNow.length} due now. Items: ${activeRecurring
        .slice(0, 8)
        .map((r) => `${r.name} ${formatPaise(r.amountPaise)} (next ${formatDisplayDate(r.nextDueDate)})`)
        .join('; ')}.`,
      keywords: ['recurring', 'rent', 'subscription', 'bill', 'upcoming', 'fixed'],
    });
  }

  // 10. Savings goals
  const activeGoals = snap.goals.filter((g) => !g.archived && !g.deletedAt);
  if (activeGoals.length > 0) {
    chunks.push({
      id: 'savings-goals',
      title: 'Savings goals',
      text: `Savings goals: ${activeGoals
        .map((g) => {
          const p = computeGoalProgress(g, snap.today);
          return `${g.name} (${formatPaise(g.savedPaise)} / ${formatPaise(g.targetPaise)}, ${p.percentComplete}%)`;
        })
        .join('; ')}.`,
      keywords: ['goal', 'goals', 'saving', 'savings', 'target', 'trip'],
    });
  }

  // 11. Admin platform overview (only when signed in as Admin and never sent to cloud Gemini)
  if (snap.adminStats && !anonymize) {
    chunks.push({
      id: 'admin-overview',
      title: 'Admin database stats',
      text: `Live database totals: ${snap.adminStats.users} users (${snap.adminStats.userEmails.slice(0, 12).join(', ')}), ${snap.adminStats.transactions} transactions, ${snap.adminStats.sharedEntries} shared splits, ${snap.adminStats.connections} household connections, ${snap.adminStats.paymentSources} cards/banks, ${snap.adminStats.categories} categories, ${snap.adminStats.recurringExpenses} recurring bills, ${snap.adminStats.savingsGoals} savings goals.`,
      keywords: ['user', 'users', 'account', 'accounts', 'admin', 'database', 'db', 'total', 'how', 'many', 'registered', 'everyone'],
      alwaysInclude: true,
    });
  }

  // 12. Transaction-level chunks (most recent 60 for keyword RAG retrieval)
  for (const tx of snap.transactions.slice(0, 60)) {
    if (tx.deletedAt) continue;
    const cat = tx.categoryId ? (catMap.get(tx.categoryId) ?? 'Other') : 'Other';
    const impact = computeTransactionImpact(tx);
    const payer = tx.paidBy === 'me' ? 'me' : anonymize ? 'split partner' : snap.settings.flatmateName;
    chunks.push({
      id: tx.id.startsWith('tx-') ? tx.id : `tx-${tx.id}`,
      title: `${tx.merchant || tx.type} (${formatDisplayDate(tx.date)})`,
      text: `Transaction on ${formatDisplayDate(tx.date)}: ${tx.merchant || tx.type}, type=${tx.type}, category=${cat}, amount=${formatPaise(tx.amountPaise)}, myExpense=${formatPaise(impact.myExpensePaise)}, paidBy=${payer}, split=${tx.splitMode}${tx.note ? `, note=${tx.note}` : ''}.`,
      keywords: [
        tx.merchant.toLowerCase(),
        cat.toLowerCase(),
        tx.type.toLowerCase(),
        tx.date.slice(0, 7),
        ...tokenize(tx.note),
      ].filter(Boolean),
    });
  }

  return chunks;
}

/**
 * Retrieves the top-K most relevant context chunks for a user question.
 */
export function retrieveRelevantChunks(
  chunks: readonly RagChunk[],
  question: string,
  maxChunks = 14,
): RagChunk[] {
  const qTokens = tokenize(question);
  const scored = chunks.map((chunk) => {
    if (chunk.alwaysInclude) return { chunk, score: 100 };
    if (qTokens.length === 0) return { chunk, score: 1 };
    const hay = `${chunk.title} ${chunk.text} ${chunk.keywords.join(' ')}`.toLowerCase();
    let score = 0;
    for (const tok of qTokens) {
      if (chunk.keywords.includes(tok)) score += 6;
      else if (hay.includes(tok)) score += 3;
    }
    return { chunk, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.filter((s) => s.score > 0).slice(0, maxChunks).map((s) => s.chunk);
}

/**
 * Deterministic, zero-cost spend advisor & recommendations engine.
 * Always works offline and provides exact integer-paise math!
 */
export function generateSmartRecommendations(snap: RagSnapshot): string[] {
  const currentMonth = getYearMonth(snap.today);
  const prevMonth = addMonths(currentMonth, -1);
  const summary = computeCalendarMonthSummary(snap.transactions, currentMonth);
  const prevSummary = computeCalendarMonthSummary(snap.transactions, prevMonth);
  const catMap = new Map(snap.categories.map((c) => [c.id, c.name]));
  const recs: string[] = [];

  const budget = computeBudgetStatus({
    monthlyBudgetPaise: snap.settings.monthlyBudgetPaise,
    myExpensePaise: summary.myExpensePaise,
    month: currentMonth,
    today: snap.today,
  });

  if (!budget.hasBudget) {
    recs.push('Set a monthly budget in Settings so KhataFlow can calculate your safe daily spend limit and alert you at 80%.');
  } else if (budget.isOverBudget && budget.leftPaise !== null) {
    recs.push(`You are ${formatPaise(Math.abs(budget.leftPaise))} over budget — pause non-essential orders for the remaining ${budget.daysRemaining} days to avoid widening the gap.`);
  } else if (budget.percentUsed !== null && budget.percentUsed >= 80 && budget.safeToSpendPerDayPaise !== null) {
    recs.push(`Budget usage is high (${budget.percentUsed}%). Cap daily spending around ${formatPaise(budget.safeToSpendPerDayPaise)} for the rest of the month.`);
  } else if (budget.safeToSpendPerDayPaise !== null && summary.myExpensePaise > 0) {
    recs.push(`Nice pace! You can safely spend up to ${formatPaise(budget.safeToSpendPerDayPaise)}/day for the remaining ${budget.daysRemaining} days.`);
  }

  const topCat = summary.byCategory.find((c) => c.myExpensePaise > 0);
  if (topCat && summary.myExpensePaise > 0) {
    const pct = Math.round((topCat.myExpensePaise * 100) / summary.myExpensePaise);
    const name = topCat.key === 'uncategorized' ? 'Other' : (catMap.get(topCat.key) ?? 'Other');
    if (pct >= 35) {
      const saveTarget = Math.floor(topCat.myExpensePaise / 10);
      recs.push(`${name} takes ${pct}% of your spend (${formatPaise(topCat.myExpensePaise)}). Trimming it by just 10% saves ${formatPaise(saveTarget)} this month.`);
    }
  }

  const overLimits = computeCategoryLimitStatuses(snap.categories, summary.byCategory).filter(
    (l) => l.level === 'exceeded' || l.level === 'warning',
  );
  if (overLimits[0]) {
    recs.push(`Watch ${overLimits[0].categoryName}: you’ve used ${overLimits[0].percentUsed}% of its ${formatPaise(overLimits[0].limitPaise)} limit.`);
  }

  if (prevSummary.myExpensePaise > 0 && summary.myExpensePaise > prevSummary.myExpensePaise) {
    const jump = Math.round(
      ((summary.myExpensePaise - prevSummary.myExpensePaise) * 100) / prevSummary.myExpensePaise,
    );
    if (jump >= 15) {
      recs.push(`Spending is up ${jump}% vs ${formatDisplayMonth(prevMonth)} (${formatPaise(prevSummary.myExpensePaise)}). Review frequent merchants to spot easy cuts.`);
    }
  }

  const runningBal = computeRunningBalance(snap.transactions);
  if (runningBal > 0) {
    recs.push(`You have ${formatPaise(runningBal)} to collect from split partners — send a quick reminder from People or the Bell icon to improve cash flow.`);
  } else if (runningBal < 0) {
    recs.push(`Remember to settle ${formatPaise(Math.abs(runningBal))} you owe so your split ledger stays clean before month-end.`);
  }

  if (snap.goals.length === 0 && summary.myExpensePaise > 0) {
    recs.push('Create a Savings Goal in Settings (like an Emergency Fund or Trip) to turn leftover budget into real progress.');
  }

  return recs.slice(0, 4);
}

/**
 * Answers a user's question locally using retrieved RAG chunks & exact domain calculations.
 */
export function answerLocallyWithRag(
  snap: RagSnapshot,
  question: string,
  fallbackNote?: string,
): RagAnswer {
  const q = question.toLowerCase().trim();
  const qClean = q.replace(/[!.,?]+/g, '').trim();
  const currentMonth = getYearMonth(snap.today);
  const monthLabel = formatDisplayMonth(currentMonth);
  const summary = computeCalendarMonthSummary(snap.transactions, currentMonth);
  const budget = computeBudgetStatus({
    monthlyBudgetPaise: snap.settings.monthlyBudgetPaise,
    myExpensePaise: summary.myExpensePaise,
    month: currentMonth,
    today: snap.today,
  });
  const catMap = new Map(snap.categories.map((c) => [c.id, c.name]));
  const allChunks = buildRagChunks(snap, { anonymizeForCloud: false });
  const retrieved = retrieveRelevantChunks(allChunks, question, 8);
  let recommendations = generateSmartRecommendations(snap);
  const highlights: string[] = [];

  let answer: string;

  // Specific merchant match check
  const matchedMerchant = summary.byMerchant.find((m) =>
    q.includes(m.key.toLowerCase()),
  );
  // Specific category match check
  const matchedCategory = snap.categories.find((c) =>
    q.includes(c.name.toLowerCase()),
  );

  // Greeting / small talk intents
  if (/^(hi|hii+|hello|hey|namaste|good morning|good afternoon|good evening|yo|sup)$/.test(qClean)) {
    const activePeople = snap.people.filter((p) => !p.archived).length;
    answer = snap.adminStats
      ? `Hey Admin! You’re live on KhataFlow with ${snap.adminStats.users} registered ${snap.adminStats.users === 1 ? 'user' : 'users'} and ${snap.adminStats.transactions} synced transactions. Ask me about users, splits, spending, cards, or budgets!`
      : `Hey! I’m KhataFlow AI. So far in ${monthLabel} you have ${summary.transactions.length} logged ${summary.transactions.length === 1 ? 'entry' : 'entries'} (${formatPaise(summary.myExpensePaise)} spent) and ${activePeople} split ${activePeople === 1 ? 'member' : 'members'}. What would you like to check?`;
    recommendations = [];
  } else if (/^(thanks|thank you|thx|ok|okay|cool|nice|great|bye)$/.test(qClean)) {
    answer = 'Anytime! Tap me whenever you want to check spends, splits, card bills, or recommendations.';
    recommendations = [];
  } else if (q.includes('help') || q.includes('what can you do') || q.includes('who are you')) {
    answer = 'I can answer questions directly from your KhataFlow data — offline or with Gemini free-tier AI!';
    highlights.push('Spending & category breakdowns (e.g. "Where do I spend most?")');
    highlights.push('Split balances & member counts (e.g. "Who owes me money?")');
    highlights.push('Credit card bills, due dates, recurring bills & savings goals');
    if (snap.adminStats) {
      highlights.push('Admin stats (e.g. "How many users do I have?")');
    }
    recommendations = [];
  } else if (
    q.includes('user') ||
    q.includes('account') ||
    q.includes('registered') ||
    q.includes('member') ||
    q.includes('people') ||
    q.includes('friend') ||
    q.includes('how many')
  ) {
    if (snap.adminStats) {
      answer = `You currently have ${snap.adminStats.users} registered ${snap.adminStats.users === 1 ? 'user' : 'users'} in your database (including admin).`;
      if (snap.adminStats.userEmails.length > 0) {
        highlights.push(`Accounts: ${snap.adminStats.userEmails.slice(0, 8).join(', ')}`);
      }
      highlights.push(`Synced transactions: ${snap.adminStats.transactions}`);
      highlights.push(`Shared splits: ${snap.adminStats.sharedEntries} · Connections: ${snap.adminStats.connections}`);
      recommendations = [];
    } else {
      const activePeople = snap.people.filter((p) => !p.archived);
      const connected = activePeople.filter((p) => Boolean(p.connectionId));
      answer = `You have ${activePeople.length} split ${activePeople.length === 1 ? 'member' : 'members'} saved (${connected.length} connected for 2-way sync).`;
      for (const p of activePeople.slice(0, 5)) {
        highlights.push(`${p.name}${p.connectionId ? ' (Connected)' : ' (Local)'}`);
      }
      if (activePeople.length === 0) {
        recommendations = ['Open People → Add member to invite your flatmate or friend for 2-way split sync.'];
      } else {
        recommendations = [];
      }
    }
  } else if (matchedMerchant) {
    answer = `In ${monthLabel}, you spent ${formatPaise(matchedMerchant.myExpensePaise)} (your share) at ${matchedMerchant.key} across ${matchedMerchant.count} ${matchedMerchant.count === 1 ? 'order' : 'orders'}.`;
    highlights.push(`Total paid at ${matchedMerchant.key}: ${formatPaise(matchedMerchant.amountPaise)}`);
  } else if (matchedCategory) {
    const entry = summary.byCategory.find((c) => c.key === matchedCategory.id);
    const spent = entry?.myExpensePaise ?? 0;
    answer =
      spent > 0
        ? `You’ve spent ${formatPaise(spent)} on ${matchedCategory.name} in ${monthLabel} across ${entry?.count ?? 0} entries.`
        : `You have ₹0 recorded under ${matchedCategory.name} in ${monthLabel}.`;
    if (matchedCategory.monthlyLimitPaise) {
      highlights.push(`Category limit: ${formatPaise(matchedCategory.monthlyLimitPaise)} / month`);
    }
  } else if (q.includes('card') || q.includes('bill') || q.includes('statement') || q.includes('due')) {
    const cards = snap.sources.filter((s) => s.type === 'credit_card' && !s.archived);
    if (cards.length === 0) {
      answer = 'You haven’t added any credit cards yet. Add your RuPay or credit card in Settings to track statement totals and due dates.';
    } else {
      const summaries = cards.map((card) => {
        const stmtMonth = getStatementMonthForDate(snap.today, card.statementDay ?? 14);
        const meta = snap.statementMeta.find(
          (m) => m.sourceId === card.id && m.statementMonth === stmtMonth,
        );
        return computeCardStatementSummary({
          card,
          statementMonth: stmtMonth,
          transactions: snap.transactions,
          statementMeta: meta,
        });
      });
      const total = summaries.reduce((s, x) => s + Math.max(0, x.totalToPayBankPaise), 0);
      answer = `Your current credit card statement bills total ${formatPaise(total)} across ${cards.length} ${cards.length === 1 ? 'card' : 'cards'}.`;
      for (const st of summaries) {
        highlights.push(`${st.cardName}: ${formatPaise(st.totalToPayBankPaise)} · Due ${formatDisplayDate(st.dueDate)}`);
      }
    }
  } else if (q.includes('owe') || q.includes('split') || q.includes('balance') || q.includes('flatmate') || q.includes('collect') || q.includes('who')) {
    const balances = computeBalancesByPerson(snap.transactions, snap.people).filter(
      (b) => b.balancePaise !== 0,
    );
    const net = computeRunningBalance(snap.transactions);
    if (balances.length === 0) {
      answer = 'All split balances are settled up! Nobody owes you anything right now.';
    } else {
      answer =
        net > 0
          ? `Overall, your split partners owe you ${formatPaise(net)}.`
          : net < 0
            ? `Overall, you owe ${formatPaise(Math.abs(net))} across your split partners.`
            : 'Your individual splits cancel out to ₹0 overall.';
      for (const b of balances.slice(0, 4)) {
        highlights.push(
          b.balancePaise > 0
            ? `${b.name} owes you ${formatPaise(b.balancePaise)}`
            : `You owe ${b.name} ${formatPaise(Math.abs(b.balancePaise))}`,
        );
      }
    }
  } else if (q.includes('budget') || q.includes('safe') || q.includes('left')) {
    if (!budget.hasBudget || budget.monthlyBudgetPaise === null || budget.leftPaise === null) {
      answer = `You haven’t set a monthly budget yet. Your spend in ${monthLabel} so far is ${formatPaise(summary.myExpensePaise)}.`;
    } else {
      answer = budget.isOverBudget
        ? `You’re over budget by ${formatPaise(Math.abs(budget.leftPaise))} (${budget.percentUsed}% used of ${formatPaise(budget.monthlyBudgetPaise)}).`
        : `You have ${formatPaise(budget.leftPaise)} left out of ${formatPaise(budget.monthlyBudgetPaise)} (${budget.percentUsed}% used), so it’s safe to spend ${formatPaise(budget.safeToSpendPerDayPaise ?? 0)}/day.`;
      highlights.push(`Days remaining including today: ${budget.daysRemaining}`);
      highlights.push(`My spend so far: ${formatPaise(summary.myExpensePaise)}`);
    }
  } else if (q.includes('goal') || q.includes('saving')) {
    const goals = snap.goals.filter((g) => !g.archived && !g.deletedAt);
    if (goals.length === 0) {
      answer = 'No savings goals added yet. You can create one in Settings to track progress toward trips or an emergency fund.';
    } else {
      answer = `You have ${goals.length} active savings ${goals.length === 1 ? 'goal' : 'goals'}.`;
      for (const g of goals.slice(0, 4)) {
        const p = computeGoalProgress(g, snap.today);
        highlights.push(`${g.name}: ${formatPaise(g.savedPaise)} / ${formatPaise(g.targetPaise)} (${p.percentComplete}%)`);
      }
    }
  } else if (q.includes('recurring') || q.includes('rent') || q.includes('subscription')) {
    const activeRec = snap.recurring.filter((r) => r.active && !r.deletedAt);
    if (activeRec.length === 0) {
      answer = 'No recurring bills (like rent or subscriptions) are set up yet. You can add them in Settings.';
    } else {
      const total = activeRec.reduce((s, r) => s + r.amountPaise, 0);
      answer = `You have ${activeRec.length} active recurring ${activeRec.length === 1 ? 'bill' : 'bills'} totaling ${formatPaise(total)} per cycle.`;
      for (const r of activeRec.slice(0, 4)) {
        highlights.push(`${r.name}: ${formatPaise(r.amountPaise)} (next ${formatDisplayDate(r.nextDueDate)})`);
      }
    }
    recommendations = [];
  } else if (q.includes('analy') || q.includes('recommend') || q.includes('suggest') || q.includes('summary') || q.includes('most') || q.includes('top') || q.includes('where') || q.includes('spend') || q.includes('expense') || q.includes('report')) {
    // Full spend analysis & top categories
    const topCats = summary.byCategory.filter((c) => c.myExpensePaise > 0).slice(0, 3);
    if (summary.myExpensePaise === 0) {
      answer = `You don’t have any expenses logged in ${monthLabel} yet. Add a few entries and I’ll analyze your habits, card bills, and savings opportunities!`;
    } else {
      answer = `In ${monthLabel}, your actual expense is ${formatPaise(summary.myExpensePaise)} (total paid by you: ${formatPaise(summary.totalPaidByMePaise)}). Here are your top takeaways and tailored recommendations:`;
      for (const c of topCats) {
        const name = c.key === 'uncategorized' ? 'Other' : (catMap.get(c.key) ?? 'Other');
        const pct = Math.round((c.myExpensePaise * 100) / summary.myExpensePaise);
        highlights.push(`${name}: ${formatPaise(c.myExpensePaise)} (${pct}%)`);
      }
      if (summary.byMerchant[0]) {
        highlights.push(`Top merchant: ${summary.byMerchant[0].key} (${formatPaise(summary.byMerchant[0].myExpensePaise)})`);
      }
    }
  } else {
    // Truly unmatched open-ended question in Local RAG mode
    const activePeople = snap.people.filter((p) => !p.archived).length;
    answer = `In offline Local RAG mode I answer data queries directly (I didn’t find a specific match for "${question.trim().slice(0, 80)}"). Try asking about spends, splits, card bills, budgets, or turn on Gemini RAG in Settings for open-ended AI chat!`;
    highlights.push(`${monthLabel} spend: ${formatPaise(summary.myExpensePaise)} (${summary.transactions.length} entries)`);
    if (snap.adminStats) {
      highlights.push(`Total users: ${snap.adminStats.users} · Synced transactions: ${snap.adminStats.transactions}`);
    } else {
      highlights.push(`Split members: ${activePeople} · Cards: ${snap.sources.filter((s) => s.type === 'credit_card' && !s.archived).length}`);
    }
    recommendations = [];
  }

  return {
    answer,
    highlights: highlights.slice(0, 4),
    recommendations,
    sources: retrieved,
    mode: 'local',
    fallbackNote,
  };
}
