import {
  computeTransactionImpact,
  formatDisplayDate,
  formatDisplayMonth,
  formatPaise,
  type CalendarMonthSummary,
} from '../../domain';

/**
 * Builds a clean, shareable plain-text summary of flatmate splits for a calendar month.
 */
export function buildFlatmateShareText(input: {
  summary: CalendarMonthSummary;
  flatmateName: string;
  runningBalancePaise: number;
}): string {
  const { summary, flatmateName, runningBalancePaise } = input;
  const monthLabel = formatDisplayMonth(summary.yearMonth);
  const lines: string[] = [`KhataFlow · ${monthLabel} (${flatmateName})`, ''];

  if (summary.sharedItems.length === 0) {
    lines.push('No shared expenses this month.');
  } else {
    lines.push('Shared items:');
    for (const tx of summary.sharedItems) {
      const impact = computeTransactionImpact(tx);
      const who = tx.paidBy === 'me' ? 'Me' : flatmateName;
      const splitLabel =
        tx.splitMode === 'half'
          ? '50/50'
          : tx.splitMode === 'partial'
            ? `shared ${formatPaise(tx.sharedPaise)}`
            : 'for me';
      const deltaText =
        impact.balanceDeltaPaise > 0
          ? `+${formatPaise(impact.balanceDeltaPaise)}`
          : formatPaise(impact.balanceDeltaPaise);
      const refundTag = tx.type === 'refund' ? ' (refund)' : '';
      lines.push(
        `• ${formatDisplayDate(tx.date)} — ${tx.merchant}${refundTag}: ${formatPaise(tx.amountPaise)} (paid by ${who}, ${splitLabel}) → ${deltaText}`,
      );
    }
  }

  lines.push('');
  const monthNet = summary.expenseBalancePaise;
  lines.push(
    monthNet === 0
      ? `${monthLabel} split net: Settled`
      : monthNet > 0
        ? `${monthLabel} split net: ${flatmateName} owes ${formatPaise(monthNet)}`
        : `${monthLabel} split net: You owe ${formatPaise(Math.abs(monthNet))}`,
  );

  if (summary.settlementBalancePaise !== 0) {
    lines.push(
      `Settlements recorded in ${monthLabel}: ${formatPaise(summary.settlementBalancePaise, { showPlusSign: true })}`,
    );
  }

  lines.push(
    runningBalancePaise === 0
      ? 'Overall balance: All settled up!'
      : runningBalancePaise > 0
        ? `Overall balance: ${flatmateName} owes ${formatPaise(runningBalancePaise)}`
        : `Overall balance: You owe ${formatPaise(Math.abs(runningBalancePaise))}`,
  );

  return lines.join('\n');
}

export async function shareOrCopyText(title: string, text: string): Promise<'shared' | 'copied'> {
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, text });
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      // Fall back to clipboard if Web Share fails
    }
  }

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return 'copied';
  }

  // Last-resort textarea fallback for older browsers
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand('copy');
  document.body.removeChild(textarea);
  return 'copied';
}
