import {
  computeTransactionImpact,
  formatDisplayDate,
  formatDisplayMonth,
  formatPaise,
  type CalendarMonthSummary,
  type CardStatementSummary,
} from '../../domain';

/**
 * Protects a CSV cell against formula injection (OWASP guidance).
 * Any value starting with =, +, -, @, tab, or CR is prefixed with a single quote.
 */
export function sanitizeCsvCell(value: string | number): string {
  const raw = String(value);
  const trimmedStart = raw.replace(/^[ \f\v]+/, '');
  const dangerous = /^[=+\-@\t\r]/.test(raw) || /^[=+\-@\t\r]/.test(trimmedStart);
  const safe = dangerous ? `'${raw}` : raw;
  const escaped = safe.replace(/"/g, '""');
  return `"${escaped}"`;
}

function toCsvRow(cells: readonly (string | number)[]): string {
  return cells.map(sanitizeCsvCell).join(',');
}

function paiseToDecimalString(paise: number): string {
  const abs = Math.abs(paise);
  const rupees = Math.floor(abs / 100);
  const rem = String(abs % 100).padStart(2, '0');
  const sign = paise < 0 ? '-' : '';
  return `${sign}${rupees}.${rem}`;
}

export interface ExportLookupMaps {
  flatmateName: string;
  categories: Map<string, string>;
  apps: Map<string, string>;
  sources: Map<string, string>;
}

export function buildCalendarMonthCsv(
  summary: CalendarMonthSummary,
  maps: ExportLookupMaps,
): string {
  const lines: string[] = [
    toCsvRow([
      'Date',
      'Type',
      'Merchant',
      'Category',
      'Paid By',
      'Paid Via',
      'Paid From',
      'Split Mode',
      'Amount (INR)',
      'My Expense (INR)',
      'Balance Delta (INR)',
      'Note',
    ]),
  ];

  for (const tx of summary.transactions) {
    const impact = computeTransactionImpact(tx);
    lines.push(
      toCsvRow([
        tx.date,
        tx.type,
        tx.merchant,
        tx.categoryId ? maps.categories.get(tx.categoryId) ?? '' : '',
        tx.paidBy === 'me' ? 'Me' : maps.flatmateName,
        tx.appId ? maps.apps.get(tx.appId) ?? '' : '',
        tx.sourceId ? maps.sources.get(tx.sourceId) ?? '' : '',
        tx.splitMode,
        paiseToDecimalString(tx.amountPaise),
        paiseToDecimalString(impact.myExpensePaise),
        paiseToDecimalString(impact.balanceDeltaPaise),
        tx.note,
      ]),
    );
  }

  lines.push('');
  lines.push(toCsvRow(['Summary', formatDisplayMonth(summary.yearMonth)]));
  lines.push(toCsvRow(['Total Paid by Me (INR)', paiseToDecimalString(summary.totalPaidByMePaise)]));
  lines.push(toCsvRow(['My Actual Expense (INR)', paiseToDecimalString(summary.myExpensePaise)]));
  lines.push(toCsvRow(['Month Split Net (INR)', paiseToDecimalString(summary.expenseBalancePaise)]));
  lines.push(toCsvRow(['Settlements in Month (INR)', paiseToDecimalString(summary.settlementBalancePaise)]));

  return lines.join('\r\n');
}

export function buildCardStatementCsv(
  summary: CardStatementSummary,
  maps: ExportLookupMaps,
): string {
  const lines: string[] = [
    toCsvRow(['Card', summary.cardName]),
    toCsvRow(['Statement Month', formatDisplayMonth(summary.statementMonth)]),
    toCsvRow(['Cycle Start', summary.cycleStartDate]),
    toCsvRow(['Cycle End', summary.cycleEndDate]),
    toCsvRow(['Due Date', summary.dueDate]),
    toCsvRow(['Total to Pay Bank (INR)', paiseToDecimalString(summary.totalToPayBankPaise)]),
    toCsvRow([`${maps.flatmateName} Share (INR)`, paiseToDecimalString(summary.flatmateSharePaise)]),
    toCsvRow(['My Share (INR)', paiseToDecimalString(summary.mySharePaise)]),
    '',
    toCsvRow([
      'Date',
      'Type',
      'Merchant',
      'Category',
      'Paid Via',
      'Split Mode',
      'Amount (INR)',
      `${maps.flatmateName} Share (INR)`,
      'Note',
    ]),
  ];

  for (const tx of summary.transactions) {
    const impact = computeTransactionImpact(tx);
    lines.push(
      toCsvRow([
        tx.date,
        tx.type,
        tx.merchant,
        tx.categoryId ? maps.categories.get(tx.categoryId) ?? '' : '',
        tx.appId ? maps.apps.get(tx.appId) ?? '' : '',
        tx.splitMode,
        paiseToDecimalString(tx.type === 'refund' ? -tx.amountPaise : tx.amountPaise),
        paiseToDecimalString(impact.balanceDeltaPaise),
        tx.note,
      ]),
    );
  }

  return lines.join('\r\n');
}

/**
 * Lazy-loads jsPDF + autotable so the main app bundle stays fast.
 * Uses ASCII "INR " prefix in PDF because jsPDF's built-in Helvetica font does not include the ₹ glyph.
 */
function formatPdfInr(paise: number): string {
  return `INR ${formatPaise(paise, { includeSymbol: false })}`;
}

export async function downloadCalendarMonthPdf(
  summary: CalendarMonthSummary,
  maps: ExportLookupMaps,
): Promise<void> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);

  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const monthLabel = formatDisplayMonth(summary.yearMonth);

  doc.setFontSize(18);
  doc.setTextColor(15, 118, 110);
  doc.text('KhataFlow — Monthly Summary', 40, 48);
  doc.setFontSize(11);
  doc.setTextColor(89, 96, 111);
  doc.text(monthLabel, 40, 68);

  autoTable(doc, {
    startY: 84,
    head: [['Metric', 'Amount']],
    body: [
      ['Total paid by me', formatPdfInr(summary.totalPaidByMePaise)],
      ['My actual expense', formatPdfInr(summary.myExpensePaise)],
      [
        `Split net (${maps.flatmateName})`,
        summary.expenseBalancePaise >= 0
          ? `${maps.flatmateName} owes ${formatPdfInr(summary.expenseBalancePaise)}`
          : `You owe ${formatPdfInr(Math.abs(summary.expenseBalancePaise))}`,
      ],
      ['Settlements recorded in month', formatPdfInr(summary.settlementBalancePaise)],
    ],
    headStyles: { fillColor: [15, 118, 110] },
    styles: { fontSize: 10 },
    margin: { left: 40, right: 40 },
  });

  const rows = summary.transactions.map((tx) => {
    const impact = computeTransactionImpact(tx);
    return [
      formatDisplayDate(tx.date),
      tx.merchant || tx.type,
      tx.categoryId ? maps.categories.get(tx.categoryId) ?? '-' : '-',
      tx.paidBy === 'me' ? 'Me' : maps.flatmateName,
      formatPdfInr(tx.amountPaise),
      formatPdfInr(impact.myExpensePaise),
    ];
  });

  const afterFirst = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 180;

  autoTable(doc, {
    startY: afterFirst + 24,
    head: [['Date', 'Merchant', 'Category', 'Paid By', 'Amount', 'My Expense']],
    body: rows.length > 0 ? rows : [['-', 'No transactions', '-', '-', '-', '-']],
    headStyles: { fillColor: [20, 23, 29] },
    styles: { fontSize: 9 },
    margin: { left: 40, right: 40 },
  });

  doc.save(`khataflow-month-${summary.yearMonth}.pdf`);
}

export async function downloadCardStatementPdf(
  summary: CardStatementSummary,
  maps: ExportLookupMaps,
): Promise<void> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);

  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const monthLabel = formatDisplayMonth(summary.statementMonth);

  doc.setFontSize(18);
  doc.setTextColor(15, 118, 110);
  doc.text(`${summary.cardName} — Statement`, 40, 48);
  doc.setFontSize(11);
  doc.setTextColor(89, 96, 111);
  doc.text(
    `${monthLabel}  |  Cycle: ${formatDisplayDate(summary.cycleStartDate)} to ${formatDisplayDate(summary.cycleEndDate)}  |  Due: ${formatDisplayDate(summary.dueDate)}`,
    40,
    68,
  );

  autoTable(doc, {
    startY: 84,
    head: [['Metric', 'Amount']],
    body: [
      ['Total to pay bank', formatPdfInr(summary.totalToPayBankPaise)],
      ['My share inside bill', formatPdfInr(summary.mySharePaise)],
      [`${maps.flatmateName}'s share inside bill`, formatPdfInr(summary.flatmateSharePaise)],
    ],
    headStyles: { fillColor: [15, 118, 110] },
    styles: { fontSize: 10 },
    margin: { left: 40, right: 40 },
  });

  const rows = summary.transactions.map((tx) => {
    const impact = computeTransactionImpact(tx);
    return [
      formatDisplayDate(tx.date),
      tx.merchant,
      tx.appId ? maps.apps.get(tx.appId) ?? '-' : '-',
      tx.type === 'refund' ? `-${formatPdfInr(tx.amountPaise)}` : formatPdfInr(tx.amountPaise),
      formatPdfInr(impact.balanceDeltaPaise),
    ];
  });

  const afterFirst = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 170;

  autoTable(doc, {
    startY: afterFirst + 24,
    head: [['Date', 'Merchant', 'Paid Via', 'Amount', `${maps.flatmateName} Share`]],
    body: rows.length > 0 ? rows : [['-', 'No transactions in cycle', '-', '-', '-']],
    headStyles: { fillColor: [20, 23, 29] },
    styles: { fontSize: 9 },
    margin: { left: 40, right: 40 },
  });

  const slug = summary.cardName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'card';
  doc.save(`khataflow-${slug}-${summary.statementMonth}.pdf`);
}
