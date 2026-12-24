/** @jest-environment node */
// Motor price on Top to Bottom / Day & Night honeycombs ($110, owner 2026-12-24).
import { getPricingSnapshot } from './constants';
import { computeQuoteFinancials, estimateOptionTotals, optionGrandTotals, calculateGroupQuote } from './pricing';
import { buildInvoiceLineItems, computeInvoiceTotals, buildInvoiceModel } from './invoiceExport';
import { motorKind, motorSupplierCost, honeycombMotorClientCost } from './honeycombMotor';
import { hasPendingTableEdits } from './pendingEdits';
import { hasHandSetPrices } from './duplicateQuote';
import { prepareQuoteSave, buildQuoteData } from './quoteSave';
import { expandQuoteIntoRows } from './measurementUtils';
import { buildRoomsFromSheet } from './sheetToQuote';
import { autoDetectBlindTypes } from './pricing';

const group = (over = {}) => ({ id: 1, quantity: '1', width: '40', height: '60', controlType: 'Motor', motorSize: '', solar: false, mount: 'Inside', surchargeOverride: null, cassette: '', cassetteCustomText: '', ...over });
const room = (over = {}) => ({ id: 1, name: 'Bed', fabricInput: '93020A', blindTypes: ['Honeycomb'], windowGroups: [group()], ...over });
const quote = (rooms, over = {}) => ({ id: 'q', lineageId: 'q', clientName: 'A', clientPhone: '1', location: 'L', version: 'v1', quoteName: 'x', rooms, hub: { included: false }, motorOnlyItems: [], editedPrices: { perWindowPrices: {} }, pricing: getPricingSnapshot(), ...over });
const totals = (q) => computeInvoiceTotals(q, buildInvoiceLineItems(q).items);
const motorMoney = (q) => { const t = totals(q); return t.motorGrandTotal + t.smallMotorGrandTotal + t.honeycombMotorGrandTotal; };
const one = (over, roomOver) => quote([room({ windowGroups: [group(over)], ...roomOver })]);

test('what each window pays for its motor', () => {
  expect(motorMoney(one({}))).toBe(80);
  expect(motorMoney(one({ motorSize: 'Small' }))).toBe(65);
  ['TopDown', 'DayNight'].forEach(honeycombStyle => {
    expect(motorMoney(one({ honeycombStyle }))).toBe(110);
    expect(motorMoney(one({ honeycombStyle, motorSize: 'Small', quantity: '3' }))).toBe(330);
    ['Manual', 'Cordless'].forEach(controlType => expect(motorMoney(one({ honeycombStyle, controlType, motorSize: 'Small' }))).toBe(0));
    // A type left over on a roller / zebra window, or an older Roller room with a 93xxx number, changes nothing.
    expect(motorMoney(one({ honeycombStyle }, { fabricInput: '83073B', blindTypes: ['Zebra'] }))).toBe(80);
    expect(motorMoney(one({ honeycombStyle }, { blindTypes: ['Roller'] }))).toBe(80);
  });
});

test('screen totals, invoice, supplier sheet and saved versions agree', () => {
  const q = quote([room({ windowGroups: [group({ honeycombStyle: 'DayNight', quantity: '2' }), group({ id: 2 }), group({ id: 3, motorSize: 'Small' })] }),
    room({ id: 2, name: 'Den', fabricInput: '83073B', blindTypes: ['Zebra'] })]);
  const t = totals(q);
  expect([t.honeycombMotorCount, t.smallMotorCount, t.motorCount]).toEqual([2, 1, 2]);
  expect(motorMoney(q)).toBe(220 + 65 + 160);
  expect(computeQuoteFinancials(q).revenueSubtotal).toBeCloseTo(t.total, 6);
  const summary = buildInvoiceModel(q, { columns: ['location', 'unitPrice'] }).summary;
  expect(summary.find(s => s.label.includes('Day & Night'))).toMatchObject({ label: expect.stringContaining('2*$110'), value: expect.stringContaining('220') });
  const back = buildRoomsFromSheet({ rows: expandQuoteIntoRows(q, { prefillMeasurements: true }) }, q, autoDetectBlindTypes);
  expect(motorMoney({ ...q, rooms: back.rooms })).toBe(445);
});

test('an edited price is used, carried to the next version, and counts as unsaved / hand-set', () => {
  const q = { ...one({ honeycombStyle: 'TopDown' }), editedPrices: { perWindowPrices: {}, honeycombMotorCost: 125 } };
  expect(motorMoney(q)).toBe(125);
  const form = { ...q, rooms: JSON.parse(JSON.stringify(q.rooms)), otherExpensesAmount: 0, otherExpensesLabel: '' };
  expect(motorMoney(buildQuoteData(form, q, [q], prepareQuoteSave(form, q), { id: 'n', now: 't' }).quoteData)).toBe(125);
  expect(hasPendingTableEdits({ honeycombMotorCost: 125 })).toBe(true);
  expect(hasHandSetPrices(q)).toBe(true);
  // A quote saved before this has no price of its own: $110.
  const { HONEYCOMB_MOTOR_COST_CLIENT, HONEYCOMB_MOTOR_SUPPLIER_COSTS, ...older } = getPricingSnapshot();
  expect(honeycombMotorClientCost(older, {})).toBe(110);
  expect(honeycombMotorClientCost(null, null)).toBe(110);
});

test("the supplier's motor costs, and profit", () => {
  const cost = (fabricInput, over = {}) => motorSupplierCost(room({ fabricInput }), group(over), getPricingSnapshot());
  expect(cost('93020A')).toBe(47.5);
  expect(cost('93042A')).toBe(41.35);
  expect(cost('93025A', { motorSize: 'Small' })).toBe(41.35);
  expect(cost('93066a')).toBe(41.35);
  expect(cost('')).toBe(47.5);
  expect(cost('93042A', { honeycombStyle: 'DayNight' })).toBe(55.4);
  expect(cost('93020A', { honeycombStyle: 'TopDown' })).toBe(55.4);
  expect(motorSupplierCost(room({ blindTypes: ['Zebra'], fabricInput: '83073B' }), group(), getPricingSnapshot())).toBe(50);
  const q = one({ honeycombStyle: 'DayNight' });
  const profit = calculateGroupQuote(q.rooms[0].windowGroups[0], ['93020A'], ['Honeycomb'], 1, q.pricing).profit;
  expect(profit).toBeCloseTo(60 + 10 + (110 - 55.4) - 7, 6);
  expect(computeQuoteFinancials(q).appEstimatedProfit).toBeCloseTo(profit, 6);
});

test('Roller vs Honeycomb: each option equals the total after choosing it', () => {
  ['', 'Small'].forEach(motorSize => ['', 'TopDown', 'DayNight'].forEach(honeycombStyle => {
    const rooms = [
      room({ fabricInput: '', blindTypes: ['Roller', 'Honeycomb'], windowGroups: [group({ quantity: '2', honeycombStyle, motorSize }), group({ id: 2, controlType: 'Manual', honeycombStyle })] }),
      room({ id: 2, fabricInput: '', blindTypes: ['Zebra', 'Roller'] }), room({ id: 3, windowGroups: [group({ honeycombStyle: 'TopDown' })] })
    ];
    const q = quote(rooms, { editedPrices: { perWindowPrices: {}, honeycombMotorCost: 120 } });
    const t = totals(q);
    const options = estimateOptionTotals(rooms, null, q.pricing);
    const grand = optionGrandTotals(options, {
      motorGrandTotal: t.motorGrandTotal, smallMotorGrandTotal: t.smallMotorGrandTotal, honeycombMotorGrandTotal: t.honeycombMotorGrandTotal,
      motorPrices: { regular: t.effectiveMotorCost, small: t.effectiveSmallMotorCost, honeycomb: t.effectiveHoneycombMotorCost }, taxRate: t.taxRate
    });
    options.types.forEach(type => {
      const chosen = totals({ ...q, rooms: rooms.map(r => (!r.fabricInput && r.blindTypes.includes(type) ? { ...r, blindTypes: [type] } : r)) });
      expect(grand[type].grandMin).toBeCloseTo(chosen.grandTotal, 6);
      expect(grand[type].grandMax).toBeCloseTo(chosen.grandTotalMax, 6);
    });
    expect(buildInvoiceModel(q, { docType: 'quote', columns: ['location', 'unitPrice'] }).optionGrand).toEqual(grand);
  }));
});
