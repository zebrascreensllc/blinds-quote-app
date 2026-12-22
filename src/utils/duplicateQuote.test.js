// Run with: CI=true npx react-scripts test --watchAll=false src/utils/duplicateQuote.test.js
// Duplicate for another client (2026-12-22): same windows, none of the first
// client's details, saved as its own quote at v1.
import assert from 'assert';
import { duplicateFormData, hasHandSetPrices, sanitizeQuoteRooms } from './duplicateQuote';
import { prepareQuoteSave, buildQuoteData } from './quoteSave';
import { getPricingSnapshot } from './constants';
import { computeQuoteFinancials } from './pricing';

const group = (o = {}) => ({ id: 1, quantity: '2', width: '35', height: '70', controlType: 'Motor', motorSize: 'Small', solar: 'AOK', mount: 'Outside', surchargeOverride: 15, cassette: 'V3 White', cassetteCustomText: '', ...o });
const source = (o = {}) => ({
  id: 'q9', lineageId: 'L1', version: 'v4', quoteName: 'Anita-12 Oak St-Zebra-quote-v4',
  clientName: 'Anita', clientPhone: '111-222', location: '12 Oak St', date: '2026-11-01',
  createdDate: '2026-11-01T00:00:00.000Z', updatedDate: '2026-11-01T00:00:00.000Z', status: 'quote',
  orderedAt: '2026-11-05T00:00:00.000Z', archived: true, trashedAt: '2026-11-06T00:00:00.000Z', fromSheet: { prevVersion: 'v3' },
  hub: { included: true, quantity: 2, price: 70 },
  motorOnlyItems: [{ id: 'mo-1', kind: 'zigbee', quantity: 3, price: 90, location: 'Garage' }],
  pricing: getPricingSnapshot(),
  rooms: [
    { id: 1, name: 'Living Room', fabricInput: '83003L', blindTypes: ['Zebra'], windowGroups: [group(), group({ id: 2, quantity: '1', width: '48', controlType: 'Cordless', motorSize: '', solar: false })] },
    { id: 2, name: 'Office', fabricInput: '', blindTypes: ['Roller', 'Zebra'], windowGroups: [group({ controlType: 'Manual', motorSize: '', solar: false, cassette: '' })] }
  ],
  editedPrices: { perWindowPrices: { '1_0': 180 }, motorCost: 75, taxRate: 0, otherExpenses: { amount: 50, label: 'Removal' } },
  ...o
});
const neighbour = { clientName: 'Ravi', clientPhone: '999-888', location: '14 Oak St' };
const save = (form, quotes) => {
  const prepared = prepareQuoteSave(form, null);
  assert.deepStrictEqual(prepared.problems, []);
  return buildQuoteData(form, null, quotes, prepared, { id: 'new-id' }).quoteData;
};

test('another client: new details, same windows, own quote at v1, nothing of the first client left', () => {
  const src = source();
  const before = JSON.stringify(src);
  const saved = save(duplicateFormData(src, neighbour), [src]);
  assert.strictEqual(saved.clientName, 'Ravi');
  assert.strictEqual(saved.clientPhone, '999-888');
  assert.strictEqual(saved.location, '14 Oak St');
  assert.strictEqual(saved.version, 'v1');
  assert.strictEqual(saved.lineageId, 'new-id');
  assert.deepStrictEqual(saved.rooms, src.rooms);
  assert.deepStrictEqual(saved.hub, src.hub);
  assert.deepStrictEqual(saved.motorOnlyItems.map(({ id, ...rest }) => rest), src.motorOnlyItems.map(({ id, ...rest }) => rest));
  assert.notStrictEqual(saved.motorOnlyItems[0].id, 'mo-1');
  ['orderedAt', 'archived', 'trashedAt', 'fromSheet'].forEach(k => assert.ok(!(k in saved), k));
  assert.ok(!/Anita|111-222|12 Oak|L1/.test(JSON.stringify(saved)));
  assert.strictEqual(JSON.stringify(src), before);
});

test('custom prices and extra charges are not copied; the total is the standard one', () => {
  const src = source();
  const saved = save(duplicateFormData(src, neighbour), [src]);
  assert.strictEqual(hasHandSetPrices(saved), false);
  assert.strictEqual(computeQuoteFinancials(saved).revenueSubtotal, computeQuoteFinancials(source({ editedPrices: {} })).revenueSubtotal);
});

test('details left out are blank, never the first client\'s', () => {
  const f = duplicateFormData(source(), { clientName: 'Ravi' });
  assert.strictEqual(f.clientPhone, '');
  assert.strictEqual(f.location, '');
});

test('same client still copies the details, with today\'s date', () => {
  const f = duplicateFormData(source(), null, '2026-12-22');
  assert.deepStrictEqual([f.clientName, f.clientPhone, f.location, f.date], ['Anita', '111-222', '12 Oak St', '2026-12-22']);
});

test('editing the duplicate form never changes the original quote', () => {
  const src = source();
  const before = JSON.stringify(src);
  const f = duplicateFormData(src, neighbour);
  f.rooms[0].name = 'x'; f.rooms[0].blindTypes.push('Roman'); f.rooms[0].windowGroups[0].width = '1';
  f.rooms[0].windowGroups.splice(1, 1); f.hub.price = 1; f.motorOnlyItems[0].price = 1;
  assert.strictEqual(JSON.stringify(src), before);
});

test('duplicating a duplicate, and several neighbours, each get their own quote', () => {
  const src = source();
  const a = save(duplicateFormData(src, neighbour), [src]);
  const b = buildQuoteData(duplicateFormData(a, { clientName: 'Meena', location: '16 Oak St' }), null, [src, a], prepareQuoteSave(duplicateFormData(a, { clientName: 'Meena' }), null), { id: 'third' }).quoteData;
  assert.deepStrictEqual([b.clientName, b.clientPhone, b.version, b.lineageId], ['Meena', '', 'v1', 'third']);
  assert.deepStrictEqual(b.rooms, src.rooms);
});

test('older quotes: missing fields, and motors-only quotes', () => {
  const old = { id: 'o', clientName: 'Old', rooms: [{ name: 'Bed', windowGroups: [{ quantity: 2, width: '30', height: '60' }] }] };
  const saved = save(duplicateFormData(old, neighbour), [old]);
  assert.strictEqual(saved.rooms[0].windowGroups[0].controlType, 'Manual');
  assert.strictEqual(saved.hub.included, false);
  assert.deepStrictEqual(saved.motorOnlyItems, []);
  const motors = source({ rooms: [] });
  const m = save(duplicateFormData(motors, neighbour), [motors]);
  assert.deepStrictEqual([m.rooms.length, m.motorOnlyItems.length], [0, 1]);
  assert.strictEqual(sanitizeQuoteRooms(undefined).length, 1);
});

test('hasHandSetPrices', () => {
  assert.strictEqual(hasHandSetPrices(source()), true);
  assert.strictEqual(hasHandSetPrices({}), false);
  assert.strictEqual(hasHandSetPrices({ editedPrices: { perWindowPrices: {}, motorCost: null, otherExpenses: { amount: 0 } } }), false);
  assert.strictEqual(hasHandSetPrices({ editedPrices: { taxRate: 0 } }), true);
  assert.strictEqual(hasHandSetPrices({ editedPrices: { perWindowPrices: { '1_0': { min: 1, max: 2 } } } }), true);
});
