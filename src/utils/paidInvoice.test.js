/**
 * @jest-environment node
 */
// Run with: CI=true npx react-scripts test --watchAll=false src/utils/paidInvoice.test.js
// "Paid in full" final invoice (owner's request, 2026-12-15). Checks: the
// prices never change, only the payment lines do; every way an invoice is
// made (calculated price, agreed final price, with and without the Unit
// Price breakdown, discount, advance or none, old saved quotes, small
// motors, motor-only lines) prints Balance Due $0; the PDF and Word
// files carry the stamp; an unpaid invoice is exactly as before.
import assert from 'assert';
import { Packer } from 'docx';
import { buildInvoiceModel, buildInvoiceDocument, invoiceFileName } from './invoiceExport';
import { buildInvoicePdf } from './invoicePdf';
import { paidDateText, normalizePaidInfo, todayIso, paymentSummaryLines } from './paidInvoice';
import { getPricingSnapshot } from './constants';
import { formatMoney } from './formatters';

const snap = getPricingSnapshot();
const legacySnap = (() => { const s = { ...snap }; delete s.ESTIMATE_BY_BLIND_TYPE; delete s.CHARGE_AUTO_S3_CASSETTE; return s; })();
const ALL_COLS = ['itemNo', 'location', 'count', 'width', 'height', 'blindType', 'fabric', 'motorSmart', 'cassette', 'unitPrice'];
const SHORT_COLS = ['itemNo', 'location', 'count', 'width', 'height', 'motorSmart'];
const logo = require('fs').readFileSync(require('path').join(__dirname, '../assets/zebra-logo.png'));

const fullQuote = () => ({
  id: 'q-paid-1', clientName: 'Ann Lee', clientPhone: '214-555-0101', location: '1 Main St', pricing: snap,
  hub: { included: true, quantity: 1, price: 70 },
  motorOnlyItems: [{ id: 'm1', kind: 'Small motor', quantity: 1, price: 65, location: 'Patio' }],
  editedPrices: { otherExpenses: { amount: 75, label: 'Old blind removal' } },
  rooms: [
    { id: 1, name: 'Living', fabricInput: '83003L', blindTypes: ['Zebra'], windowGroups: [{ quantity: '2', width: '35', height: '70', controlType: 'Motor', solar: 'AOK' }] },
    { id: 2, name: 'Bed', fabricInput: '82086K', blindTypes: ['Roller'], windowGroups: [{ quantity: '1', width: '30', height: '60', controlType: 'Motor', motorSize: 'Small' }] },
    { id: 3, name: 'Bath', fabricInput: '82086K', blindTypes: ['Roller'], windowGroups: [{ quantity: '1', width: '24', height: '36', controlType: 'Manual' }] }
  ]
});
const oldQuote = () => ({
  id: 'q-old', clientName: 'Cara', location: '3 Elm', pricing: legacySnap,
  rooms: [{ id: 1, name: 'Den', blindTypes: ['Roller'], windowGroups: [{ quantity: '1', width: '30', height: '40', controlType: 'Motor', solar: true }] }]
});
const noSnapshotQuote = () => ({
  id: 'q-nosnap', clientName: 'Dev', location: '4 Pine',
  rooms: [{ id: 1, name: 'Den', fabricInput: '', blindTypes: ['Zebra'], windowGroups: [{ quantity: '3', width: '40', height: '50', controlType: 'Manual' }] }]
});

const value = (m, label) => (m.summary.find(s => s.label === label) || {}).value;
const labels = (m) => m.summary.map(s => s.label);
const money = (n) => `$${formatMoney(n)}`;

test('paid date text: real dates only, no day slip', () => {
  assert.equal(paidDateText('2026-12-15'), 'December 15, 2026');
  assert.equal(paidDateText('2026-01-01'), 'January 1, 2026');
  assert.equal(paidDateText(''), '');
  assert.equal(paidDateText('2026-02-30'), '');
  assert.equal(paidDateText('12/15/2026'), '');
  assert.equal(paidDateText(undefined), '');
  assert.equal(todayIso(new Date(2026, 11, 5, 23, 59)), '2026-12-05');
});

test('paid info: unknown method dropped, falsy = not paid', () => {
  assert.equal(normalizePaidInfo(null), null);
  assert.equal(normalizePaidInfo(false), null);
  assert.deepEqual(normalizePaidInfo({ date: '2026-12-15', method: 'Card' }), { dateText: 'December 15, 2026', method: 'Card' });
  // Zelle was removed at the owner's request (2026-12-15).
  assert.deepEqual(normalizePaidInfo({ date: '2026-12-15', method: 'Zelle' }), { dateText: 'December 15, 2026', method: '' });
  assert.deepEqual(normalizePaidInfo({ date: '2026-12-15', method: 'Bitcoin' }), { dateText: 'December 15, 2026', method: '' });
  assert.deepEqual(normalizePaidInfo(true), { dateText: '', method: '' });
});

const scenarios = [];
[['full', fullQuote], ['old', oldQuote], ['no snapshot', noSnapshotQuote]].forEach(([name, make]) => {
  [['all columns', ALL_COLS], ['no unit price', SHORT_COLS]].forEach(([colName, cols]) => {
    [['calculated', {}], ['discount 50', { discountAmount: 50 }], ['final price 2000', { finalPrice: 2000 }]].forEach(([priceName, priceOpts]) => {
      [0, 300].forEach(advance => scenarios.push({ name: `${name} / ${colName} / ${priceName} / advance ${advance}`, make, cols, priceOpts, advance }));
    });
  });
});

test.each(scenarios.map(s => [s.name, s]))('%s: same prices, Balance Due $0', (_, s) => {
  const base = { columns: s.cols, advanceAmount: s.advance, ...s.priceOpts };
  const unpaid = buildInvoiceModel(s.make(), base);
  const paid = buildInvoiceModel(s.make(), { ...base, paid: { date: '2026-12-15', method: 'Cash' } });
  // Windows and every money line above the payments are unchanged.
  assert.deepEqual(paid.rows, unpaid.rows);
  assert.equal(paid.grandTotal, unpaid.grandTotal);
  const cut = (m) => m.summary.slice(0, m.summary.findIndex(l => l.label === 'Grand Total') + 1);
  assert.deepEqual(cut(paid), cut(unpaid));
  assert.equal(value(paid, 'Grand Total'), value(unpaid, 'Grand Total'));
  // Payment lines.
  assert.ok(!labels(paid).includes('Remaining Balance'));
  assert.ok(!labels(paid).includes('Advance Payment'));
  assert.equal(value(paid, 'Balance Due'), '$0');
  assert.equal(paid.remainingBalance, 0);
  if (s.advance > 0 && s.advance < paid.grandTotal) {
    assert.equal(value(paid, 'Advance Payment (received)'), money(s.advance));
    assert.equal(value(paid, 'Final Payment (received)'), money(Math.round((paid.grandTotal - s.advance) * 100) / 100));
    assert.equal(value(paid, 'Total Paid'), money(paid.grandTotal));
  } else {
    assert.equal(value(paid, 'Amount Paid'), money(paid.grandTotal));
    assert.ok(!labels(paid).includes('Final Payment (received)'));
  }
  assert.deepEqual(paid.paidHeaderLines, ['Paid on: December 15, 2026', 'Paid by: Cash']);
  assert.ok(paid.notes.some(n => /paid in full/i.test(n)));
  // Unpaid: the old lines, no stamp.
  assert.equal(unpaid.paid, null);
  assert.deepEqual(unpaid.paidHeaderLines, []);
  assert.deepEqual(unpaid.notes, []);
  assert.equal(value(unpaid, 'Remaining Balance'), money(unpaid.grandTotal - s.advance));
});

test('advance equal to the Grand Total: one Amount Paid line, never a $0 final payment', () => {
  const q = fullQuote();
  const grand = buildInvoiceModel(q, { columns: ALL_COLS }).grandTotal;
  const paid = buildInvoiceModel(q, { columns: ALL_COLS, advanceAmount: grand, paid: { date: '2026-12-15' } });
  assert.equal(value(paid, 'Amount Paid'), money(grand));
  assert.ok(!labels(paid).includes('Final Payment (received)'));
  assert.equal(value(paid, 'Balance Due'), '$0');
});

test('no method picked: only the date line', () => {
  const paid = buildInvoiceModel(fullQuote(), { columns: ALL_COLS, paid: { date: '2026-12-01', method: '' } });
  assert.deepEqual(paid.paidHeaderLines, ['Paid on: December 1, 2026']);
});

test('the quote document ignores paid (a quote is not a bill)', () => {
  const m = buildInvoiceModel(fullQuote(), { docType: 'quote', columns: ALL_COLS, paid: { date: '2026-12-15' } });
  assert.ok(!m.paid);
  assert.ok(!labels(m).includes('Balance Due'));
});

test('payment lines helper: unpaid is the exact old pair', () => {
  assert.deepEqual(paymentSummaryLines(1000, 400, null), [
    { label: 'Advance Payment', value: '$400', bold: true, color: '0e7490' },
    { label: 'Remaining Balance', value: '$600', bold: true, color: '0e7490' }
  ]);
});

test('file name says paid-invoice', () => {
  assert.equal(invoiceFileName({ clientName: 'Ann Lee' }, 'pdf', 'paid'), 'Ann Lee-paid-invoice-zebrascreensllc.pdf');
  assert.equal(invoiceFileName({ clientName: 'Ann Lee' }, 'pdf'), 'Ann Lee-invoice-zebrascreensllc.pdf');
});

test('PDF and Word: stamp + payment lines in the paid file, not in the normal one', async () => {
  const opts = { columns: ALL_COLS, advanceAmount: 300 };
  const pdfText = (o) => buildInvoicePdf(fullQuote(), o, logo).internal.pages.flat().filter(Boolean).join(' ');
  const paidPdf = pdfText({ ...opts, paid: { date: '2026-12-15', method: 'Check' } });
  const plainPdf = pdfText(opts);
  ['PAID IN FULL', 'Balance Due', 'Paid on: December 15, 2026', 'Paid by: Check', 'Final Payment'].forEach(t => assert.ok(new RegExp(t).test(paidPdf), t));
  assert.ok(!/PAID IN FULL/.test(plainPdf));
  assert.ok(/Remaining Balance/.test(plainPdf));

  const JSZip = require('jszip');
  const docXml = async (o) => (await JSZip.loadAsync(await Packer.toBuffer(buildInvoiceDocument(fullQuote(), o, logo)))).file('word/document.xml').async('string');
  const paidDoc = await docXml({ ...opts, paid: { date: '2026-12-15', method: 'Check' } });
  const plainDoc = await docXml(opts);
  ['PAID IN FULL', 'Balance Due', 'Paid on: December 15, 2026', 'Paid by: Check', 'Total Paid'].forEach(t => assert.ok(paidDoc.includes(t), t));
  assert.ok(!plainDoc.includes('PAID IN FULL'));
  assert.ok(plainDoc.includes('Remaining Balance'));
});
