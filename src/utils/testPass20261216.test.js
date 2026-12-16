/**
 * @jest-environment node
 */
// Run with: CI=true npx react-scripts test --watchAll=false src/utils/testPass20261216.test.js
// Fixes from the 2026-12-16 "try to break it" test pass:
//  1. Cordless blinds reached the supplier sheet as plain "Manual" (a chain
//     blind), printed "Manual" on the invoice, and a quote made back from the
//     sheet re-priced them as Manual (cheaper).
//  2. The quote screen's motor "-" could move a window into a Cordless part.
//  3. Two rooms with the same name gave the supplier "Bedroom 1, 2, Bedroom";
//     a combined sheet renumbered one client's rooms after the other's.
//  4. A negative Other Expenses lowered the Grand Total with no invoice line.
//  5. Sheet sizes "0" and "5/16" were accepted as a window size.
//  6. Internal remote cost counted one remote per WINDOW of a group.
//  7. "Anita " (keyboard space) started a new version chain / History group.
//  8. Invoice logo: making a file with no signal failed (checked live; the
//     fallback is in loadLogoBytes/logoBytesOrNull).
import assert from 'assert';
import { buildInvoiceLineItems, buildInvoiceModel, computeInvoiceTotals } from './invoiceExport';
import { expandQuoteIntoRows, buildRowExportFields, computeRemoteLabels, getLocationLabel, getIncompleteFields, recomputeLocationIndices, validateMeasurementFormat, isManualMotor, MOTOR_OPTIONS, CORDLESS_MOTOR, createBlankMeasurementRow } from './measurementUtils';
import { resolveSheetQuote, buildRoomsFromSheet } from './sheetToQuote';
import { planSheetInvoice } from './sheetInvoice';
import { invoiceMotorLabels } from './invoiceMotorTypes';
import { stepMotor, buildEffectiveRooms } from './quoteGroups';
import { computeQuoteFinancials, autoDetectBlindTypes, motorizedWindowsInRoom } from './pricing';
import { cleanOtherExpenses, buildQuoteData, prepareQuoteSave } from './quoteSave';
import { getNextVersionNumber, historyGroupKeys } from './quoteLineage';
import { parseUnits, taxPercentProblem } from './formatters';
import { getPricingSnapshot } from './constants';

const snap = getPricingSnapshot();
const g = (q, w, h, ctl = 'Manual', extra = {}) => ({ id: 1, quantity: String(q), width: w, height: h, controlType: ctl, solar: false, mount: 'Inside', surchargeOverride: null, cassette: '', cassetteCustomText: '', ...extra });
const quote = (rooms, extra = {}) => ({ id: 'q1', lineageId: 'q1', version: 'v1', quoteName: 'Anita-Frisco-Roller-quote-v1', clientName: 'Anita', clientPhone: '1', location: 'Frisco', rooms, editedPrices: {}, pricing: snap, hub: { included: false, quantity: 1, price: 65 }, motorOnlyItems: [], ...extra });
const deps = { detect: f => autoDetectBlindTypes(f), parse: parseUnits };
const cordlessQuote = () => quote([
  { id: 1, name: 'Living Room', fabricInput: '82086K', blindTypes: ['Roller'], windowGroups: [g(2, '35', '70', 'Cordless'), g(1, '48', '72', 'Motor')] },
  { id: 2, name: 'Kitchen', fabricInput: '', blindTypes: ['Zebra'], windowGroups: [g(1, '30', '40', 'Cordless')] }
]);
const sheetOf = (q, rows) => ({ id: 's1', clientNames: [q.clientName], address: q.location, rows, updatedDate: '2026-12-16T00:00:00Z' });

describe('1. Cordless reaches the supplier, the invoice and back', () => {
  test('sheet rows say Cordless; export is Manual + Motor-type "Cordless", no remote needed', () => {
    const rows = expandQuoteIntoRows(cordlessQuote(), { prefillMeasurements: true });
    assert.deepEqual(rows.map(r => r.motor), [CORDLESS_MOTOR, CORDLESS_MOTOR, 'motor-Zigbee', CORDLESS_MOTOR]);
    const f = buildRowExportFields(rows[0], 0, computeRemoteLabels(rows));
    assert.equal(f.manualSmart, 'Manual');
    assert.equal(f.motorType, 'Cordless');
    assert.equal(f.remote, '');
    assert.ok(!getIncompleteFields(rows[0]).includes('remote group'));
    assert.ok(isManualMotor(CORDLESS_MOTOR));
    assert.ok(MOTOR_OPTIONS.includes(CORDLESS_MOTOR));
  });
  test('invoice and quote file say "Cordless", not "Manual"', () => {
    const items = buildInvoiceLineItems(cordlessQuote()).items;
    assert.deepEqual(items.map(i => i.motorLabel || i.motorSmart), ['Cordless', 'Cordless', 'Smart motor', 'Cordless']);
    const m = buildInvoiceModel(cordlessQuote(), { columns: ['itemNo', 'location', 'motorSmart', 'unitPrice'] });
    assert.equal(m.rows[0][2], 'Cordless');
  });
  test('quote from the sheet keeps Cordless and the same total (pulled sheet)', () => {
    const q = cordlessQuote();
    const before = computeInvoiceTotals(q, buildInvoiceLineItems(q).items).total;
    const res = resolveSheetQuote(sheetOf(q, expandQuoteIntoRows(q, { prefillMeasurements: true })), [q], parseUnits);
    const { rooms } = buildRoomsFromSheet(res.sheet, res.quote, deps.detect);
    const types = rooms.flatMap(r => r.windowGroups.map(x => x.controlType));
    assert.deepEqual(types, ['Cordless', 'Cordless', 'Motor', 'Cordless']);
    const after = computeInvoiceTotals({ ...q, rooms }, buildInvoiceLineItems({ ...q, rooms }).items).total;
    assert.ok(Math.abs(after - before) < 0.005, `${before} -> ${after}`);
  });
  test('an OLD sheet (made before the fix, cordless written as "Manual") still keeps Cordless', () => {
    const q = cordlessQuote();
    const rows = expandQuoteIntoRows(q, { prefillMeasurements: true }).map(r => (r.motor === CORDLESS_MOTOR ? { ...r, motor: 'Manual' } : r));
    const res = resolveSheetQuote(sheetOf(q, rows), [q], parseUnits);
    const { rooms } = buildRoomsFromSheet(res.sheet, res.quote, deps.detect);
    assert.deepEqual(rooms.flatMap(r => r.windowGroups.map(x => x.controlType)), ['Cordless', 'Cordless', 'Motor', 'Cordless']);
  });
  test('a chain wand chosen on the sheet for a Cordless window is respected (Manual)', () => {
    const q = cordlessQuote();
    const rows = expandQuoteIntoRows(q, { prefillMeasurements: true });
    rows[0] = { ...rows[0], motor: 'Manual - Chain wand - White' };
    const res = resolveSheetQuote(sheetOf(q, rows), [q], parseUnits);
    const { rooms } = buildRoomsFromSheet(res.sheet, res.quote, deps.detect);
    assert.equal(rooms[0].windowGroups[0].controlType, 'Manual');
  });
  test('Start blank sheet with a Cordless row matched to the client quote keeps Cordless', () => {
    const q = cordlessQuote();
    const blank = (loc, w, h, motor) => ({ ...createBlankMeasurementRow({ clientName: 'Anita', locationBase: loc }), width: w, height: h, motor, fabricNumber: '82086K' });
    const rows = recomputeLocationIndices([blank('Living Room', '35', '70', CORDLESS_MOTOR), blank('Living Room', '35 1/16', '70', 'Manual'), blank('Kitchen', '30', '40', CORDLESS_MOTOR)]);
    const res = resolveSheetQuote(sheetOf(q, rows), [q], parseUnits);
    assert.equal(res.how, 'client');
    const { rooms } = buildRoomsFromSheet(res.sheet, res.quote, deps.detect);
    assert.ok(rooms.flatMap(r => r.windowGroups.map(x => x.controlType)).every(t => t === 'Cordless'));
  });
  test('Save Sheet to Quote: an unchanged cordless sheet saves no price change', () => {
    const q = cordlessQuote();
    const plan = planSheetInvoice(sheetOf(q, expandQuoteIntoRows(q, { prefillMeasurements: true })), [q], deps, { now: '2026-12-16T00:00:00Z', id: 'n1' });
    if (plan.status === 'newVersion') {
      assert.ok(Math.abs(plan.after.min - plan.before.min) < 0.005, `${plan.before.min} -> ${plan.after.min}`);
      assert.equal(plan.repriced.length, 0);
    } else assert.equal(plan.status, 'unchanged');
  });
  test('invoice motor labels from a sheet: Cordless only on a Cordless window', () => {
    const q = cordlessQuote();
    const rows = expandQuoteIntoRows(q, { prefillMeasurements: true });
    const info = invoiceMotorLabels(q, [sheetOf(q, rows)], [q]);
    assert.deepEqual(info.labels['1_0'], ['Cordless', 'Cordless']);
    // An old sheet's "Manual" row never labels a Cordless window "Manual".
    const old = rows.map(r => (r.motor === CORDLESS_MOTOR ? { ...r, motor: 'Manual' } : r));
    const info2 = invoiceMotorLabels(q, [sheetOf(q, old)], [q]);
    assert.equal(info2.labels['1_0'], undefined);
    assert.deepEqual(buildInvoiceLineItems(q, { motorLabels: info2.labels }).items.slice(0, 2).map(i => i.motorLabel), ['Cordless', 'Cordless']);
  });
});

describe('2. Motor "-" never turns a window Cordless', () => {
  test('removing a motor next to a Cordless part makes a new Manual part', () => {
    const room = { id: 1, name: 'Living Room', fabricInput: '', blindTypes: ['Roller'], windowGroups: [g(2, '35', '70', 'Cordless'), g(1, '35', '70', 'Motor')] };
    const eff = buildEffectiveRooms([room], {})[0];
    const changes = stepMotor(eff, eff.windowGroups[1], 'remove', {}, () => null, 'x');
    const after = buildEffectiveRooms([room], changes)[0].windowGroups;
    assert.deepEqual(after.map(x => [x.controlType, x.quantity]), [['Cordless', '2'], ['Manual', '1']]);
  });
  test('with a Manual part present it joins the Manual part', () => {
    const room = { id: 1, name: 'R', fabricInput: '', blindTypes: ['Roller'], windowGroups: [g(2, '35', '70', 'Cordless'), g(1, '35', '70', 'Manual'), g(2, '35', '70', 'Motor')] };
    const eff = buildEffectiveRooms([room], {})[0];
    const changes = stepMotor(eff, eff.windowGroups[2], 'remove', {}, () => null, 'x');
    const after = buildEffectiveRooms([room], changes)[0].windowGroups;
    assert.deepEqual(after.map(x => [x.controlType, String(x.quantity)]), [['Cordless', '2'], ['Manual', '2'], ['Motor', '1']]);
  });
});

describe('3. Window names on the supplier sheet', () => {
  test('two rooms with the same name are numbered like the invoice', () => {
    const q = quote([
      { id: 1, name: 'Bedroom', fabricInput: '', blindTypes: ['Roller'], windowGroups: [g(2, '35', '70')] },
      { id: 2, name: 'Bedroom', fabricInput: '', blindTypes: ['Roller'], windowGroups: [g(1, '50', '50')] }
    ]);
    assert.deepEqual(expandQuoteIntoRows(q).map(getLocationLabel), ['Bedroom 1', 'Bedroom 2', 'Bedroom 3']);
    assert.deepEqual(buildInvoiceLineItems(q).items.map(i => i.locationLabel), ['Bedroom 1', 'Bedroom 2', 'Bedroom 3']);
  });
  test('unique room names number exactly as before', () => {
    const q = cordlessQuote();
    assert.deepEqual(expandQuoteIntoRows(q).map(getLocationLabel), ['Living Room 1', 'Living Room 2', 'Living Room 3', 'Kitchen']);
  });
  test('combined sheet: each client keeps its own numbering after an edit', () => {
    const a = expandQuoteIntoRows({ ...cordlessQuote(), id: 'a', clientName: 'Anita' });
    const b = expandQuoteIntoRows({ ...cordlessQuote(), id: 'b', clientName: 'Ravi' });
    const labels = recomputeLocationIndices([...a, ...b]).map(r => `${r.clientName}: ${getLocationLabel(r)}`);
    assert.deepEqual(labels.slice(3), ['Anita: Kitchen', 'Ravi: Living Room 1', 'Ravi: Living Room 2', 'Ravi: Living Room 3', 'Ravi: Kitchen']);
  });
  test('one client sheet numbers as before', () => {
    const rows = ['Living Room', 'Living Room', '', 'Kitchen'].map(loc => createBlankMeasurementRow({ clientName: 'Anita', locationBase: loc }));
    assert.deepEqual(recomputeLocationIndices(rows).map(r => [r.locationIndex, r.totalInLocation]), [[1, 2], [2, 2], [3, 1], [1, 1]]);
  });
});

describe('4. Other Expenses is never negative', () => {
  test.each([[-75, 0], ['-75', 0], [0, 0], ['', 0], [undefined, 0], [NaN, 0], [75, 75], ['12.5', 12.5]])('%p -> %p', (input, out) => {
    assert.equal(cleanOtherExpenses(input), out);
  });
  test('the quote saves 0 for a typed -75', () => {
    const form = { clientName: 'Anita', clientPhone: '1', location: 'Frisco', date: '2026-12-16', hub: { included: false, quantity: 1, price: 65 }, motorOnlyItems: [], otherExpensesAmount: -75, otherExpensesLabel: 'Credit', rooms: cordlessQuote().rooms };
    const prepared = prepareQuoteSave(form, null);
    const { quoteData } = buildQuoteData(form, null, [], prepared, { now: '2026-12-16T00:00:00Z', id: 'z' });
    assert.equal(quoteData.editedPrices.otherExpenses.amount, 0);
  });
  test('an older quote that already holds a negative amount prints the line, so the invoice adds up', () => {
    const q = { ...cordlessQuote(), editedPrices: { otherExpenses: { amount: -50, label: 'Credit' } } };
    const m = buildInvoiceModel(q, {});
    const line = m.summary.find(s => s.label === 'Credit');
    assert.equal(line.value, '-$50');
    const doc = buildInvoiceModel(q, { docType: 'quote' });
    assert.equal(doc.summary.find(s => s.label === 'Credit').value, '-$50');
  });
  test('a positive amount prints exactly as before', () => {
    const q = { ...cordlessQuote(), editedPrices: { otherExpenses: { amount: 75, label: 'Removal' } } };
    assert.equal(buildInvoiceModel(q, {}).summary.find(s => s.label === 'Removal').value, '$75');
  });
});

describe('5. Sheet sizes that are not a window', () => {
  test.each(['0', '00', '5/16', '0 5/16', '12/16'])('%s is flagged', (t) => assert.equal(validateMeasurementFormat(t).valid, false));
  test.each(['1', '34', '34 5/16', '1 1/16', ''])('%s is fine', (t) => assert.equal(validateMeasurementFormat(t).valid, true));
});

describe('6. Remote cost in the internal profit figures', () => {
  test('one remote per room, however the windows are grouped', () => {
    const one = quote([{ id: 1, name: 'R', fabricInput: '82086K', blindTypes: ['Roller'], windowGroups: [g(6, '35', '70', 'Motor')] }]);
    const six = quote([{ id: 1, name: 'R', fabricInput: '82086K', blindTypes: ['Roller'], windowGroups: [1, 2, 3, 4, 5, 6].map(() => g(1, '35', '70', 'Motor')) }]);
    assert.equal(motorizedWindowsInRoom(one.rooms[0]), 6);
    assert.ok(Math.abs(computeQuoteFinancials(one).appGeneratedCosts.remote - 7) < 1e-9);
    assert.ok(Math.abs(computeQuoteFinancials(six).appGeneratedCosts.remote - 7) < 1e-9);
    const seven = quote([{ id: 1, name: 'R', fabricInput: '82086K', blindTypes: ['Roller'], windowGroups: [g(7, '35', '70', 'Motor')] }]);
    assert.ok(Math.abs(computeQuoteFinancials(seven).appGeneratedCosts.remote - 10) < 1e-9); // 16-channel remote
  });
  test('client prices do not change', () => {
    const one = quote([{ id: 1, name: 'R', fabricInput: '82086K', blindTypes: ['Roller'], windowGroups: [g(6, '35', '70', 'Motor')] }]);
    const t = computeInvoiceTotals(one, buildInvoiceLineItems(one).items);
    assert.equal(Math.round(t.grandTotal * 100), Math.round(computeQuoteFinancials(one).revenueSubtotal * 1.0825 * 100));
  });
});

describe('7. Spaces around the client name', () => {
  test('saved trimmed, and the version continues', () => {
    const existing = { ...cordlessQuote(), clientName: 'Anita', location: 'Frisco', version: 'v3' };
    assert.equal(getNextVersionNumber('Anita ', ' Frisco', [existing]), 4);
    const form = { clientName: 'Anita ', clientPhone: ' 214 ', location: 'Frisco ', date: '2026-12-16', hub: { included: false, quantity: 1, price: 65 }, motorOnlyItems: [], rooms: cordlessQuote().rooms };
    const { quoteData } = buildQuoteData(form, null, [existing], prepareQuoteSave(form, null), { now: '2026-12-16T00:00:00Z', id: 'z' });
    assert.equal(quoteData.clientName, 'Anita');
    assert.equal(quoteData.clientPhone, '214');
    assert.equal(quoteData.location, 'Frisco');
    assert.equal(quoteData.version, 'v4');
    assert.equal(quoteData.quoteName, 'Anita-Frisco-Roller-quote-v4');
  });
  test('History puts "Anita " and "Anita" together', () => {
    const a = { id: 'a', lineageId: 'a', clientName: 'Anita ', location: 'Frisco', version: 'v1', updatedDate: '2026-12-01' };
    const b = { id: 'b', lineageId: 'b', clientName: 'Anita', location: 'Frisco', version: 'v2', updatedDate: '2026-12-02' };
    const keys = historyGroupKeys([a, b]);
    assert.equal(keys.get('a'), keys.get('b'));
  });
});

describe('Tax rate typed on the quote screen', () => {
  test.each([[8.25, ''], [0, ''], [15, '']])('%p is fine', (p, out) => assert.equal(taxPercentProblem(p), out));
  test.each([825, 82.5, -1, NaN])('%p is stopped', (p) => assert.ok(taxPercentProblem(p)));
});
