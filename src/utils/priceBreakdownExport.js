import { HONEYCOMB_MOTOR_LABEL } from './honeycombMotor';
import ExcelJS from 'exceljs';
import { formatMoney, formatPrice } from './formatters';
import { buildInvoiceLineItems, computeInvoiceTotals } from './invoiceExport';
import { estimateOptionTotals, optionGrandTotals } from './pricing';

const HEADERS = [
  { header: 'Item No', key: 'itemNo', width: 8 },
  { header: 'Location', key: 'location', width: 18 },
  { header: 'Width (Inches)', key: 'width', width: 14 },
  { header: 'Height (Inches)', key: 'height', width: 14 },
  { header: 'Type', key: 'type', width: 16 },
  { header: 'Cassette', key: 'cassette', width: 26 },
  { header: 'Price', key: 'price', width: 12 }
];

// A window (or the whole order) that's still a range - a Min-Max override or
// an estimate with no exact fabric - shows as "$140-$150", same as the quote
// screen; an exact price keeps the cents format. This file used to print only
// the low end, so a quote showing $140-$150 came out as just $140.
const fmtPrice = (min, max) => (
  typeof max === 'number' && Math.abs(max - min) >= 0.005
    ? formatPrice(min, max)
    : `$${formatMoney(min)}`
);

/**
 * Builds a client-facing "here's the breakdown" Excel workbook - the same
 * per-window prices Copy/Share already communicate as text, but with
 * dimensions and one row per window instead of a room-level summary line,
 * for the occasional client who wants the detail spelled out. Reuses
 * buildInvoiceLineItems/computeInvoiceTotals so this can never disagree
 * with the invoice or Current Pricing on the same numbers.
 */
export async function generatePriceBreakdownExcel(quote) {
  const { items } = buildInvoiceLineItems(quote);
  const totals = computeInvoiceTotals(quote, items);

  const workbook = new ExcelJS.Workbook();
  const sheetName = (quote.clientName || 'Quote').replace(/[^a-zA-Z0-9 _-]/g, '').slice(0, 31) || 'Quote';
  const ws = workbook.addWorksheet(sheetName);
  ws.columns = HEADERS;
  ws.getRow(1).font = { bold: true };

  items.forEach((it, idx) => {
    // it.solar now names the specific panel/wire (e.g. "AOK") instead of a
    // plain yes/no - a legacy `true` (an older saved quote) just shows "Solar".
    const solarLabel = it.solar ? ` + Solar${typeof it.solar === 'string' ? ` (${it.solar})` : ''}` : '';
    const type = it.motorSmart === 'Smart' ? `Smart${solarLabel}` : 'Manual';
    ws.addRow({
      itemNo: idx + 1,
      location: it.locationLabel,
      width: it.width,
      height: it.height,
      type,
      cassette: it.cassette || '',
      price: fmtPrice(it.unitPrice, it.unitPriceMax)
    });
  });

  // ✅ FIX: summary rows used to put the label under "Type" (column E) and
  // the value under "Price" (column F, the last one) - on a phone, most
  // spreadsheet apps only show the first 2-3 columns without scrolling
  // right, so every summary row (including Total) looked blank unless you
  // scrolled. Merging the row into one full-width cell with "Label: $Value"
  // combined means it's readable starting from column A, no scrolling
  // needed on any screen size.
  const summaryRow = (label, value, bold = false) => {
    const row = ws.addRow([]);
    ws.mergeCells(`A${row.number}:G${row.number}`); // A..G = every column, Price is last
    const cell = row.getCell(1);
    cell.value = value === '' ? label : `${label}: ${value}`;
    if (bold) cell.font = { bold: true };
    return row;
  };

  ws.addRow([]);
  if (totals.motorCount > 0) summaryRow(`Motor windows ${totals.motorCount} x $${formatMoney(totals.effectiveMotorCost)}`, `$${formatMoney(totals.motorGrandTotal)}`);
  if (totals.smallMotorCount > 0) summaryRow(`Motor with remote windows ${totals.smallMotorCount} x $${formatMoney(totals.effectiveSmallMotorCost)}`, `$${formatMoney(totals.smallMotorGrandTotal)}`);
  if (totals.honeycombMotorCount > 0) summaryRow(`${HONEYCOMB_MOTOR_LABEL} ${totals.honeycombMotorCount} x $${formatMoney(totals.effectiveHoneycombMotorCost)}`, `$${formatMoney(totals.honeycombMotorGrandTotal)}`);
  if (totals.solarCount > 0) summaryRow(`Solar windows ${totals.solarCount} x $${formatMoney(totals.effectiveSolarCost)}`, `$${formatMoney(totals.solarGrandTotal)}`);
  if (quote.hub?.included) {
    const hubLabel = quote.hub.quantity > 1 ? `Hub ${quote.hub.quantity} x $${formatMoney(quote.hub.price)}` : 'Hub';
    summaryRow(hubLabel, totals.hubTotal === 0 ? 'Complimentary' : `$${formatMoney(totals.hubTotal)}`);
  }
  summaryRow('Total', fmtPrice(totals.total, totals.totalMax), true);
  summaryRow(`Sales Tax ${formatMoney(totals.taxRate * 100)}%`, fmtPrice(totals.salesTax, totals.salesTaxMax));
  if (totals.otherExpensesAmount > 0) summaryRow(totals.otherExpensesLabel, `$${formatMoney(totals.otherExpensesAmount)}`);
  summaryRow('Grand Total', fmtPrice(totals.grandTotal, totals.grandTotalMax), true);

  // Undecided blind types (e.g. Roller + Zebra, no fabric yet): the Grand Total
  // above spans every option, so also list what the client pays for each one.
  const savedPrices = quote.editedPrices?.perWindowPrices || {};
  const options = estimateOptionTotals(quote.rooms, key => {
    const v = savedPrices[key];
    return (typeof v === 'number' || (v && typeof v === 'object')) ? v : null;
  }, quote.pricing || null);
  if (options) {
    const grand = optionGrandTotals(options, {
      motorGrandTotal: totals.motorGrandTotal, smallMotorGrandTotal: totals.smallMotorGrandTotal, honeycombMotorGrandTotal: totals.honeycombMotorGrandTotal,
      motorPrices: { regular: totals.effectiveMotorCost, small: totals.effectiveSmallMotorCost, honeycomb: totals.effectiveHoneycombMotorCost }, solarGrandTotal: totals.solarGrandTotal,
      hubTotal: totals.hubTotal, motorOnlyTotal: totals.motorOnlyTotal, taxRate: totals.taxRate, otherExpenses: totals.otherExpensesAmount
    });
    ws.addRow([]);
    summaryRow('Grand Total depends on the blind type chosen', '', true);
    options.types.forEach(t => summaryRow(`If all ${t}`, fmtPrice(grand[t].grandMin, grand[t].grandMax)));
  }

  return workbook.xlsx.writeBuffer();
}
