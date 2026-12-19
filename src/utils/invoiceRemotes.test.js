/**
 * @jest-environment node
 */
// Run with: CI=true npx react-scripts test --watchAll=false src/utils/invoiceRemotes.test.js
// Remotes on the invoice / quote document (owner's request, 2026-12-10):
// a Remote column ("Remote 1 - Ch 3") and a "Remotes included" count, from
// the measurement sheet when it has remotes, else one remote per room (what
// the price assumes). Plus the 1-year solar panel warranty.
import assert from 'assert';
import { Packer } from 'docx';
import { invoiceMotorLabels, remoteOfRow } from './invoiceMotorTypes';
import { invoiceRemotes, remoteText } from './invoiceRemotes';
import { buildInvoiceModel, buildInvoiceDocument, DEFAULT_INVOICE_COLUMN_KEYS } from './invoiceExport';
import { buildInvoicePdf } from './invoicePdf';
import { WARRANTY_SUMMARY, WARRANTY_SECTIONS } from './invoiceContent';
import { getPricingSnapshot } from './constants';

const rooms = () => [
  { id: 1, name: 'Living', fabricInput: '83003L', blindTypes: ['Zebra'], windowGroups: [
    { quantity: '3', width: '35', height: '70', controlType: 'Motor', solar: false },
    { quantity: '1', width: '35', height: '35', controlType: 'Manual', solar: false }
  ] },
  { id: 2, name: 'Bed', fabricInput: '82086K', blindTypes: ['Roller'], windowGroups: [
    { quantity: '2', width: '30', height: '60', controlType: 'Motor', motorSize: 'Small', solar: 'AOK' }
  ] }
];
const Q = (id, v, o = {}) => ({ id, lineageId: 'L', version: 'v' + v, quoteName: 'Ann-q-v' + v, clientName: 'Ann Smith', location: 'Argyle', updatedDate: '2026-11-1' + v, pricing: getPricingSnapshot(), rooms: rooms(), ...o });
const R = (q, room, g, base, idx, w, h, motor, o = {}) => ({ id: `${base}${idx}${g}`, sourceQuoteId: q, sourceRoomId: room, sourceGroupIdx: g, clientName: 'Ann Smith', locationBase: base, locationIndex: idx, totalInLocation: 4, width: w, height: h, motor, remoteGroup: null, remoteChannel: null, noRemote: false, ...o });
// One whole-house remote: Living 1-3 on channels 1-3, Bed 1-2 on channels 4-5.
const pulledRows = q => [
  R(q, 1, 0, 'Living', 1, '35', '70', 'motor-Zigbee', { remoteGroup: 1, remoteChannel: 1 }),
  R(q, 1, 0, 'Living', 2, '35', '70', 'motor-Zigbee', { remoteGroup: 1, remoteChannel: 2 }),
  R(q, 1, 0, 'Living', 3, '35', '70', 'motor-Zigbee', { remoteGroup: 1, remoteChannel: 3 }),
  R(q, 1, 1, 'Living', 4, '35', '35', 'Manual'),
  R(q, 2, 0, 'Bed', 1, '30', '60', 'Small motor', { remoteGroup: 1, remoteChannel: 4, solar: 'AOK' }),
  R(q, 2, 0, 'Bed', 2, '30', '60', 'Small motor', { remoteGroup: 1, remoteChannel: 5, solar: 'AOK' })
];
const sheet = (rows, o = {}) => ({ id: 's1', clientNames: ['Ann Smith'], address: 'Argyle', updatedDate: '2026-11-16', rows, ...o });
const COLS = ['location', 'motorSmart', 'remote', 'unitPrice'];
const remoteCol = (q, info, cols = COLS, extra = {}) => {
  const m = buildInvoiceModel(q, { columns: cols, motorLabels: info ? info.labels : null, remotes: info ? info.remotes : null, ...extra });
  const i = m.columns.findIndex(c => c.key === 'remote');
  return { m, cells: i < 0 ? null : m.rows.map(r => r[i]), count: (m.summary.find(s => s.label === 'Remotes included') || {}).value };
};

test('remote text and row reading', () => {
  assert.equal(remoteText({ group: 2, channel: 7 }), 'Remote 2 - Ch 7');
  assert.equal(remoteText({ group: 2, channel: null }), 'Remote 2');
  assert.equal(remoteText({ none: true }), 'No remote');
  assert.equal(remoteText(null), '');
  assert.deepEqual(remoteOfRow({ remoteGroup: 3, remoteChannel: 2 }), { group: 3, channel: 2 });
  assert.deepEqual(remoteOfRow({ remoteGroup: '3', remoteChannel: null }), { group: 3, channel: null });
  assert.deepEqual(remoteOfRow({ remoteGroup: null, noRemote: true }), { none: true });
  assert.equal(remoteOfRow({ remoteGroup: null, noRemote: false }), null);
  assert.equal(remoteOfRow({ remoteGroup: 0 }), null);
});

test('no sheet: one remote per room with motors, channels in order', () => {
  const v1 = Q('v1', 1);
  const r = remoteCol(v1, null);
  assert.deepEqual(r.cells, ['Remote 1 - Ch 1', 'Remote 1 - Ch 2', 'Remote 1 - Ch 3', '', 'Remote 2 - Ch 1', 'Remote 2 - Ch 2']);
  assert.equal(r.count, '2');
  assert.equal(r.m.summary[0].label, 'Remotes included');
  // the remote count is not money: Grand Total identical with or without the column
  assert.equal(r.m.grandTotal, buildInvoiceModel(v1, { columns: ['location', 'unitPrice'] }).grandTotal);
});

test('sheet with a whole-house remote: shows the sheet, count 1', () => {
  const v1 = Q('v1', 1);
  const info = invoiceMotorLabels(v1, [sheet(pulledRows('v1'))], [v1]);
  const r = remoteCol(v1, info);
  assert.deepEqual(r.cells, ['Remote 1 - Ch 1', 'Remote 1 - Ch 2', 'Remote 1 - Ch 3', '', 'Remote 1 - Ch 4', 'Remote 1 - Ch 5']);
  assert.equal(r.count, '1');
});

test('sheet with No remote and a second remote; unassigned motor stays blank (never a guess mixed in)', () => {
  const v1 = Q('v1', 1);
  const rows = pulledRows('v1');
  rows[2] = { ...rows[2], remoteGroup: null, remoteChannel: null, noRemote: true };
  rows[4] = { ...rows[4], remoteGroup: 2, remoteChannel: 1 };
  rows[5] = { ...rows[5], remoteGroup: null, remoteChannel: null };
  const r = remoteCol(v1, invoiceMotorLabels(v1, [sheet(rows)], [v1]));
  assert.deepEqual(r.cells, ['Remote 1 - Ch 1', 'Remote 1 - Ch 2', 'No remote', '', 'Remote 2 - Ch 1', '']);
  assert.equal(r.count, '2');
});

test('sheet with motor types but no remotes yet: falls back to one per room', () => {
  const v1 = Q('v1', 1);
  const rows = pulledRows('v1').map(x => ({ ...x, remoteGroup: null, remoteChannel: null }));
  const info = invoiceMotorLabels(v1, [sheet(rows)], [v1]);
  assert.deepEqual(info.remotes, {});
  assert.deepEqual(remoteCol(v1, info).cells, remoteCol(v1, null).cells);
});

test('sheet says Motor where the quote says Manual: no remote shown on that Manual line', () => {
  const v1 = Q('v1', 1);
  const rows = pulledRows('v1');
  rows[3] = { ...rows[3], motor: 'motor-Zigbee', remoteGroup: 1, remoteChannel: 9 };
  const r = remoteCol(v1, invoiceMotorLabels(v1, [sheet(rows)], [v1]));
  assert.equal(r.cells[3], '');
});

test('sheet pulled from an older version, blank sheet matched by name', () => {
  const v1 = Q('v1', 1), v2 = Q('v2', 2);
  const want = ['Remote 1 - Ch 1', 'Remote 1 - Ch 2', 'Remote 1 - Ch 3', '', 'Remote 1 - Ch 4', 'Remote 1 - Ch 5'];
  assert.deepEqual(remoteCol(v2, invoiceMotorLabels(v2, [sheet(pulledRows('v1'))], [v1, v2])).cells, want);
  const blank = pulledRows(null).map(x => ({ ...x, sourceQuoteId: null, sourceRoomId: null, sourceGroupIdx: null, clientName: 'ann smith' }));
  assert.deepEqual(remoteCol(v1, invoiceMotorLabels(v1, [sheet(blank, { clientNames: ['ann  smith'], address: 'ARGYLE' })], [v1])).cells, want);
});

test('no motors: Remote column and count left out, rest of the invoice unchanged', () => {
  const q = Q('m', 1, { rooms: rooms().map(r => ({ ...r, windowGroups: r.windowGroups.map(g => ({ ...g, controlType: 'Manual', motorSize: undefined })) })) });
  const withCol = buildInvoiceModel(q, { columns: COLS, advanceAmount: 50 });
  const without = buildInvoiceModel(q, { columns: ['location', 'motorSmart', 'unitPrice'], advanceAmount: 50 });
  assert.deepEqual(withCol.columns, without.columns);
  assert.deepEqual(withCol.rows, without.rows);
  assert.deepEqual(withCol.summary, without.summary);
  // only Remote + one more picked: keep 2 columns so the table still works
  assert.equal(buildInvoiceModel(q, { columns: ['remote', 'unitPrice'] }).columns.length, 2);
});

test('more than 16 motors in one room: a second remote', () => {
  const q = Q('big', 1, { rooms: [{ id: 1, name: 'Hall', fabricInput: '83003L', blindTypes: ['Zebra'], windowGroups: [{ quantity: '18', width: '35', height: '70', controlType: 'Motor' }] }] });
  const r = remoteCol(q, null);
  assert.equal(r.cells[15], 'Remote 1 - Ch 16');
  assert.equal(r.cells[16], 'Remote 2 - Ch 1');
  assert.equal(r.count, '2');
  const d = invoiceRemotes([{ motorSmart: 'Manual' }], null);
  assert.equal(d.source, 'none');
});

test('every document shape: invoice full/short/final price, quote doc, old saved quote; PDF + Word build', async () => {
  const v1 = Q('v1', 1);
  const info = invoiceMotorLabels(v1, [sheet(pulledRows('v1'))], [v1]);
  const old = { id: 'old', clientName: 'Cara', location: '3 Elm', rooms: [{ id: 1, name: 'Den', blindTypes: ['Roller'], windowGroups: [{ quantity: '2', width: '30', height: '40', controlType: 'Motor', solar: true }] }] };
  const shapes = [
    [v1, { columns: DEFAULT_INVOICE_COLUMN_KEYS, motorLabels: info.labels, remotes: info.remotes, advanceAmount: 100 }, '1'],
    [v1, { columns: ['location', 'remote', 'motorSmart'], remotes: info.remotes, advanceAmount: 100 }, '1'],
    [v1, { columns: DEFAULT_INVOICE_COLUMN_KEYS, remotes: info.remotes, finalPrice: 2000, advanceAmount: 100 }, '1'],
    [v1, { docType: 'quote', columns: DEFAULT_INVOICE_COLUMN_KEYS, remotes: info.remotes }, '1'],
    [v1, { docType: 'quote', columns: ['location', 'remote'] }, '2'],
    [old, { columns: DEFAULT_INVOICE_COLUMN_KEYS }, '1']
  ];
  for (const [q, opts, count] of shapes) {
    const m = buildInvoiceModel(q, opts);
    assert.equal((m.summary.find(s => s.label === 'Remotes included') || {}).value, count);
    const pdfText = buildInvoicePdf(q, opts, null).internal.pages.flat().filter(Boolean).join(' ');
    assert.ok(pdfText.includes('Remotes included'));
    assert.ok(pdfText.includes('Remote 1 - Ch 1'));
    assert.ok(pdfText.includes('Solar Panel: 1 Year Limited Warranty'));
    const docx = await Packer.toBuffer(buildInvoiceDocument(q, opts, new Uint8Array([137, 80, 78, 71])));
    assert.ok(docx.length > 1000);
  }
  // money identical with and without remotes, for every shape
  for (const [q, opts] of shapes) {
    const { remotes, ...noRemotes } = opts;
    assert.equal(buildInvoiceModel(q, opts).grandTotal, buildInvoiceModel(q, noRemotes).grandTotal);
  }
});

test('solar panel warranty: 1 year, in the summary and in section 1', () => {
  assert.ok(WARRANTY_SUMMARY.includes('Solar Panel: 1 Year Limited Warranty'));
  assert.ok(WARRANTY_SECTIONS[0].bullets.some(b => /solar panels are covered under warranty for 1 year/i.test(b)));
});

// Motors sold with no blind (motor-only items, 2026-12-10) need remotes too.
const moQuote = () => Q('v1', 1, { motorOnlyItems: [
  { id: 'a', kind: 'zigbee', quantity: 2, price: 85, location: 'Patio' },
  { id: 'b', kind: 'small', quantity: 1, price: 65, location: '' }
] });
const moRow = (kind, motor, loc, o = {}) => ({ id: 'mo' + Math.random(), motorOnly: kind, motor, clientName: 'Ann Smith', locationBase: loc, remoteGroup: null, remoteChannel: null, noRemote: false, sourceQuoteId: null, sourceRoomId: null, sourceGroupIdx: null, ...o });

test('motor-only lines get remotes: no sheet = one per location', () => {
  const r = remoteCol(moQuote(), null);
  assert.deepEqual(r.cells.slice(6), ['Remote 3 - Ch 1', 'Remote 3 - Ch 2', 'Remote 4 - Ch 1']);
  assert.equal(r.count, '4');
});

test('motor-only lines read the sheet: linked rows, and blank-sheet rows by kind + location', () => {
  const v1 = moQuote();
  const linked = [...pulledRows('v1'),
    moRow('zigbee', 'motor-Zigbee', 'Patio', { sourceQuoteId: 'v1', sourceMotorOnlyIdx: 0, remoteGroup: 3, remoteChannel: 1 }),
    moRow('zigbee', 'motor-Zigbee', 'Patio', { sourceQuoteId: 'v1', sourceMotorOnlyIdx: 0, remoteGroup: 3, remoteChannel: 2 }),
    moRow('small', 'Small motor', 'Motor only', { sourceQuoteId: 'v1', sourceMotorOnlyIdx: 1, noRemote: true })];
  const a = remoteCol(v1, invoiceMotorLabels(v1, [sheet(linked)], [v1]));
  assert.deepEqual(a.cells.slice(6), ['Remote 3 - Ch 1', 'Remote 3 - Ch 2', 'No remote']);
  assert.equal(a.count, '2');
  // a Start blank sheet: rows in a different order, matched by kind and location
  const blank = [...pulledRows(null).map(x => ({ ...x, sourceQuoteId: null, sourceRoomId: null, sourceGroupIdx: null })),
    moRow('small', 'Small motor', 'Motor only', { remoteGroup: 4, remoteChannel: 1 }),
    moRow('zigbee', 'motor-Zigbee', 'patio', { remoteGroup: 3, remoteChannel: 1 }),
    moRow('zigbee', 'motor-Zigbee', 'Patio ', { remoteGroup: 3, remoteChannel: 2 })];
  const b = remoteCol(v1, invoiceMotorLabels(v1, [sheet(blank)], [v1]));
  assert.deepEqual(b.cells.slice(6), ['Remote 3 - Ch 1', 'Remote 3 - Ch 2', 'Remote 4 - Ch 1']);
  assert.equal(b.count, '3'); // remotes 1 (all windows), 3 and 4
});

test('paid-in-full invoice keeps the remotes row and column', () => {
  const v1 = Q('v1', 1);
  const m = buildInvoiceModel(v1, { columns: COLS, paid: { date: '2026-12-18' } });
  assert.equal(m.summary[0].label, 'Remotes included');
  assert.ok(m.columns.some(c => c.key === 'remote'));
});
