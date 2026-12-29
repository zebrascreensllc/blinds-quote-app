import {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, ImageRun,
  AlignmentType, WidthType, BorderStyle, VerticalAlign, ShadingType, HeadingLevel
} from 'docx';
import { PRICING_DATA } from '../data/pricingData';
import { SALES_TAX_RATE } from './constants';
import { calculateGroupQuote, getBlindTypeFromFabric, getHubTotal, estimateBlindTypes, motorizedWindowsInRoom, estimateOptionTotals, optionGrandTotals } from './pricing';
import { formatMoney, formatPrice, sizeForDisplay } from './formatters';
import { quoteCassetteLabel } from './cassette';
import { ROMAN, isRomanFabricRoom, isRomanRoom } from './roman';
import { blindTypeWithStyle, isOnlyHoneycombRoom } from './honeycomb';
import { INVOICE_BUSINESS, TERMS_AND_CONDITIONS, WARRANTY_SUMMARY, WARRANTY_SECTIONS } from './invoiceContent';
import zebraLogoUrl from '../assets/zebra-logo.png';
import { isSmallMotor, SMALL_MOTOR_INVOICE_LABEL, smallMotorClientCost } from './smallMotor';
import { isHoneycombMotor, honeycombMotorClientCost, HONEYCOMB_MOTOR_LABEL } from './honeycombMotor';
import { invoiceRemotes, remoteText } from './invoiceRemotes';
import { quoteMotorOnlyItems, motorOnlyClientLabel, MOTOR_ONLY_BLIND_TYPE } from './motorOnly';
import { normalizePaidInfo, paymentSummaryLines, paidHeaderLines, PAID_THANK_YOU, PAID_GREEN } from './paidInvoice';

const isRangeOverride = (v) => v !== null && typeof v === 'object' && typeof v.min === 'number' && typeof v.max === 'number';

/**
 * Expands a quote's rooms/windowGroups into one line item PER WINDOW (same
 * "expand every window as its own row" approach as Supplier Measurements'
 * expandQuoteIntoRows, kept separate here since this needs the price/motor
 * fields Supplier Measurements deliberately never touches - see
 * measurementUtils.js's isolation note). Unit price is each window's
 * effective per-window price EXCLUDING motor/solar margin (baseMinQuote or
 * its saved override) - same "shown separately, never swallowed into one
 * number" rule the rest of the app already follows for Motor/Solar.
 *
 * Returns { items, hasRangePricing } - hasRangePricing is true if any
 * window still has no exact fabric/price resolved, so the caller can warn
 * before generating a client-facing invoice with an estimate still baked in.
 */
// options.motorLabels (optional): { [`${room.id}_${groupIdx}`]: [label per
// window] } from invoiceMotorTypes.js - the motor/chain type set in the
// measurement sheet ("Smart - Wired", "Manual - Chain wand - White"). Plain
// strings only, so this file never imports measurement code.
export function buildInvoiceLineItems(quote, { motorLabels = null } = {}) {
  const storedPricing = quote.pricing || null;
  const fabricData = storedPricing?.PRICING_DATA || PRICING_DATA;
  const items = [];
  let hasRangePricing = false;

  (quote.rooms || []).forEach(room => {
    const fabricNumbers = (room.fabricInput || '').split(',').map(f => f.trim()).filter(f => f);
    let actualBlindType = (room.blindTypes || ['Roller'])[0];
    if (fabricNumbers.length > 0) {
      for (const fabricNum of fabricNumbers) {
        const detectedType = getBlindTypeFromFabric(fabricNum, fabricData);
        if (detectedType) { actualBlindType = detectedType; break; }
      }
    }
    const motorizedCount = motorizedWindowsInRoom(room);

    room.windowGroups.forEach((group, groupIdx) => {
      const q = calculateGroupQuote(group, fabricNumbers, estimateBlindTypes(room, fabricNumbers, actualBlindType), motorizedCount, storedPricing);
      const quantity = parseInt(group.quantity) || 1;
      const priceKey = `${room.id}_${groupIdx}`;
      const savedPrice = quote.editedPrices?.perWindowPrices?.[priceKey];

      // perWindowPrice is the LOW end (what the single-number invoice uses);
      // perWindowPriceMax is the high end, equal to it unless this window is
      // still a range - a custom Min-Max override, or an estimate with no
      // exact fabric. Mirrors how the on-screen totals add up (override min/
      // max, else baseMinQuote/baseMaxQuote), so the Price Breakdown can show
      // exactly the range the quote screen shows instead of only its low end.
      let perWindowPrice;
      let perWindowPriceMax;
      if (typeof savedPrice === 'number') {
        perWindowPrice = savedPrice;
        perWindowPriceMax = savedPrice;
      } else if (isRangeOverride(savedPrice)) {
        perWindowPrice = savedPrice.min;
        perWindowPriceMax = savedPrice.max;
        hasRangePricing = true;
      } else if (q.isRange) {
        perWindowPrice = q.baseMinQuote / quantity;
        perWindowPriceMax = q.baseMaxQuote / quantity;
        hasRangePricing = true;
      } else {
        perWindowPrice = q.baseMinQuote / quantity;
        perWindowPriceMax = q.baseMaxQuote / quantity;
      }

      const groupLabels = (motorLabels && Array.isArray(motorLabels[priceKey])) ? motorLabels[priceKey] : [];
      for (let i = 0; i < quantity; i++) {
        items.push({
          // Which saved window this row is (perWindowPrices key); not shown.
          priceKey,
          location: room.name || 'Room',
          // Which window this is (for the remote column): its room and its
          // place in the group (priceKey above names the group).
          roomId: room.id,
          windowIdx: i,
          // As the client reads sizes ("69 1/2", not the sheet's "69 8/16").
          width: sizeForDisplay(group.width),
          height: sizeForDisplay(group.height),
          motorSmart: group.controlType === 'Motor' ? 'Smart' : 'Manual',
          // Small motor: still Smart, but priced on its own line (see computeInvoiceTotals).
          smallMotor: isSmallMotor(group),
          // Top to Bottom / Day & Night honeycomb: its own motor price, whichever motor it is.
          honeycombMotor: isHoneycombMotor(room, group),
          // The specific type from the measurement sheet, if any (display only).
          // With no sheet label: a small motor reads "Motor with remote" and a
          // regular motor (Zigbee by default) "Smart motor" (owner, 2026-11-26).
          // A Cordless blind says "Cordless" (it used to print "Manual", 2026-12-16).
          motorLabel: typeof groupLabels[i] === 'string' && groupLabels[i].trim() ? groupLabels[i].trim() : (isSmallMotor(group) ? SMALL_MOTOR_INVOICE_LABEL : (group.controlType === 'Motor' ? 'Smart motor' : (group.controlType === 'Cordless' ? 'Cordless' : null))),
          // The exact type when a fabric is picked; otherwise every type
          // the room is still choosing between ("Roller / Zebra").
          // A honeycomb also says its type ("Honeycomb - Day & Night").
          blindType: blindTypeWithStyle(fabricNumbers.length > 0 ? (isRomanFabricRoom(room) ? ROMAN : actualBlindType) : (room.blindTypes || [actualBlindType]).join(' / '), group),
          // The room's fabric number(s) as typed, upper-cased ("82086K");
          // '' while no exact fabric is picked yet (an estimate).
          fabric: fabricNumbers.map(f => f.toUpperCase()).join(', '),
          // ✅ FIX: `!!group.solar` coerced away which panel/wire was
          // actually selected, collapsing it back down to a plain boolean -
          // exactly the "field exists, one consumer forgets to read it
          // properly" bug class. Keep the real value (a panel name string,
          // legacy `true`, or `false`) so callers can still tell which.
          solar: group.solar || false,
          // "Standard (S1)" unless a cassette was chosen on the quote.
          // A honeycomb has none.
          cassette: isOnlyHoneycombRoom(room) ? '' : quoteCassetteLabel(group, isRomanRoom(room)),
          unitPrice: perWindowPrice,
          unitPriceMax: perWindowPriceMax
        });
      }
    });
  });

  // Motor-only items (motors sold with no blind): one row per motor, after
  // the windows, at the item's own price. They are NOT counted in the
  // "Motor windows" lines (see computeInvoiceTotals) - their price is the row.
  quoteMotorOnlyItems(quote).forEach((mo, moIdx) => {
    for (let i = 0; i < mo.quantity; i++) {
      items.push({
        location: mo.location || MOTOR_ONLY_BLIND_TYPE,
        // For the remote column: the sheet's remotes for this item are filed
        // under `mo_${moIdx}`; with no sheet, motors at one location share a remote.
        priceKey: `mo_${moIdx}`,
        roomId: `motor-only:${String(mo.location || '').trim().toLowerCase()}`,
        windowIdx: i,
        width: '',
        height: '',
        motorSmart: 'Smart',
        motorOnly: true,
        smallMotor: false,
        honeycombMotor: false,
        // "(motor only)" so the client sees there is no blind on this line,
        // whichever columns were chosen.
        motorLabel: `${motorOnlyClientLabel(mo.kind)} (motor only)`,
        blindType: MOTOR_ONLY_BLIND_TYPE,
        fabric: '',
        solar: false,
        cassette: '',
        unitPrice: mo.price,
        unitPriceMax: mo.price
      });
    }
  });

  // Number same-named locations ("Living Room 1", "Living Room 2"...),
  // matching the reference invoice's format - same idea as Supplier
  // Measurements' getLocationLabel, kept separate since these are
  // deliberately isolated data models (see measurementUtils.js's note).
  const counts = {};
  items.forEach(it => { counts[it.location] = (counts[it.location] || 0) + 1; });
  const seen = {};
  items.forEach(it => {
    seen[it.location] = (seen[it.location] || 0) + 1;
    it.locationLabel = counts[it.location] > 1 ? `${it.location} ${seen[it.location]}` : it.location;
  });

  return { items, hasRangePricing };
}

// ---- docx building helpers --------------------------------------------

const CELL_MARGIN = { top: 60, bottom: 60, left: 100, right: 100 };
const THIN_BORDER = { style: BorderStyle.SINGLE, size: 2, color: '999999' };
const CELL_BORDERS = { top: THIN_BORDER, bottom: THIN_BORDER, left: THIN_BORDER, right: THIN_BORDER };
const NO_BORDERS = {
  top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }
};

// Row highlights (owner's request, 2026-11-14): Smart (motorized) windows
// light blue, Smart+Solar windows yellow - both strong enough to see on a
// phone screen - plus a key under the table naming each color used.
export const ROW_HIGHLIGHTS = {
  smart: { fill: 'BDD7EE', label: 'Smart (motorized)' },
  solar: { fill: 'FFE066', label: 'Solar' }
};
const rowHighlightKind = (it) => (it.solar ? 'solar' : it.motorSmart === 'Smart' ? 'smart' : null);

const headerCell = (text, widthDxa) => new TableCell({
  width: widthDxa ? { size: widthDxa, type: WidthType.DXA } : { size: 100, type: WidthType.PERCENTAGE },
  borders: CELL_BORDERS,
  margins: CELL_MARGIN,
  shading: { type: ShadingType.SOLID, color: '2a2a2a', fill: '2a2a2a' },
  verticalAlign: VerticalAlign.CENTER,
  children: [new Paragraph({ children: [new TextRun({ text, bold: true, size: 20, color: 'FFFFFF' })] })]
});

const bodyCell = (text, { align = AlignmentType.LEFT, bold = false, widthDxa, fill } = {}) => new TableCell({
  width: widthDxa ? { size: widthDxa, type: WidthType.DXA } : { size: 100, type: WidthType.PERCENTAGE },
  borders: CELL_BORDERS,
  margins: CELL_MARGIN,
  ...(fill ? { shading: { type: ShadingType.CLEAR, color: 'auto', fill } } : {}),
  verticalAlign: VerticalAlign.CENTER,
  children: [new Paragraph({ alignment: align, children: [new TextRun({ text: String(text), bold, size: 20 })] })]
});

// A totals row: the label spans every column but the last, the value sits
// under the last column - works for any number of chosen columns (>= 2).
// keepNext keeps every totals row on the same page as the row after it, so
// Word never splits the totals block across two pages.
const summaryRow = (label, value, colCount, { bold = false, valueColor = '000000', keepNext = false } = {}) => new TableRow({
  cantSplit: true,
  children: [
    new TableCell({
      columnSpan: colCount - 1,
      borders: CELL_BORDERS,
      margins: CELL_MARGIN,
      children: [new Paragraph({ keepNext, alignment: AlignmentType.RIGHT, children: [new TextRun({ text: label, bold, size: 20 })] })]
    }),
    new TableCell({
      borders: CELL_BORDERS,
      margins: CELL_MARGIN,
      children: [new Paragraph({ keepNext, alignment: AlignmentType.RIGHT, children: [new TextRun({ text: value, bold, size: 20, color: valueColor })] })]
    })
  ]
});

const TABLE_WIDTH_DXA = 10800; // 8.5in page - 2 x 0.5in margins

const DOCX_ALIGN = { left: AlignmentType.LEFT, center: AlignmentType.CENTER, right: AlignmentType.RIGHT };

const bulletParagraph = (text) => new Paragraph({ bullet: { level: 0 }, spacing: { after: 80 }, children: [new TextRun({ text, size: 20 })] });

/**
 * Builds the invoice number + line for record-keeping - there's no
 * persisted sequence counter, so this derives a stable, sortable, unique-
 * per-quote id from the creation date + the quote's own id rather than
 * needing new Firestore-backed state just for this.
 */
function buildInvoiceNumber(quote, prefix = 'INV') {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const idTail = String(quote.id || '').replace(/[^a-zA-Z0-9]/g, '').slice(-5).toUpperCase() || '00000';
  return `${prefix}-${datePart}-${idTail}`;
}

// A price that may still be a range ("$140-$150", whole dollars, like the
// quote screen); an exact price keeps cents. Same rule as the Price
// Breakdown Excel. Used by the client QUOTE document only - the invoice is
// always a single number.
const signedMoney = (n) => (n < 0 ? `-$${formatMoney(-n)}` : `$${formatMoney(n)}`);

export const fmtMaybeRange = (min, max) => (
  typeof max === 'number' && Math.abs(max - min) >= 0.005
    ? formatPrice(min, max)
    : `$${formatMoney(min)}`
);

/**
 * Cost math shared by the invoice and the price breakdown Excel - keeping
 * this in one place means the two can never disagree on Motor/Solar/Hub/
 * Tax/Grand Total for the same quote.
 */
export function computeInvoiceTotals(quote, items, { advanceAmount = 0, discountAmount = 0 } = {}) {
  const storedPricing = quote.pricing || null;
  // Motors ON blinds only - a motor-only row is priced by its own row.
  const motorCount = items.filter(it => it.motorSmart === 'Smart' && !it.smallMotor && !it.honeycombMotor && !it.motorOnly).length;
  const smallMotorCount = items.filter(it => it.motorSmart === 'Smart' && it.smallMotor && !it.honeycombMotor && !it.motorOnly).length;
  const honeycombMotorCount = items.filter(it => it.honeycombMotor).length;
  const effectiveHoneycombMotorCost = honeycombMotorClientCost(storedPricing, quote.editedPrices);
  const honeycombMotorGrandTotal = honeycombMotorCount * effectiveHoneycombMotorCost;
  const motorOnlyTotal = items.filter(it => it.motorOnly).reduce((sum, it) => sum + it.unitPrice, 0);
  const effectiveSmallMotorCost = smallMotorClientCost(storedPricing, quote.editedPrices);
  const smallMotorGrandTotal = smallMotorCount * effectiveSmallMotorCost;
  const solarCount = (quote.rooms || []).reduce((sum, room) => sum + room.windowGroups.filter(g => g.solar).reduce((s2, g) => s2 + (parseInt(g.quantity) || 0), 0), 0);
  const effectiveMotorCost = typeof quote.editedPrices?.motorCost === 'number' ? quote.editedPrices.motorCost : (storedPricing?.MOTOR_COST_CLIENT || 80);
  const effectiveSolarCost = typeof quote.editedPrices?.solarCost === 'number' ? quote.editedPrices.solarCost : (storedPricing?.SOLAR_COST_CLIENT || 40);
  const motorGrandTotal = motorCount * effectiveMotorCost;
  const solarGrandTotal = solarCount * effectiveSolarCost;
  const hubTotal = getHubTotal(quote);

  const itemsSubtotal = items.reduce((sum, it) => sum + it.unitPrice, 0);
  const itemsSubtotalMax = items.reduce((sum, it) => sum + (typeof it.unitPriceMax === 'number' ? it.unitPriceMax : it.unitPrice), 0);
  const total = itemsSubtotal + motorGrandTotal + smallMotorGrandTotal + honeycombMotorGrandTotal + solarGrandTotal + hubTotal;
  const totalMax = itemsSubtotalMax + motorGrandTotal + smallMotorGrandTotal + honeycombMotorGrandTotal + solarGrandTotal + hubTotal;
  const taxRate = typeof quote.editedPrices?.taxRate === 'number' ? quote.editedPrices.taxRate : (storedPricing?.SALES_TAX_RATE || SALES_TAX_RATE);
  const salesTax = total * taxRate;
  const salesTaxMax = totalMax * taxRate;
  // ✅ NEW: Other Expenses - flat, untaxed, quote-level charge (old blind
  // removal, misc fees). Added after tax, same as discountAmount above -
  // matches QuoteDetailScreen.js's grandMin/grandMax so this invoice can
  // never disagree with what the client already saw on-screen.
  const otherExpensesAmount = typeof quote.editedPrices?.otherExpenses?.amount === 'number' ? quote.editedPrices.otherExpenses.amount : 0;
  const otherExpensesLabel = quote.editedPrices?.otherExpenses?.label || 'Other Expenses';
  const grandTotal = total + salesTax - discountAmount + otherExpensesAmount;
  const grandTotalMax = totalMax + salesTaxMax - discountAmount + otherExpensesAmount;
  const remainingBalance = grandTotal - advanceAmount;

  return {
    motorCount, solarCount, effectiveMotorCost, effectiveSolarCost, motorGrandTotal, solarGrandTotal, hubTotal,
    smallMotorCount, effectiveSmallMotorCost, smallMotorGrandTotal, motorOnlyTotal,
    honeycombMotorCount, effectiveHoneycombMotorCost, honeycombMotorGrandTotal,
    itemsSubtotal, itemsSubtotalMax, total, totalMax, taxRate, salesTax, salesTaxMax, otherExpensesAmount, otherExpensesLabel, grandTotal, grandTotalMax, remainingBalance
  };
}

// ---- invoice table: the owner picks which columns appear ----------------

/**
 * Every column the line-item table can show, in display order. The owner
 * ticks which ones they want each time they create an invoice; the Word
 * and the PDF invoice are both built from buildInvoiceModel() below, so the
 * two formats always show the same columns, rows and totals.
 */
export const INVOICE_COLUMNS = [
  { key: 'itemNo', label: 'Item No', align: 'center', weight: 0.9 },
  { key: 'location', label: 'LOCATION', align: 'left', weight: 2.2 },
  { key: 'count', label: 'Count', align: 'center', weight: 0.8 },
  { key: 'width', label: 'Width (Inches)', align: 'center', weight: 1.1 },
  { key: 'height', label: 'Height (Inches)', align: 'center', weight: 1.1 },
  { key: 'blindType', label: 'Blind Type', align: 'center', weight: 1.3 },
  // Not a checkbox of its own: when Blind Type is ticked, the invoice sheet
  // asks "show the fabric number too?" and Yes adds this column right after
  // it (owner's request, 2026-11-16). It never appears without Blind Type.
  { key: 'fabric', label: 'Fabric No', align: 'center', weight: 1.1, needs: 'blindType' },
  { key: 'motorSmart', label: 'Manual/Smart', align: 'center', weight: 1.4 },
  // The remote + channel of each motorized window (owner's request,
  // 2026-12-10). Left out by itself when the quote has no motors.
  { key: 'remote', label: 'Remote', align: 'center', weight: 1.6 },
  // Optional (owner's request, 2026-11-24): the cassette chosen on the quote.
  { key: 'cassette', label: 'Cassette', align: 'center', weight: 1.8 },
  { key: 'unitPrice', label: 'UNIT PRICE', align: 'right', weight: 1.4 }
];

// Used the first time (before the owner has made a choice on this phone):
// the columns of the business's reference invoice.
export const DEFAULT_INVOICE_COLUMN_KEYS = ['itemNo', 'location', 'count', 'width', 'height', 'motorSmart', 'remote', 'unitPrice'];

/**
 * Turns any saved/passed column choice into a safe, ordered list of known
 * column keys. Unknown keys are dropped, order always follows
 * INVOICE_COLUMNS, and anything that leaves fewer than 2 columns (the
 * totals rows need a label cell AND a value cell) falls back to the
 * default set, so a bad saved choice can never produce a broken table.
 */
export function normalizeInvoiceColumns(keys) {
  const wanted = new Set(Array.isArray(keys) ? keys : []);
  const cleaned = INVOICE_COLUMNS
    .filter(c => wanted.has(c.key) && (!c.needs || wanted.has(c.needs)))
    .map(c => c.key);
  return cleaned.length >= 2 ? cleaned : [...DEFAULT_INVOICE_COLUMN_KEYS];
}

const blankIfMissing = (v) => (v === null || v === undefined ? '' : String(v).trim());

function invoiceCellText(key, it, idx, isQuote = false) {
  switch (key) {
    case 'itemNo': return String(idx + 1);
    case 'location': return it.locationLabel;
    case 'count': return '1';
    case 'width': return blankIfMissing(it.width);
    case 'height': return blankIfMissing(it.height);
    case 'blindType': return blankIfMissing(it.blindType);
    case 'fabric': return blankIfMissing(it.fabric);
    case 'motorSmart': {
      const base = it.motorLabel || it.motorSmart;
      return it.solar ? `${base}+Solar` : base;
    }
    case 'cassette': return blankIfMissing(it.cassette);
    case 'remote': return blankIfMissing(it.remoteText);
    // The quote shows a still-estimated window as its range; the invoice
    // always prints the low end (it warns about that before creating).
    case 'unitPrice': return isQuote ? fmtMaybeRange(it.unitPrice, it.unitPriceMax) : `$${formatMoney(it.unitPrice)}`;
    default: return '';
  }
}

/**
 * Remotes for the table and totals: sets each item's remoteText, drops the
 * Remote column when no window is motorized (it would be all blank), and
 * returns the "Remotes included" totals row (or null).
 */
function applyRemotes(items, columnKeys, sheetRemotes) {
  const info = invoiceRemotes(items, sheetRemotes);
  items.forEach((it, i) => { it.remoteText = remoteText(info.perItem[i]); });
  let keys = columnKeys;
  if (info.source === 'none' && keys.includes('remote')) {
    const without = keys.filter(k => k !== 'remote');
    if (without.length >= 2) keys = without;
  }
  const row = info.count > 0 ? { label: 'Remotes included', value: String(info.count), bold: true } : null;
  return { keys, row, info };
}

/**
 * Everything both invoice formats print, as plain data: header facts, the
 * chosen columns, one row of cell text per window, and the totals rows.
 * advanceAmount/discountAmount are plain numbers (0 if not applicable).
 *
 * Unit Price column NOT shown: the totals block is only Grand Total,
 * Advance Payment and Remaining Balance - always, whatever the price.
 * Unit Price column shown: the full breakdown (Motor, Solar, Hub, Total,
 * Sales Tax, Discount, Grand Total, Advance, Remaining).
 *
 * finalPrice (optional number): a final price agreed with the client
 * instead of the calculated one. discountAmount is ignored then (the agreed
 * price already includes any discount). With the breakdown shown, one
 * "Discount" (or "Price adjustment" if the agreed price is higher) line
 * makes it add up exactly to finalPrice.
 */
export function buildInvoiceModel(quote, { advanceAmount = 0, discountAmount = 0, columns, finalPrice = null, motorLabels = null, remotes = null, docType = 'invoice', paid = null } = {}) {
  if (docType === 'quote') return buildQuoteDocModel(quote, { discountAmount, columns, motorLabels, remotes });
  // paid = { date: 'YYYY-MM-DD' } for a "Paid in full" final
  // invoice (utils/paidInvoice.js). Only the payment lines change.
  const paidInfo = normalizePaidInfo(paid);
  const useFinalPrice = typeof finalPrice === 'number' && Number.isFinite(finalPrice) && finalPrice >= 0;
  if (useFinalPrice) discountAmount = 0;
  const { items } = buildInvoiceLineItems(quote, { motorLabels });
  const {
    motorCount, solarCount, effectiveMotorCost, effectiveSolarCost, motorGrandTotal, solarGrandTotal, hubTotal,
    smallMotorCount, effectiveSmallMotorCost, smallMotorGrandTotal,
    honeycombMotorCount, effectiveHoneycombMotorCost, honeycombMotorGrandTotal,
    total, taxRate, salesTax, otherExpensesAmount, otherExpensesLabel, grandTotal
  } = computeInvoiceTotals(quote, items, { advanceAmount, discountAmount });

  const { keys: columnKeys, row: remotesRow } = applyRemotes(items, normalizeInvoiceColumns(columns || DEFAULT_INVOICE_COLUMN_KEYS), remotes);
  const cols = columnKeys.map(k => INVOICE_COLUMNS.find(c => c.key === k));
  const rows = items.map((it, idx) => cols.map(c => invoiceCellText(c.key, it, idx)));
  // Smart and solar windows are highlighted (whole row) so they're easy to
  // spot, whichever columns were chosen. One fill hex (or null) per row.
  const kinds = items.map(rowHighlightKind);
  const highlights = {
    rowFills: kinds.map(k => (k ? ROW_HIGHLIGHTS[k].fill : null)),
    highlightKey: ['smart', 'solar'].filter(k => kinds.includes(k)).map(k => ROW_HIGHLIGHTS[k])
  };

  // How many remotes the client gets, first in the totals (not money).
  const summary = remotesRow ? [remotesRow] : [];
  const showsUnitPrice = columnKeys.includes('unitPrice');
  // No Unit Price column -> no breakdown at all (the owner's rule): just
  // Grand Total (agreed price, or the calculated one incl. tax/discount),
  // Advance Payment and Remaining Balance.
  if (!showsUnitPrice) {
    const shortGrand = useFinalPrice ? finalPrice : grandTotal;
    summary.push({ label: 'Grand Total', value: `$${formatMoney(shortGrand)}`, bold: true });
    summary.push(...paymentSummaryLines(shortGrand, advanceAmount, paidInfo));
    return withPaid(finishModel(quote, cols, rows, highlights, summary, grandTotal, shortGrand, paidInfo ? 0 : shortGrand - advanceAmount), paidInfo);
  }
  if (motorCount > 0) summary.push({ label: `Motor windows ${motorCount}*$${formatMoney(effectiveMotorCost)}`, value: `$${formatMoney(motorGrandTotal)}` });
  if (smallMotorCount > 0) summary.push({ label: `${SMALL_MOTOR_INVOICE_LABEL} windows ${smallMotorCount}*$${formatMoney(effectiveSmallMotorCost)}`, value: `$${formatMoney(smallMotorGrandTotal)}` });
  if (honeycombMotorCount > 0) summary.push({ label: `${HONEYCOMB_MOTOR_LABEL} ${honeycombMotorCount}*$${formatMoney(effectiveHoneycombMotorCost)}`, value: `$${formatMoney(honeycombMotorGrandTotal)}` });
  if (solarCount > 0) summary.push({ label: `Solar windows ${solarCount}*$${formatMoney(effectiveSolarCost)}`, value: `$${formatMoney(solarGrandTotal)}` });
  if (quote.hub?.included) {
    const hubLabel = quote.hub.quantity > 1 ? `Hub ${quote.hub.quantity}*$${formatMoney(quote.hub.price)}` : 'Hub';
    summary.push({ label: hubLabel, value: hubTotal === 0 ? 'Complimentary' : `$${formatMoney(hubTotal)}` });
  }
  summary.push({ label: 'Total', value: `$${formatMoney(total)}`, bold: true });
  summary.push({ label: `Sales Tax ${formatMoney(taxRate * 100)}%`, value: `$${formatMoney(salesTax)}` });
  if (discountAmount > 0) summary.push({ label: 'Discount', value: `-$${formatMoney(discountAmount)}`, color: 'CC0000' });
  // Any amount that changes the Grand Total gets its line, so the totals add up
  // (an older quote may hold a negative one, see cleanOtherExpenses).
  if (otherExpensesAmount !== 0) summary.push({ label: otherExpensesLabel, value: signedMoney(otherExpensesAmount) });
  // Agreed final price with the breakdown shown: one adjustment line bridges
  // the calculated Grand Total to the agreed one (rounded to cents first so
  // a sub-cent difference never prints as "-$0").
  const finalGrand = useFinalPrice ? finalPrice : grandTotal;
  if (useFinalPrice) {
    const diff = Math.round((finalPrice - grandTotal) * 100) / 100;
    if (diff < 0) summary.push({ label: 'Discount', value: `-$${formatMoney(-diff)}`, color: 'CC0000' });
    else if (diff > 0) summary.push({ label: 'Price adjustment', value: `$${formatMoney(diff)}` });
  }
  const finalRemaining = paidInfo ? 0 : finalGrand - advanceAmount;
  summary.push({ label: 'Grand Total', value: `$${formatMoney(finalGrand)}`, bold: true });
  summary.push(...paymentSummaryLines(finalGrand, advanceAmount, paidInfo));

  return withPaid(finishModel(quote, cols, rows, highlights, summary, grandTotal, finalGrand, finalRemaining), paidInfo);
}

// A paid invoice: the stamp + a "Paid on" line in the header and a
// thank-you note under the totals. An unpaid invoice gets paid: null and
// prints exactly as before.
function withPaid(model, paidInfo) {
  if (!paidInfo) return { ...model, paid: null, paidHeaderLines: [] };
  return { ...model, paid: paidInfo, paidHeaderLines: paidHeaderLines(paidInfo), notes: [...model.notes, PAID_THANK_YOU] };
}

/**
 * The client QUOTE document (owner's request, 2026-11-24): the invoice's
 * look - letterhead, chosen columns, highlights, terms/warranty - but it is
 * an offer, not a bill: "Quote #" / "Prepared For", no Advance Payment or
 * Remaining Balance, and a window still without an exact fabric shows its
 * price RANGE (like the quote screen and the Price Breakdown Excel) instead
 * of quietly using the low end. Rooms still choosing between blind types
 * also get "If all Roller / If all Zebra" totals. All money comes from
 * buildInvoiceLineItems/computeInvoiceTotals/estimateOptionTotals, so it
 * matches the quote screen and the Price Breakdown Excel exactly.
 */
function buildQuoteDocModel(quote, { discountAmount = 0, columns, motorLabels = null, remotes = null }) {
  const discount = typeof discountAmount === 'number' && Number.isFinite(discountAmount) && discountAmount > 0 ? discountAmount : 0;
  const { items, hasRangePricing } = buildInvoiceLineItems(quote, { motorLabels });
  const totals = computeInvoiceTotals(quote, items, { discountAmount: discount });
  const { keys: columnKeys, row: remotesRow } = applyRemotes(items, normalizeInvoiceColumns(columns || DEFAULT_INVOICE_COLUMN_KEYS), remotes);
  const cols = columnKeys.map(k => INVOICE_COLUMNS.find(c => c.key === k));
  const rows = items.map((it, idx) => cols.map(c => invoiceCellText(c.key, it, idx, true)));
  const kinds = items.map(rowHighlightKind);
  const highlights = {
    rowFills: kinds.map(k => (k ? ROW_HIGHLIGHTS[k].fill : null)),
    highlightKey: ['smart', 'solar'].filter(k => kinds.includes(k)).map(k => ROW_HIGHLIGHTS[k])
  };

  const summary = remotesRow ? [remotesRow] : [];
  if (columnKeys.includes('unitPrice')) {
    if (totals.motorCount > 0) summary.push({ label: `Motor windows ${totals.motorCount}*$${formatMoney(totals.effectiveMotorCost)}`, value: `$${formatMoney(totals.motorGrandTotal)}` });
    if (totals.smallMotorCount > 0) summary.push({ label: `${SMALL_MOTOR_INVOICE_LABEL} windows ${totals.smallMotorCount}*$${formatMoney(totals.effectiveSmallMotorCost)}`, value: `$${formatMoney(totals.smallMotorGrandTotal)}` });
    if (totals.honeycombMotorCount > 0) summary.push({ label: `${HONEYCOMB_MOTOR_LABEL} ${totals.honeycombMotorCount}*$${formatMoney(totals.effectiveHoneycombMotorCost)}`, value: `$${formatMoney(totals.honeycombMotorGrandTotal)}` });
    if (totals.solarCount > 0) summary.push({ label: `Solar windows ${totals.solarCount}*$${formatMoney(totals.effectiveSolarCost)}`, value: `$${formatMoney(totals.solarGrandTotal)}` });
    if (quote.hub?.included) {
      const hubLabel = quote.hub.quantity > 1 ? `Hub ${quote.hub.quantity}*$${formatMoney(quote.hub.price)}` : 'Hub';
      summary.push({ label: hubLabel, value: totals.hubTotal === 0 ? 'Complimentary' : `$${formatMoney(totals.hubTotal)}` });
    }
    summary.push({ label: 'Total', value: fmtMaybeRange(totals.total, totals.totalMax), bold: true });
    summary.push({ label: `Sales Tax ${formatMoney(totals.taxRate * 100)}%`, value: fmtMaybeRange(totals.salesTax, totals.salesTaxMax) });
    if (discount > 0) summary.push({ label: 'Discount', value: `-$${formatMoney(discount)}`, color: 'CC0000' });
    if (totals.otherExpensesAmount !== 0) summary.push({ label: totals.otherExpensesLabel, value: signedMoney(totals.otherExpensesAmount) });
  }
  summary.push({ label: 'Grand Total', value: fmtMaybeRange(totals.grandTotal, totals.grandTotalMax), bold: true, color: '0e7490' });

  // Undecided blind types: what the client pays for each choice.
  const savedPrices = quote.editedPrices?.perWindowPrices || {};
  const options = estimateOptionTotals(quote.rooms, key => {
    const v = savedPrices[key];
    return (typeof v === 'number' || (v && typeof v === 'object')) ? v : null;
  }, quote.pricing || null);
  let optionGrand = null;
  if (options) {
    optionGrand = optionGrandTotals(options, {
      motorGrandTotal: totals.motorGrandTotal, smallMotorGrandTotal: totals.smallMotorGrandTotal, honeycombMotorGrandTotal: totals.honeycombMotorGrandTotal,
      motorPrices: { regular: totals.effectiveMotorCost, small: totals.effectiveSmallMotorCost, honeycomb: totals.effectiveHoneycombMotorCost }, solarGrandTotal: totals.solarGrandTotal,
      hubTotal: totals.hubTotal, motorOnlyTotal: totals.motorOnlyTotal, taxRate: totals.taxRate, otherExpenses: totals.otherExpensesAmount
    });
    options.types.forEach(t => summary.push({ label: `If all ${t}`, value: fmtMaybeRange(optionGrand[t].grandMin - discount, optionGrand[t].grandMax - discount) }));
  }

  const notes = [];
  if (hasRangePricing) notes.push('Prices shown as a range are estimates until the exact fabric is chosen.');
  if (options) notes.push(`Some rooms are still choosing between ${options.types.join(' and ')}. The "If all" lines show the Grand Total for each choice.`);

  const model = finishModel(quote, cols, rows, highlights, summary, totals.grandTotal, totals.grandTotal, totals.grandTotal, 'quote');
  return { ...model, grandTotalMax: totals.grandTotalMax, optionGrand, notes };
}

function finishModel(quote, cols, rows, highlights, summary, calculatedGrandTotal, grandTotal, remainingBalance, docType = 'invoice') {
  const isQuote = docType === 'quote';
  return {
    docType,
    // What the header and the client block are called on this document.
    numberLabel: isQuote ? 'Quote #' : 'Invoice #',
    billToHeading: isQuote ? 'Prepared For:' : 'Bill To:',
    notes: [],
    invoiceNumber: buildInvoiceNumber(quote, isQuote ? 'QT' : 'INV'),
    dateText: new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }),
    // "Client: / Phone: / Address:" in that order, as the owner asked.
    // A blank one is left out so nothing prints an empty label.
    billTo: [['Client', quote.clientName], ['Phone', quote.clientPhone], ['Address', quote.location]]
      .map(([label, v]) => ({ label, value: String(v || '').trim() }))
      .filter(l => l.value),
    columns: cols,
    rows,
    rowFills: highlights.rowFills,
    highlightKey: highlights.highlightKey,
    summary,
    calculatedGrandTotal,
    grandTotal,
    remainingBalance
  };
}

/** Safe download file name for an invoice of this quote. */
// "<client name>-invoice-zebrascreensllc.pdf" (owner's request). Only
// characters a file name can't hold are dropped; spaces are kept.
export function invoiceFileName(quote, ext, docType = 'invoice') {
  const raw = String((quote && (quote.clientName || quote.quoteName)) || '');
  const name = raw.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '') || 'Client';
  const kind = docType === 'quote' ? 'quote' : docType === 'paid' ? 'paid-invoice' : 'invoice';
  return `${name}-${kind}-zebrascreensllc.${ext}`;
}

// Fetched once and reused: the invoice dialog preloads it so that, by the
// time a button is tapped, creating the file needs no network wait (this
// keeps the iPhone share sheet allowed to open). A failed fetch is forgotten
// so the next try fetches again.
let logoPromise = null;
// The logo is fetched from the app's own files. With no signal at a client's
// house that fetch failed, so "Create Invoice" / "Download Quote" failed too
// (2026-12-16). Now: a copy is kept on the phone (localStorage) the first
// time it loads, the app warms it up when it starts, and if there's still no
// logo the file is made without it instead of failing.
const LOGO_CACHE_KEY = 'zebraInvoiceLogo-v1';
const bytesToBase64 = (buf) => {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};
const base64ToBytes = (b64) => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
};
function cachedLogo() {
  try {
    const b64 = typeof localStorage !== 'undefined' ? localStorage.getItem(LOGO_CACHE_KEY) : null;
    return b64 ? base64ToBytes(b64) : null;
  } catch (e) {
    return null;
  }
}
export function loadLogoBytes() {
  if (!logoPromise) {
    logoPromise = fetch(zebraLogoUrl)
      .then(response => {
        if (!response.ok) throw new Error(`Logo request failed (${response.status})`);
        return response.arrayBuffer();
      })
      .then(buf => {
        try { if (typeof localStorage !== 'undefined' && !localStorage.getItem(LOGO_CACHE_KEY)) localStorage.setItem(LOGO_CACHE_KEY, bytesToBase64(buf)); } catch (e) { /* storage full: still fine online */ }
        return buf;
      })
      .catch(err => {
        logoPromise = null;
        const cached = cachedLogo();
        if (cached) return cached;
        throw err;
      });
  }
  return logoPromise;
}
// For making a file: the logo, or null (the file is made without it) when
// there is no signal and no copy on the phone yet.
export async function logoBytesOrNull() {
  try {
    return await loadLogoBytes();
  } catch (e) {
    console.warn('Invoice logo unavailable (no signal?) - making the file without it.', e);
    return null;
  }
}

/**
 * Builds the docx.Document object (not yet packed to a file) - split out
 * from generateInvoiceDocx so it can be exercised directly in a Node test
 * with real logo bytes from disk, without needing the browser's fetch API.
 */
export function buildInvoiceDocument(quote, options = {}, logoBytes) {
  const model = buildInvoiceModel(quote, options);
  const colCount = model.columns.length;
  // Same relative column widths as the PDF (Location wider, Count narrow),
  // in twentieths of a point across the 7.5in printable width.
  const totalWeight = model.columns.reduce((s, c) => s + c.weight, 0);
  const widthsDxa = model.columns.map(c => Math.round((c.weight / totalWeight) * TABLE_WIDTH_DXA));

  const headerTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: NO_BORDERS,
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: 60, type: WidthType.PERCENTAGE },
            borders: NO_BORDERS,
            children: [
              ...(logoBytes ? [new Paragraph({ children: [new ImageRun({ type: 'png', data: logoBytes, transformation: { width: 200, height: 59 } })] })] : [new Paragraph({ children: [new TextRun({ text: INVOICE_BUSINESS.name || 'Zebra Screens & Rollers', bold: true, size: 32 })] })]),
              new Paragraph({ spacing: { before: 100 }, children: [new TextRun({ text: INVOICE_BUSINESS.tagline, italics: true, size: 20 })] }),
              new Paragraph({ children: [new TextRun({ text: INVOICE_BUSINESS.addressLine1, size: 18, color: '555555' })] }),
              new Paragraph({ children: [new TextRun({ text: INVOICE_BUSINESS.addressLine2, size: 18, color: '555555' })] }),
              new Paragraph({ children: [new TextRun({ text: `Phone: ${INVOICE_BUSINESS.phone}`, size: 18, color: '555555' })] }),
              new Paragraph({ children: [new TextRun({ text: `Email: ${INVOICE_BUSINESS.email}`, size: 18, color: '555555' })] })
            ]
          }),
          new TableCell({
            width: { size: 40, type: WidthType.PERCENTAGE },
            borders: NO_BORDERS,
            children: [
              new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: `${model.numberLabel}: ${model.invoiceNumber}`, bold: true, size: 20 })] }),
              new Paragraph({ alignment: AlignmentType.RIGHT, spacing: { before: 60 }, children: [new TextRun({ text: `Date: ${model.dateText}`, bold: true, size: 20 })] }),
              ...(model.paid ? [
                ...model.paidHeaderLines.map(line => new Paragraph({ alignment: AlignmentType.RIGHT, spacing: { before: 60 }, children: [new TextRun({ text: line, bold: true, size: 20, color: PAID_GREEN })] })),
                new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  spacing: { before: 160 },
                  border: ['top', 'bottom', 'left', 'right'].reduce((b, side) => ({ ...b, [side]: { style: BorderStyle.SINGLE, size: 18, color: PAID_GREEN, space: 4 } }), {}),
                  children: [new TextRun({ text: 'PAID IN FULL', bold: true, size: 36, color: PAID_GREEN })]
                })
              ] : [])
            ]
          })
        ]
      }),
      new TableRow({
        children: [
          new TableCell({
            borders: NO_BORDERS,
            children: [
              new Paragraph({ spacing: { before: 200 }, children: [new TextRun({ text: model.billToHeading, bold: true, size: 20 })] }),
              ...model.billTo.map(line => new Paragraph({ children: [
                new TextRun({ text: `${line.label}: `, bold: true, size: 20 }),
                new TextRun({ text: line.value, size: 20 })
              ] }))
            ]
          }),
          new TableCell({ borders: NO_BORDERS, children: [new Paragraph({ children: [] })] })
        ]
      })
    ]
  });

  const itemRows = model.rows.map((cells, r) => new TableRow({
    children: cells.map((text, i) => bodyCell(text, { align: DOCX_ALIGN[model.columns[i].align], widthDxa: widthsDxa[i], fill: model.rowFills[r] || undefined }))
  }));

  const summaryRows = model.summary.map((s, i) => summaryRow(s.label, s.value, colCount, { bold: !!s.bold, valueColor: s.color || '000000', keepNext: i < model.summary.length - 1 }));

  const itemsTable = new Table({
    width: { size: TABLE_WIDTH_DXA, type: WidthType.DXA },
    columnWidths: widthsDxa,
    rows: [
      new TableRow({ tableHeader: true, children: model.columns.map((c, i) => headerCell(c.label.replace('/', '/\u200B'), widthsDxa[i])) }),
      ...itemRows,
      ...summaryRows
    ]
  });

  const termsParagraphs = [
    new Paragraph({ pageBreakBefore: true, heading: HeadingLevel.HEADING_2, spacing: { after: 160 }, children: [new TextRun({ text: 'Terms and Conditions', bold: true })] }),
    ...TERMS_AND_CONDITIONS.map(bulletParagraph),
    new Paragraph({ spacing: { before: 300, after: 160 }, heading: HeadingLevel.HEADING_2, children: [new TextRun({ text: 'Warranty Coverage', bold: true })] }),
    ...WARRANTY_SUMMARY.map(bulletParagraph),
    ...WARRANTY_SECTIONS.flatMap(section => [
      new Paragraph({ spacing: { before: 200, after: 80 }, children: [new TextRun({ text: section.title, bold: true, size: 22 })] }),
      ...section.bullets.map(bulletParagraph),
      ...(section.notes || []).map(n => new Paragraph({ spacing: { before: 80 }, children: [new TextRun({ text: n, italics: true, size: 20 })] }))
    ])
  ];

  return new Document({
    sections: [{
      properties: { page: { margin: { top: 720, bottom: 720, left: 720, right: 720 } } },
      children: [
        headerTable,
        new Paragraph({ spacing: { before: 200, after: 200 }, children: [] }),
        itemsTable,
        ...(model.highlightKey.length ? [new Paragraph({ spacing: { before: 120 }, children: [
          new TextRun({ text: 'Highlighted rows:', italics: true, size: 18 }),
          ...model.highlightKey.flatMap(k => [
            new TextRun({ text: '   ', size: 18 }),
            new TextRun({ text: '      ', size: 18, shading: { type: ShadingType.CLEAR, color: 'auto', fill: k.fill } }),
            new TextRun({ text: ` ${k.label}`, italics: true, size: 18 })
          ])
        ] })] : []),
        ...model.notes.map(n => new Paragraph({ spacing: { before: 120 }, children: [new TextRun({ text: n, italics: true, size: 18 })] })),
        ...termsParagraphs
      ]
    }]
  });
}

/**
 * Generates the invoice .docx as a Blob for the browser to download -
 * fetches the logo bytes, then delegates the actual document assembly to
 * buildInvoiceDocument. options: { advanceAmount, discountAmount, columns }.
 */
export async function generateInvoiceDocx(quote, options = {}) {
  const logoBytes = await logoBytesOrNull();
  const doc = buildInvoiceDocument(quote, options, logoBytes);
  return Packer.toBlob(doc);
}
