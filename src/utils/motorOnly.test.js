/**
 * @jest-environment node
 */
// Run with: CI=true npx react-scripts test --watchAll=false src/utils/motorOnly.test.js
// Motor-only orders (owner's request, 2026-12-10): motors sold with NO blind -
// Small motor $65, Zigbee motor $85, Motor + cordless $120, each price
// editable per line. Every path that reads them is checked: quote totals and
// profit, invoice + quote document (PDF/Word share one model), Roller/Zebra
// options, Price Breakdown inputs, supplier sheet rows / completeness / CSV /
// Excel, sheet -> quote (pulled, Start blank, client match, old version),
// pending-edit detection, and old saved data (no motorOnlyItems at all).
import {
  MOTOR_ONLY_KINDS, DEFAULT_MOTOR_ONLY_PRICES, sanitizeMotorOnlyItems, motorOnlyTotal, motorOnlyCount,
  newMotorOnlyItem, motorOnlyDefaultPrice, motorOnlyItemsFromRows, motorOnlyKindFromSheetType, quoteMotorOnlyTotal
} from './motorOnly';
import { computeQuoteFinancials, estimateOptionTotals, optionGrandTotals } from './pricing';
import { buildInvoiceModel, buildInvoiceLineItems, computeInvoiceTotals } from './invoiceExport';
import {
  expandQuoteIntoRows, buildRowExportFields, getIncompleteFields, sheetToCSV, collectSheetExportProblems,
  createMotorOnlyRow, isMotorOnlyRow, computeRemoteLabels, findRoomSizeOutliers, mergeSheetsForExport
} from './measurementUtils';
import { sheetToExcelBuffer } from './xlsxExport';
import { buildRoomsFromSheet, resolveSheetQuote, linkRowsToQuote } from './sheetToQuote';
import { hasPendingTableEdits } from './pendingEdits';
import { getPricingSnapshot } from './constants';
import { parseUnits } from './formatters';

const snap = getPricingSnapshot();
const COLS = ['itemNo', 'location', 'width', 'blindType', 'motorSmart', 'unitPrice'];
const g = (over) => ({ id: 1, quantity: '1', width: '35', height: '70', controlType: 'Manual', solar: false, mount: 'Inside', surchargeOverride: null, cassette: '', cassetteCustomText: '', ...over });
const items3 = () => [
  { id: 'a', kind: 'small', quantity: 2, price: 65, location: '' },
  { id: 'b', kind: 'zigbee', quantity: 1, price: 85, location: 'Living' },
  { id: 'c', kind: 'cordless', quantity: 1, price: 110, location: 'Bed' } // edited from $120
];
const quoteWith = (over = {}) => ({
  id: 'q1', lineageId: 'q1', clientName: 'Ann', location: '1 Main', quoteName: 'Ann-1 Main-Zebra-quote-v1', version: 'v1',
  pricing: snap, editedPrices: {},
  rooms: [{ id: 1, name: 'Living', fabricInput: '83003L', blindTypes: ['Zebra'], windowGroups: [g({ quantity: '2', controlType: 'Motor' })] }],
  motorOnlyItems: items3(),
  ...over
});
const motorsOnlyQuote = (over = {}) => quoteWith({ rooms: [], quoteName: 'Ann-1 Main-Motors-quote-v1', ...over });
const MO_TOTAL = 2 * 65 + 85 + 110; // 325

describe('helpers', () => {
  test('three kinds at the owner\'s prices', () => {
    expect(MOTOR_ONLY_KINDS.map(k => [k.label, k.defaultPrice])).toEqual([['Small motor', 65], ['Zigbee motor', 85], ['Motor + cordless', 120]]);
    expect(snap.MOTOR_ONLY_PRICES).toEqual(DEFAULT_MOTOR_ONLY_PRICES);
    expect(newMotorOnlyItem('cordless').price).toBe(120);
    expect(newMotorOnlyItem('nonsense').kind).toBe('zigbee');
    // A quote whose snapshot has other defaults uses them; an old snapshot (none) uses the built-in ones.
    expect(motorOnlyDefaultPrice('zigbee', { MOTOR_ONLY_PRICES: { zigbee: 90 } })).toBe(90);
    expect(motorOnlyDefaultPrice('small', { MOTOR_COST_CLIENT: 80 })).toBe(65);
  });
  test('sanitize: old data, blanks and junk never reach Firestore as undefined/NaN', () => {
    expect(sanitizeMotorOnlyItems(undefined)).toEqual([]);
    expect(sanitizeMotorOnlyItems('x')).toEqual([]);
    const out = sanitizeMotorOnlyItems([
      { id: 'a', kind: 'small', quantity: '', price: '', location: '  Den ' },
      { kind: 'zigbee', quantity: '3', price: '70.5', priceText: '70.5' },
      { kind: 'bogus', quantity: 2, price: 1 },
      null,
      { id: 'z', kind: 'cordless', quantity: 0, price: -5 }
    ]);
    expect(out.map(({ id, ...rest }) => rest)).toEqual([
      { kind: 'small', quantity: 1, price: 0, location: 'Den' },
      { kind: 'zigbee', quantity: 3, price: 70.5, location: '' },
      { kind: 'cordless', quantity: 1, price: 0, location: '' }
    ]);
    out.forEach(it => Object.values(it).forEach(v => expect(v).not.toBeUndefined()));
    expect(JSON.stringify(out)).not.toContain('priceText');
    expect(motorOnlyTotal(items3())).toBe(MO_TOTAL);
    expect(motorOnlyCount(items3())).toBe(4);
  });
});

describe('quote totals and profit', () => {
  test('motor-only total is added to the taxable subtotal; window motors are untouched', () => {
    const withItems = computeQuoteFinancials(quoteWith());
    const without = computeQuoteFinancials(quoteWith({ motorOnlyItems: undefined }));
    expect(withItems.revenueSubtotal - without.revenueSubtotal).toBeCloseTo(MO_TOTAL, 6);
    expect(withItems.motorCount).toBe(2); // the 2 motorized WINDOWS only
    // Assumed $50 supplier cost per motor-only motor (4 motors).
    expect(withItems.appGeneratedCosts.motor - without.appGeneratedCosts.motor).toBeCloseTo(200, 6);
  });
  test('motors-only quote (no rooms) works', () => {
    const f = computeQuoteFinancials(motorsOnlyQuote());
    expect(f.revenueSubtotal).toBeCloseTo(MO_TOTAL, 6);
    expect(f.motorCount).toBe(0);
  });
  test('old quote (saved before this) - numbers identical to a quote with an empty list', () => {
    const old = quoteWith({ motorOnlyItems: undefined });
    delete old.motorOnlyItems;
    expect(computeQuoteFinancials(old)).toEqual(computeQuoteFinancials(quoteWith({ motorOnlyItems: [] })));
    expect(quoteMotorOnlyTotal(old)).toBe(0);
  });
  test('Roller vs Zebra options include the motor-only total', () => {
    const q = quoteWith();
    q.rooms[0].fabricInput = '';
    q.rooms[0].blindTypes = ['Roller', 'Zebra'];
    const options = estimateOptionTotals(q.rooms, () => null, q.pricing);
    const a = optionGrandTotals(options, { motorOnlyTotal: MO_TOTAL, taxRate: 0.1 });
    const b = optionGrandTotals(options, { taxRate: 0.1 });
    expect(a.Roller.grandMin - b.Roller.grandMin).toBeCloseTo(MO_TOTAL * 1.1, 6);
  });
});

describe('invoice and quote document', () => {
  test('one row per motor, own price, not in the "Motor windows" line; totals match the quote', () => {
    const q = quoteWith();
    const { items } = buildInvoiceLineItems(q);
    const mo = items.filter(it => it.motorOnly);
    expect(mo.map(it => [it.locationLabel, it.motorLabel, it.unitPrice])).toEqual([
      ['Motor only 1', 'Motor with remote (motor only)', 65], ['Motor only 2', 'Motor with remote (motor only)', 65],
      ['Living 3', 'Smart motor (motor only)', 85], ['Bed', 'Motor + cordless (motor only)', 110]
    ]);
    const t = computeInvoiceTotals(q, items);
    expect(t.motorCount).toBe(2);
    expect(t.motorOnlyTotal).toBe(MO_TOTAL);
    // Invoice subtotal == quote screen / financials subtotal.
    expect(t.total).toBeCloseTo(computeQuoteFinancials(q).revenueSubtotal, 6);
    const model = buildInvoiceModel(q, { columns: COLS });
    expect(model.summary.find(s => s.label === 'Motor windows 2*$80')).toBeTruthy();
    const bt = model.columns.findIndex(c => c.key === 'blindType');
    expect(model.rows.slice(-4).map(r => r[bt])).toEqual(['Motor only', 'Motor only', 'Motor only', 'Motor only']);
    const w = model.columns.findIndex(c => c.key === 'width');
    expect(model.rows.slice(-4).map(r => r[w])).toEqual(['', '', '', '']);
  });
  test('motors-only invoice and quote PDF/Word model', () => {
    const q = motorsOnlyQuote();
    const inv = buildInvoiceModel(q, { columns: COLS, advanceAmount: 100 });
    expect(inv.rows).toHaveLength(4);
    const grand = MO_TOTAL * (1 + snap.SALES_TAX_RATE);
    expect(inv.summary.find(s => s.label === 'Grand Total').value).toBe(`$${grand.toFixed(2)}`);
    expect(inv.summary.find(s => s.label === 'Remaining Balance').value).toBe(`$${(grand - 100).toFixed(2)}`);
    const doc = buildInvoiceModel(q, { docType: 'quote', columns: COLS });
    expect(doc.summary.find(s => s.label === 'Grand Total').value).toBe(`$${grand.toFixed(2)}`);
    // No Unit Price column: just the grand total.
    // (after the "Remotes included" count - motors need remotes, 2026-12-10)
    const short = buildInvoiceModel(q, { columns: ['itemNo', 'location'] }).summary;
    expect(short.map(r => r.label)).toEqual(['Remotes included', 'Grand Total', 'Advance Payment', 'Remaining Balance']);
    expect(short[1].value).toBe(`$${grand.toFixed(2)}`);
  });
  test('quote document option lines include the motors (option total = chosen quote total)', () => {
    const q = quoteWith();
    q.rooms[0].fabricInput = '';
    q.rooms[0].blindTypes = ['Roller', 'Zebra'];
    const doc = buildInvoiceModel(q, { docType: 'quote', columns: COLS });
    const chosen = { ...q, rooms: [{ ...q.rooms[0], blindTypes: ['Zebra'] }] };
    const chosenTotals = computeInvoiceTotals(chosen, buildInvoiceLineItems(chosen).items);
    expect(doc.optionGrand.Zebra.grandMin).toBeCloseTo(chosenTotals.grandTotal, 6);
  });
});

describe('supplier sheet', () => {
  test('quote -> sheet: one row per motor, numbered with the windows, needs only a remote', () => {
    const rows = expandQuoteIntoRows(quoteWith());
    expect(rows).toHaveLength(2 + 4);
    const mo = rows.filter(isMotorOnlyRow);
    expect(mo.map(r => [r.locationBase, r.locationIndex, r.totalInLocation, r.motor, r.motorOnly])).toEqual([
      ['Motor only', 1, 2, 'Small motor', 'small'], ['Motor only', 2, 2, 'Small motor', 'small'],
      ['Living', 3, 3, 'motor-Zigbee', 'zigbee'], ['Bed', 1, 1, 'Motor + cordless', 'cordless']
    ]);
    // The two Living windows now read "Living 1/2 of 3" - no duplicate labels.
    expect(rows.filter(r => r.locationBase === 'Living').map(r => r.locationIndex)).toEqual([1, 2, 3]);
    mo.forEach(r => {
      expect(r.sourceQuoteId).toBe('q1');
      expect(getIncompleteFields(r)).toEqual(['remote group']);
      Object.values(r).forEach(v => expect(v).not.toBeUndefined());
    });
    expect(getIncompleteFields({ ...mo[0], noRemote: true })).toEqual([]);
    expect(getIncompleteFields({ ...mo[0], remoteGroup: 1, remoteChannel: 1 })).toEqual([]);
  });
  test('export: Motor, its type, remote, blank blind fields, "Motor only" (CSV and Excel share it)', async () => {
    const r = { ...createMotorOnlyRow({ clientName: 'Ann', kind: 'cordless' }), remoteGroup: 2, remoteChannel: 1 };
    const f = buildRowExportFields(r, 0, computeRemoteLabels([r]));
    expect([f.manualSmart, f.motorType, f.remote, f.cassette, f.mount, f.fabricNumber, f.width, f.height, f.blindType, f.hasNonDefaultMount])
      .toEqual(['Motor', 'Motor + cordless', 'Remote 2#1', '', '', '', '', '', 'Motor only', false]);
    const csv = sheetToCSV({}, [r]).split('\n')[1];
    expect(csv).toBe('1,Ann,Motor only,,Motor,Motor + cordless,Remote 2#1,,,,,,Motor only');
    expect(collectSheetExportProblems({ rows: [r] })).toEqual([]);
    const buf = await sheetToExcelBuffer({ hub: '1' }, [r]);
    expect(buf.byteLength).toBeGreaterThan(1000);
    // Combining sheets shifts its remote group like any motor.
    const merged = mergeSheetsForExport([{ rows: [r] }, { rows: [{ ...r, id: 'x', remoteGroup: 1 }] }]);
    expect(merged.rows.map(x => x.remoteGroup)).toEqual([2, 3]);
    // Size-outlier check ignores motor-only rows (no size).
    expect(findRoomSizeOutliers([r, { ...r, id: 'y' }], 'width').size).toBe(0);
  });
  test('old sheet rows (no motorOnly field) behave exactly as before', () => {
    const row = expandQuoteIntoRows(quoteWith({ motorOnlyItems: undefined }))[0];
    expect(isMotorOnlyRow(row)).toBe(false);
    expect(getIncompleteFields(row)).toEqual(['width', 'height', 'remote group']);
  });
});

describe('sheet -> quote (Generate Quote from this Sheet)', () => {
  const detect = () => ['Zebra'];
  test('pulled sheet: motors come back as items with the quote\'s (edited) prices, not as rooms', () => {
    const q = quoteWith();
    const sheet = { rows: expandQuoteIntoRows(q).map(r => ({ ...r, width: r.motorOnly ? '' : '35', height: r.motorOnly ? '' : '70' })) };
    const resolved = resolveSheetQuote(sheet, [q], parseUnits);
    expect(resolved.quote.id).toBe('q1');
    const { rooms, motorOnlyItems, extraRows } = buildRoomsFromSheet(resolved.sheet, q, detect);
    expect(extraRows).toBe(0);
    expect(rooms.map(r => r.name)).toEqual(['Living 1', 'Living 2']);
    expect(sanitizeMotorOnlyItems(motorOnlyItems).map(({ id, ...x }) => x)).toEqual([
      { kind: 'small', quantity: 2, price: 65, location: '' },
      { kind: 'zigbee', quantity: 1, price: 85, location: 'Living' },
      { kind: 'cordless', quantity: 1, price: 110, location: 'Bed' }
    ]);
  });
  test('motors-only quote -> sheet -> quote round trip', () => {
    const q = motorsOnlyQuote();
    const sheet = { rows: expandQuoteIntoRows(q) };
    const resolved = resolveSheetQuote(sheet, [q], parseUnits);
    expect(resolved.quote.id).toBe('q1');
    const { rooms, motorOnlyItems } = buildRoomsFromSheet(resolved.sheet, q, detect);
    expect(rooms).toEqual([]);
    expect(motorOnlyTotal(motorOnlyItems)).toBe(MO_TOTAL);
  });
  test('motor type changed on the sheet: the sheet wins, at that type\'s price', () => {
    const q = motorsOnlyQuote();
    const rows = expandQuoteIntoRows(q).map(r => (r.motorOnly === 'cordless' ? { ...r, motorOnly: 'zigbee', motor: 'motor-Zigbee' } : r));
    const { motorOnlyItems } = buildRoomsFromSheet({ rows }, q, detect);
    expect(motorOnlyItems.find(i => i.location === 'Bed')).toMatchObject({ kind: 'zigbee', price: 85 });
  });
  test('Start blank sheet with motor-only rows: default prices, client\'s quote still found', () => {
    const blank = { clientNames: ['Ann'], address: '1 main', rows: [
      { ...createMotorOnlyRow({ clientName: 'Ann', kind: 'small' }), locationBase: 'Den' },
      { ...createMotorOnlyRow({ clientName: 'Ann', kind: 'small' }), locationBase: 'den' },
      createMotorOnlyRow({ clientName: 'Ann', kind: 'cordless' })
    ] };
    // No quote for the client: fresh quote at default prices.
    const fresh = buildRoomsFromSheet(blank, null, detect);
    expect(fresh.rooms).toEqual([]);
    expect(fresh.motorOnlyItems.map(({ id, ...x }) => x)).toEqual([
      { kind: 'small', quantity: 2, price: 65, location: 'Den' },
      { kind: 'cordless', quantity: 1, price: 120, location: '' }
    ]);
    // Client already has a quote: found by name + address, motor rows are not
    // "matched" as windows, and the quote's own prices are kept.
    const q = quoteWith();
    const resolved = resolveSheetQuote(blank, [q], parseUnits);
    expect(resolved.how).toBe('client');
    expect(resolved.matched).toBe(0);
    const built = buildRoomsFromSheet(resolved.sheet, q, detect);
    expect(built.rooms).toEqual([]); // the sheet had no windows
    expect(built.motorOnlyItems.find(i => i.kind === 'cordless').price).toBe(110);
    expect(linkRowsToQuote(blank.rows, q, parseUnits).rows.every(r => !r.sourceQuoteId)).toBe(true);
  });
  test('sheet pulled from an OLD version uses the newest version\'s motor prices', () => {
    const v1 = motorsOnlyQuote();
    const v2 = motorsOnlyQuote({ id: 'q2', version: 'v2', motorOnlyItems: items3().map(i => ({ ...i, price: i.price + 5 })) });
    const sheet = { rows: expandQuoteIntoRows(v1) };
    const resolved = resolveSheetQuote(sheet, [v1, v2], parseUnits);
    expect(resolved.quote.id).toBe('q2');
    expect(motorOnlyTotal(buildRoomsFromSheet(resolved.sheet, resolved.quote, detect).motorOnlyItems)).toBe(MO_TOTAL + 20);
  });
  test('unknown sheet motor type reads as Zigbee', () => {
    expect(motorOnlyKindFromSheetType('Custom')).toBe('zigbee');
    expect(motorOnlyItemsFromRows([{ motorOnly: true, motor: 'Small motor', locationBase: 'Motor only' }])[0]).toMatchObject({ kind: 'small', location: '' });
  });
});

describe('quote screen', () => {
  test('a motor-only edit counts as an unsaved change', () => {
    const empty = { perWindowPrices: {}, groupEdits: {}, motorOnlyEdits: null };
    expect(hasPendingTableEdits(empty)).toBe(false);
    expect(hasPendingTableEdits({ ...empty, motorOnlyEdits: [] })).toBe(true);
  });
});
