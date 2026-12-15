// "Paid in full" final invoice (owner's request, 2026-12-15): the same
// invoice, but it tells the client the job is paid - a PAID IN FULL stamp,
// the date it was paid and how (optional), and totals that end in
// "Balance Due $0" instead of Advance Payment / Remaining Balance.
// Prices are NOT touched: only the payment lines at the bottom change.
// Everything here is plain data so both the PDF and the Word file print
// exactly the same thing (they both read buildInvoiceModel).

import { formatMoney } from './formatters';

export const PAYMENT_METHODS = ['Cash', 'Check', 'Zelle', 'Card'];

export const PAID_GREEN = '15803D';

/** "2026-12-15" (from a date box) -> "December 15, 2026"; '' if not a real date. */
export function paidDateText(isoDate) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate || '').trim());
  if (!m) return '';
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  // Built in local time so the day never slips back by one (new Date('2026-12-15') is UTC midnight).
  const date = new Date(y, mo - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return '';
  return date.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
}

/** Today as "YYYY-MM-DD" in the phone's own time zone (for the date box). */
export function todayIso(now = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

/**
 * Cleans the `paid` option passed to buildInvoiceModel. Anything falsy = a
 * normal invoice (null). An unknown method is dropped rather than printed.
 * Returns { dateText, method } - either may be ''.
 */
export function normalizePaidInfo(paid) {
  if (!paid) return null;
  const info = typeof paid === 'object' ? paid : {};
  const method = PAYMENT_METHODS.includes(info.method) ? info.method : '';
  return { dateText: paidDateText(info.date), method };
}

/**
 * The payment lines at the bottom of the totals.
 * Not paid: Advance Payment + Remaining Balance (exactly as before).
 * Paid: an advance received earlier (0 < advance < grand) is shown with the
 * Final Payment that settled the rest, then Total Paid; with no advance,
 * just Amount Paid. Both end with Balance Due $0.
 */
export function paymentSummaryLines(grand, advanceAmount, paidInfo) {
  const advance = typeof advanceAmount === 'number' && Number.isFinite(advanceAmount) && advanceAmount > 0 ? advanceAmount : 0;
  if (!paidInfo) {
    return [
      { label: 'Advance Payment', value: `$${formatMoney(advanceAmount)}`, bold: true, color: '0e7490' },
      { label: 'Remaining Balance', value: `$${formatMoney(grand - advanceAmount)}`, bold: true, color: '0e7490' }
    ];
  }
  const lines = [];
  const finalPayment = Math.round((grand - advance) * 100) / 100;
  if (advance > 0 && finalPayment > 0) {
    lines.push({ label: 'Advance Payment (received)', value: `$${formatMoney(advance)}`, bold: true, color: '0e7490' });
    lines.push({ label: 'Final Payment (received)', value: `$${formatMoney(finalPayment)}`, bold: true, color: '0e7490' });
    lines.push({ label: 'Total Paid', value: `$${formatMoney(grand)}`, bold: true, color: PAID_GREEN });
  } else {
    lines.push({ label: 'Amount Paid', value: `$${formatMoney(grand)}`, bold: true, color: PAID_GREEN });
  }
  lines.push({ label: 'Balance Due', value: `$${formatMoney(0)}`, bold: true, color: PAID_GREEN });
  return lines;
}

/** Header lines under "Date:" on a paid invoice, e.g. ["Paid on: December 15, 2026", "Paid by: Zelle"]. */
export function paidHeaderLines(paidInfo) {
  if (!paidInfo) return [];
  const lines = [];
  if (paidInfo.dateText) lines.push(`Paid on: ${paidInfo.dateText}`);
  if (paidInfo.method) lines.push(`Paid by: ${paidInfo.method}`);
  return lines;
}

export const PAID_THANK_YOU = 'This invoice has been paid in full. Thank you for your business!';
