/**
 * @jest-environment node
 */
// Run with: CI=true npx react-scripts test --watchAll=false src/utils/testPass20261214.test.js
// Fixes from the 2026-12-14 end-to-end test pass (owner on iPhone):
//  1. Client documents showed sheet sizes in sixteenths ("69 8/16") and typed
//     inch marks ("48\"") - now "69 1/2" / "48". Display only: same number.
//  2. A fabric typed in lower case ("83003l") reached the supplier Excel/CSV
//     as "83003l" - now always upper case, on every path.
//  3. "Save All Changes" kept the old blind-type part of the quote name
//     ("Roller+Zebra" after the client chose Zebra).
import assert from 'assert';
import { sizeForDisplay, parseUnits } from './formatters';
import { buildInvoiceLineItems, buildInvoiceModel } from './invoiceExport';
import { expandQuoteIntoRows, buildRowExportFields, findRoomsWithMixedFabric, sheetToCSV } from './measurementUtils';
import { quoteNameForVersion, quoteNamePrefixFor } from './quoteName';
import { getPricingSnapshot } from './constants';

const snap = getPricingSnapshot();

describe('sizes on client documents', () => {
  test.each([
    ['69 8/16', '69 1/2'], ['34 14/16', '34 7/8'], ['70 0/16', '70'], ['47 12/16', '47 3/4'],
    ['48"', '48'], ['48 in', '48'], ['72 1/2"', '72 1/2'], ['35.5', '35 1/2'], ['24 3/8', '24 3/8'],
    ['5/16', '5/16'], ['0.5', '1/2'], ['70', '70']
  ])('%s -> %s, same number', (input, shown) => {
    assert.equal(sizeForDisplay(input), shown);
    assert.equal(parseUnits(shown), parseUnits(input.replace(/\s*(?:"|in)$/, '')));
  });
  test.each([
    ['35.3', '35.3'], ["3'6\"", "3'6\""], ['35-1/2', '35-1/2'], ['abc', 'abc'], ['', ''], [null, ''], [undefined, '']
  ])('unusual text %s is shown as typed (%s), never rounded', (input, shown) => {
    assert.equal(sizeForDisplay(input), shown);
  });
  test('invoice rows use the tidy size; prices unchanged', () => {
    const q = (w, h) => ({ id: 'q', clientName: 'A', location: 'B', pricing: snap,
      rooms: [{ id: 1, name: 'Den', fabricInput: '82086K', blindTypes: ['Roller'], windowGroups: [{ quantity: '1', width: w, height: h, controlType: 'Manual' }] }] });
    const sheetStyle = buildInvoiceLineItems(q('34 14/16', '69 8/16')).items[0];
    const plain = buildInvoiceLineItems(q('34 7/8', '69 1/2')).items[0];
    assert.equal(sheetStyle.width, '34 7/8');
    assert.equal(sheetStyle.height, '69 1/2');
    assert.equal(sheetStyle.unitPrice, plain.unitPrice);
    assert.equal(buildInvoiceModel(q('48"', '60')).rows[0].find(c => c === '48'), '48');
  });
});

describe('fabric numbers to the supplier are upper case', () => {
  const quote = { id: 'q1', clientName: 'Priya', location: '12 Oak', pricing: snap,
    rooms: [{ id: 1, name: 'Kitchen', fabricInput: '83003l', blindTypes: ['Zebra'], windowGroups: [{ quantity: '2', width: '24', height: '36', controlType: 'Manual' }] }] };
  test('Pull Existing Quote rows', () => {
    expandQuoteIntoRows(quote).forEach(r => assert.equal(r.fabricNumber, '83003L'));
  });
  test('export (CSV and Excel share buildRowExportFields) - also an old sheet row saved lower case', () => {
    const rows = expandQuoteIntoRows(quote);
    const old = { ...rows[0], fabricNumber: ' 83003l ' };
    assert.equal(buildRowExportFields(old, 0, {}).fabricNumber, '83003L');
    assert.ok(sheetToCSV({ clientName: 'Priya' }, [old]).includes('83003L'));
    assert.ok(!sheetToCSV({ clientName: 'Priya' }, [old]).includes('83003l'));
  });
  test('same fabric in two cases is not a "mixed fabric" room', () => {
    const rows = expandQuoteIntoRows(quote);
    assert.equal(findRoomsWithMixedFabric([{ ...rows[0], fabricNumber: '83003a' }, { ...rows[1], fabricNumber: '83003A' }]).length, 0);
    assert.equal(findRoomsWithMixedFabric([{ ...rows[0], fabricNumber: '83003a' }, { ...rows[1], fabricNumber: '83003B' }]).length, 1);
  });
});

describe('quote name follows the rooms on Save All Changes', () => {
  const base = { clientName: 'Mark Lee', location: '5 Elm Ct, Plano', quoteName: 'Mark Lee-5 Elm Ct, Plano-Roller+Zebra-quote-v1' };
  const room = (types, fabric = '') => ({ id: 1, name: 'Family', fabricInput: fabric, blindTypes: types, windowGroups: [] });
  test('client chose Zebra', () => {
    assert.equal(quoteNameForVersion(base, [room(['Zebra'])], 'v2'), 'Mark Lee-5 Elm Ct, Plano-Zebra-quote-v2');
  });
  test('exact fabric assigned', () => {
    assert.equal(quoteNameForVersion(base, [room(['Roller'], '82086K')], 'v3'), 'Mark Lee-5 Elm Ct, Plano-Roller-quote-v3');
  });
  test('nothing changed: same name, new version', () => {
    assert.equal(quoteNameForVersion(base, [room(['Roller', 'Zebra'])], 'v2'), 'Mark Lee-5 Elm Ct, Plano-Roller+Zebra-quote-v2');
  });
  test('all rooms removed, motors only', () => {
    assert.equal(quoteNamePrefixFor([]), 'Motors');
    assert.equal(quoteNameForVersion(base, [], 'v4'), 'Mark Lee-5 Elm Ct, Plano-Motors-quote-v4');
  });
  test('a name not in the app\'s shape keeps its text (old/renamed quotes)', () => {
    assert.equal(quoteNameForVersion({ ...base, quoteName: 'Special job v1' }, [room(['Zebra'])], 'v2'), 'Special job v1-v2');
    assert.equal(quoteNameForVersion({ ...base, quoteName: 'Mark-Lee-custom-v1' }, [room(['Zebra'])], 'v2'), 'Mark-Lee-custom-v2');
    assert.equal(quoteNameForVersion({ ...base, quoteName: '' }, [room(['Zebra'])], 'v2'), '-v2');
  });
});
