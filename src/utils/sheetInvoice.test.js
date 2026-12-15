// Run with: CI=true npx react-scripts test --watchAll=false src/utils/sheetInvoice.test.js
// "Save Sheet to Quote" (2026-12-14): the sheet's final sizes and
// fabric become the quote's next version (quoted prices kept), then the
// invoice opens. Covers every way a sheet is made and older saved quotes.
import assert from 'assert';
import { planSheetInvoice, invoiceTotalsOf, sameProduct } from './sheetInvoice';
import { expandQuoteIntoRows, createBlankMeasurementRow, createMotorOnlyRow } from './measurementUtils';
import { buildInvoiceLineItems, computeInvoiceTotals } from './invoiceExport';
import { invoiceMotorLabels } from './invoiceMotorTypes';
import { autoDetectBlindTypes } from './pricing';
import { parseUnits } from './formatters';
import { getPricingSnapshot } from './constants';
import { PRICING_DATA } from '../data/pricingData';

const deps = { detect: f => autoDetectBlindTypes(f, PRICING_DATA), parse: parseUnits };
const opts = { now: '2026-12-14T10:00:00.000Z', id: 'new-id' };

function baseQuote(over = {}) {
  return {
    id: 'q1', lineageId: 'L1', version: 'v1', quoteName: 'Venkat-Flower mound-Zebra-quote-v1',
    clientName: 'Venkat', clientPhone: '555', location: 'Flower mound', date: '2026-12-01',
    createdDate: '2026-12-01T00:00:00.000Z', updatedDate: '2026-12-01T00:00:00.000Z', status: 'quote',
    hub: { included: true, quantity: 1, price: 70 },
    motorOnlyItems: [],
    pricing: getPricingSnapshot(),
    rooms: [
      { id: 1, name: 'Living Room', fabricInput: '83003L', blindTypes: ['Zebra'], windowGroups: [
        { id: 1, quantity: '3', width: '35', height: '70', controlType: 'Motor', solar: false, mount: 'Inside', surchargeOverride: null, cassette: '', cassetteCustomText: '' },
        { id: 2, quantity: '1', width: '48', height: '60', controlType: 'Manual', solar: false, mount: 'Inside', surchargeOverride: null, cassette: '', cassetteCustomText: '' }
      ] },
      { id: 2, name: 'Office', fabricInput: '82086K', blindTypes: ['Roller'], windowGroups: [
        { id: 1, quantity: '1', width: '30', height: '50', controlType: 'Manual', solar: false, mount: 'Inside', surchargeOverride: null, cassette: '', cassetteCustomText: '' }
      ] }
    ],
    editedPrices: { taxRate: 0.0825, otherExpenses: { amount: 50, label: 'Old blind removal' } },
    ...over
  };
}

// A sheet made with Pull Existing Quote, measured slightly smaller than quoted.
function pulledSheet(quote, measure = (r, i) => ({ width: `${parseUnits(r.quotedWidth) - 0.25}`.replace('.75', ' 3/4'), height: r.quotedHeight })) {
  const rows = expandQuoteIntoRows(quote).map((r, i) => ({ ...r, ...measure(r, i) }));
  return { id: 's1', clientNames: [quote.clientName], address: quote.location, sourceQuoteNames: [quote.quoteName], rows };
}

const money = n => Math.round(n * 100) / 100;

test('pulled sheet with exact sizes: new version keeps every quoted price, total unchanged', () => {
  const q = baseQuote();
  const plan = planSheetInvoice(pulledSheet(q), [q], deps, opts);
  assert.equal(plan.status, 'newVersion');
  assert.equal(plan.quoteData.version, 'v2');
  assert.equal(plan.quoteData.lineageId, 'L1');
  assert.equal(plan.quoteData.clientPhone, '555');
  assert.deepEqual(plan.quoteData.hub, { included: true, quantity: 1, price: 70 });
  assert.deepEqual(plan.quoteData.editedPrices.otherExpenses, { amount: 50, label: 'Old blind removal' });
  assert.equal(plan.quoteData.editedPrices.taxRate, 0.0825);
  assert.equal(plan.kept, 5);
  assert.equal(plan.repriced.length + plan.added.length, 0);
  assert.equal(money(plan.after.min), money(plan.before.min));
  // The invoice shows the sheet's sizes.
  const items = buildInvoiceLineItems(plan.quoteData).items;
  assert.deepEqual(items.map(i => i.width), ['34 3/4', '34 3/4', '34 3/4', '47 3/4', '29 3/4']);
  // Each window's price equals the quoted one.
  const before = buildInvoiceLineItems(q).items.map(i => i.unitPrice);
  assert.deepEqual(items.map(i => i.unitPrice), before);
});

test('running it again after saving: nothing changed, so no new version', () => {
  const q = baseQuote();
  const sheet = pulledSheet(q);
  const v2 = planSheetInvoice(sheet, [q], deps, opts).quoteData;
  const again = planSheetInvoice(sheet, [q, v2], deps, opts);
  assert.equal(again.status, 'unchanged');
  assert.equal(again.quote.id, 'new-id');
});

test('keepQuotedPrices false re-prices from the exact sizes', () => {
  const q = baseQuote();
  const sheet = pulledSheet(q, r => ({ width: String(parseUnits(r.quotedWidth) - 8), height: r.quotedHeight }));
  const plan = planSheetInvoice(sheet, [q], deps, { ...opts, keepQuotedPrices: false });
  assert.equal(plan.kept, 0);
  assert.equal(plan.repriced.length, 5);
  assert.ok(plan.after.min < plan.before.min, 'smaller windows cost less when re-priced');
  const kept = planSheetInvoice(sheet, [q], deps, opts);
  assert.equal(money(kept.after.min), money(kept.before.min));
});

test('fabric changed on the sheet: only that room is priced again', () => {
  const q = baseQuote();
  const sheet = pulledSheet(q);
  sheet.rows = sheet.rows.map(r => (r.locationBase === 'Office' ? { ...r, fabricNumber: '83003A' } : r));
  const plan = planSheetInvoice(sheet, [q], deps, opts);
  assert.equal(plan.kept, 4);
  assert.deepEqual(plan.repriced.map(x => x.name), ['Office']);
  const office = plan.quoteData.rooms.find(r => r.name === 'Office');
  assert.equal(office.fabricInput, '83003A');
  assert.deepEqual(office.blindTypes, ['Zebra']);
});

test('a manual per-window price is kept even when the fabric changed', () => {
  const q = baseQuote({ editedPrices: { perWindowPrices: { '2_0': 199 } } });
  const sheet = pulledSheet(q);
  sheet.rows = sheet.rows.map(r => (r.locationBase === 'Office' ? { ...r, fabricNumber: '83003A' } : r));
  const plan = planSheetInvoice(sheet, [q], deps, opts);
  assert.equal(plan.keptManual, 1);
  const items = buildInvoiceLineItems(plan.quoteData).items;
  assert.equal(items.find(i => i.location === 'Office').unitPrice, 199);
});

test('Manual changed to Motor on the sheet: re-priced, motor line added to the total', () => {
  const q = baseQuote();
  const sheet = pulledSheet(q);
  sheet.rows = sheet.rows.map(r => (r.locationBase === 'Office' ? { ...r, motor: 'motor-Zigbee' } : r));
  const plan = planSheetInvoice(sheet, [q], deps, opts);
  assert.deepEqual(plan.repriced.map(x => x.name), ['Office']);
  const t = computeInvoiceTotals(plan.quoteData, buildInvoiceLineItems(plan.quoteData).items);
  assert.equal(t.motorCount, 4);
  assert.ok(plan.after.min > plan.before.min);
});

test('a window added on the sheet is priced fresh and listed as new', () => {
  const q = baseQuote();
  const sheet = pulledSheet(q);
  sheet.rows.push({ ...createBlankMeasurementRow({ clientName: 'Venkat', locationBase: 'Garage' }), width: '40', height: '50', fabricNumber: '82086K', motor: 'Manual' });
  const plan = planSheetInvoice(sheet, [q], deps, opts);
  assert.equal(plan.kept, 5);
  assert.deepEqual(plan.added.map(x => x.name), ['Garage']);
});

test('a window removed from the sheet is left off the new version', () => {
  const q = baseQuote();
  const sheet = pulledSheet(q);
  sheet.rows = sheet.rows.filter(r => r.locationBase !== 'Office');
  const plan = planSheetInvoice(sheet, [q], deps, opts);
  assert.ok(!plan.quoteData.rooms.some(r => r.name === 'Office'));
  assert.ok(plan.after.min < plan.before.min);
});

test('unmeasured windows keep the quote size and are counted', () => {
  const q = baseQuote();
  const sheet = pulledSheet(q, (r, i) => (i === 0 ? { width: '', height: '' } : { width: `${r.quotedWidth} 1/4`, height: r.quotedHeight }));
  const plan = planSheetInvoice(sheet, [q], deps, opts);
  assert.equal(plan.unmeasured, 1);
  assert.equal(buildInvoiceLineItems(plan.quoteData).items[0].width, '35');
});

test('sheet sizes identical to the quote: no new version needed', () => {
  const q = baseQuote();
  const sheet = pulledSheet(q, r => ({ width: r.quotedWidth, height: r.quotedHeight }));
  assert.equal(planSheetInvoice(sheet, [q], deps, opts).status, 'unchanged');
});

test('an unreadable size stops with the problem listed, nothing built', () => {
  const q = baseQuote();
  const sheet = pulledSheet(q, (r, i) => (i === 4 ? { width: 'abc', height: '50' } : { width: r.quotedWidth, height: r.quotedHeight }));
  const plan = planSheetInvoice(sheet, [q], deps, opts);
  assert.equal(plan.status, 'problems');
  assert.ok(plan.problems.some(p => p.includes('abc')));
});

test('Start blank sheet: matched to the client quote by name, prices kept', () => {
  const q = baseQuote();
  const rows = pulledSheet(q).rows.map(r => ({ ...r, sourceQuoteId: null, sourceRoomId: null, sourceGroupIdx: null }));
  const plan = planSheetInvoice({ id: 'b', clientNames: ['venkat '], address: 'Flower Mound', rows }, [q], deps, opts);
  assert.equal(plan.status, 'newVersion');
  assert.equal(plan.resolved.how, 'client');
  assert.equal(plan.kept, 5);
  assert.equal(money(plan.after.min), money(plan.before.min));
});

test('Start blank sheet with no matching client: no quote, nothing saved', () => {
  const q = baseQuote();
  const rows = [{ ...createBlankMeasurementRow({ clientName: 'Ric', locationBase: 'Bed' }), width: '30', height: '40' }];
  const plan = planSheetInvoice({ id: 'b', clientNames: ['Ric'], address: 'Frisco', rows }, [q], deps, opts);
  assert.equal(plan.status, 'noQuote');
  assert.equal(plan.reason, 'none');
});

test('combined sheet of two clients: no single invoice', () => {
  const q = baseQuote();
  const other = baseQuote({ id: 'o1', lineageId: 'O', clientName: 'Ric', location: 'Frisco', quoteName: 'Ric-v1' });
  const sheet = { id: 'c', clientNames: ['Venkat', 'Ric'], rows: [...pulledSheet(q).rows, ...pulledSheet(other).rows] };
  assert.equal(planSheetInvoice(sheet, [q, other], deps, opts).reason, 'multiple');
});

test('sheet pulled from v1 while v2 exists builds v3 on v2 (v2 prices kept)', () => {
  const q = baseQuote();
  const v2 = baseQuote({ id: 'q2', version: 'v2', quoteName: 'x-v2', editedPrices: { perWindowPrices: { '2_0': 333 } } });
  const plan = planSheetInvoice(pulledSheet(q), [q, v2], deps, opts);
  assert.equal(plan.quote.id, 'q2');
  assert.equal(plan.quoteData.version, 'v3');
  assert.equal(buildInvoiceLineItems(plan.quoteData).items.find(i => i.location === 'Office').unitPrice, 333);
});

test('motor-only items on the sheet keep their quoted price', () => {
  const q = baseQuote({ motorOnlyItems: [{ id: 'm1', kind: 'zigbee', quantity: 2, price: 90, location: 'Patio' }] });
  const plan = planSheetInvoice(pulledSheet(q), [q], deps, opts);
  assert.equal(plan.quoteData.motorOnlyItems.length, 1);
  assert.equal(plan.quoteData.motorOnlyItems[0].price, 90);
  assert.equal(plan.quoteData.motorOnlyItems[0].quantity, 2);
  assert.equal(money(plan.after.min), money(plan.before.min));
});

test('older quote: new version keeps its old pricing rules (no surprise price change)', () => {
  const pricing = { ...getPricingSnapshot() };
  delete pricing.ESTIMATE_BY_BLIND_TYPE;
  delete pricing.CHARGE_AUTO_S3_CASSETTE;
  const q = baseQuote({ pricing, hub: undefined, motorOnlyItems: undefined });
  const plan = planSheetInvoice(pulledSheet(q), [q], deps, opts);
  assert.equal(plan.quoteData.pricing.ESTIMATE_BY_BLIND_TYPE, false);
  assert.equal(plan.quoteData.pricing.CHARGE_AUTO_S3_CASSETTE, false);
  assert.equal(money(plan.after.min), money(plan.before.min));
});

test('estimate quote (no fabric yet): sheet fabric gives an exact price; a typed range is offered for clearing', () => {
  const q = baseQuote();
  q.rooms[1] = { ...q.rooms[1], fabricInput: '', blindTypes: ['Roller', 'Zebra'] };
  const sheet = pulledSheet(q);
  sheet.rows = sheet.rows.map(r => (r.locationBase === 'Office' ? { ...r, fabricNumber: '82086K' } : r));
  const plan = planSheetInvoice(sheet, [q], deps, opts);
  assert.deepEqual(plan.repriced.map(x => x.name), ['Office']);
  const office = buildInvoiceLineItems(plan.quoteData).items.find(i => i.location === 'Office');
  assert.equal(office.unitPrice, office.unitPriceMax);

  const withRange = { ...q, editedPrices: { perWindowPrices: { '2_0': { min: 120, max: 150 } } } };
  const p2 = planSheetInvoice(sheet, [withRange], deps, opts);
  assert.deepEqual(p2.staleRangeKeys, ['2_0']);
  const p3 = planSheetInvoice(sheet, [withRange], deps, { ...opts, clearStaleRanges: true });
  assert.equal(p3.quoteData.editedPrices.perWindowPrices['2_0'], undefined);
});

test('invoice motor labels from the sheet still reach the new version', () => {
  const q = baseQuote();
  const sheet = pulledSheet(q);
  sheet.rows = sheet.rows.map(r => (r.motor === 'Manual' ? r : { ...r, motor: 'motor-wire-zigbee' }));
  sheet.updatedDate = '2026-12-14';
  const v2 = planSheetInvoice(sheet, [q], deps, opts).quoteData;
  const info = invoiceMotorLabels(v2, [sheet], [q, v2]);
  assert.equal(info.count, 5);
  assert.deepEqual(Object.values(info.labels).flat().filter(l => l.startsWith('Smart')), ['Smart - Wired', 'Smart - Wired', 'Smart - Wired']);
});

test('sameProduct: only size may differ', () => {
  const room = { fabricInput: '83003L', blindTypes: ['Zebra'] };
  const g = { controlType: 'Motor', motorSize: '', solar: false, cassette: '', surchargeOverride: null };
  assert.equal(sameProduct(room, { ...g, width: '1' }, room, g), true);
  assert.equal(sameProduct(room, { ...g, solar: 'Panel' }, room, g), false);
  assert.equal(sameProduct(room, { ...g, cassette: 'V3 - White' }, room, g), false);
  assert.equal(sameProduct(room, { ...g, motorSize: 'Small' }, room, g), false);
  assert.equal(sameProduct({ ...room, fabricInput: ' 83003l ' }, g, room, g), true);
});

test('motor-only sheet rows added on the sheet become items', () => {
  const q = baseQuote();
  const sheet = pulledSheet(q);
  sheet.rows.push(createMotorOnlyRow({ clientName: 'Venkat', locationBase: 'Patio', kind: 'small' }));
  const plan = planSheetInvoice(sheet, [q], deps, opts);
  assert.equal(plan.quoteData.motorOnlyItems.length, 1);
  assert.ok(invoiceTotalsOf(plan.quoteData).min > invoiceTotalsOf(q).min);
});

// ---- "Old vs new" card (2026-12-15) ----
import { sheetCompareRows, hasSheetCompare } from './sheetCompare';

test('the new version records each window\'s old size and price; the card pairs them', () => {
  const q = baseQuote({ editedPrices: { perWindowPrices: { '1_1': 222 } } });
  const sheet = pulledSheet(q);
  sheet.rows = sheet.rows.filter(r => r.locationBase !== 'Office');
  const plan = planSheetInvoice(sheet, [q], deps, opts);
  const fs = plan.quoteData.fromSheet;
  assert.equal(fs.previousQuoteId, 'q1');
  assert.equal(fs.previousVersion, 'v1');
  assert.equal(fs.sheetId, 's1');
  assert.equal(Math.round(fs.previousGrandMin * 100), Math.round(plan.before.min * 100));
  assert.deepEqual(fs.removed.map(r => r.name), ['Office']);
  assert.ok(hasSheetCompare(plan.quoteData));
  const rows = sheetCompareRows(fs, plan.quoteData.rooms);
  assert.equal(rows.length, 4);
  assert.deepEqual(rows.map(r => r.oldSize), ['35 x 70', '35 x 70', '35 x 70', '48 x 60']);
  assert.deepEqual(rows.map(r => r.newSize), ['34 3/4 x 70', '34 3/4 x 70', '34 3/4 x 70', '47 3/4 x 60']);
  assert.deepEqual(rows.map(r => r.priceKept), ['quoted', 'quoted', 'quoted', 'manual']);
  assert.equal(rows[3].oldPrice, 222);
  // No undefined anywhere (Firestore rejects it).
  assert.ok(!JSON.stringify(fs, (k, v) => (v === undefined ? '__UNDEF__' : v)).includes('__UNDEF__'));
});

test('the card never pairs a window with another one\'s old price after rooms move', () => {
  const q = baseQuote();
  const plan = planSheetInvoice(pulledSheet(q), [q], deps, opts);
  const fs = plan.quoteData.fromSheet;
  // Save All Changes later deleted "Living Room 1": the next room slides into a different key/name.
  const rooms = plan.quoteData.rooms.slice(1).map((r, i) => ({ ...r, id: plan.quoteData.rooms[i].id }));
  const rows = sheetCompareRows(fs, rooms);
  rows.forEach(r => assert.equal(fs.windows[r.key].name, r.name));
  assert.ok(rows.length < 4);
  assert.deepEqual(sheetCompareRows(null, rooms), []);
  assert.equal(hasSheetCompare(q), false);
});
