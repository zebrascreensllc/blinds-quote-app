/**
 * @jest-environment node
 */
// Run with: CI=true npx react-scripts test --watchAll=false src/utils/invoiceNumber.test.js
// One fixed invoice number per job (owner's request, 2026-12-16):
// DATE-CLIENT-JOB from 1 Jan 2027, e.g. 20270110-1001-1. Checks every way an
// invoice is made for a job (advance, Paid in full, after Save Sheet to
// Quote / Edit / Save All Changes = a new version, a renamed client, trashed
// or archived versions, PDF and Word, made again), new vs same client (name,
// phone, case/spaces), typed earlier numbers, pre-2027 jobs, two phones
// disagreeing, and that prices and the quote document never change.
import assert from 'assert';
import JSZip from 'jszip';
import { Packer } from 'docx';
import {
  planInvoiceNumber, savedJobInvoiceNumber, sameClientCandidates, nextClientNumber, nextJobNumber,
  quotesWithInvoiceNumber, localIsoDate, usesNewFormat, typedNumberProblem, legacyNumber, cleanRecord
} from './invoiceNumber';
import { buildInvoiceModel, buildInvoiceDocument } from './invoiceExport';
import { buildInvoicePdf } from './invoicePdf';
import { getPricingSnapshot } from './constants';

const snap = getPricingSnapshot();
const logo = require('fs').readFileSync(require('path').join(__dirname, '../assets/zebra-logo.png'));
const JAN10 = new Date(2027, 0, 10, 9, 0);
const JAN10_LATE = new Date(2027, 0, 10, 23, 45); // after 6 PM in Texas = next day in UTC
const AUG15 = new Date(2027, 7, 15, 12, 0);
const DEC20 = new Date(2026, 11, 20, 12, 0);

const quote = (id, extra = {}) => ({
  id, clientName: 'Venkat', clientPhone: '214-555-0101', location: 'Flower Mound', pricing: snap, version: 'v1',
  rooms: [{ id: 1, name: 'Living', fabricInput: '83003L', blindTypes: ['Zebra'], windowGroups: [{ quantity: '2', width: '35', height: '70', controlType: 'Motor' }] }],
  ...extra
});
// Save the plan's record the way the invoice sheet does (every version of the job).
const save = (q, quotes, plan) => quotesWithInvoiceNumber(q, quotes, plan.record);

test('dates: phone-local day, new format from 1 Jan 2027', () => {
  assert.equal(localIsoDate(JAN10_LATE), '2027-01-10');
  assert.equal(usesNewFormat(new Date(2026, 11, 31, 23, 59)), false);
  assert.equal(usesNewFormat(new Date(2027, 0, 1, 0, 0)), true);
});

test('first job for a new client: DATE-1001-1, then the next new client is 1002', () => {
  const a = quote('a1');
  let quotes = [a];
  const p = planInvoiceNumber(a, quotes, {}, JAN10_LATE);
  assert.equal(p.number, '20270110-1001-1');
  assert.equal(p.saved, false);
  assert.deepEqual(p.record, { number: '20270110-1001-1', date: '2027-01-10', client: 1001, job: 1 });
  quotes = save(a, quotes, p);
  const b = quote('b1', { clientName: 'Ric', clientPhone: '469-555-0000', location: 'Plano' });
  quotes = [...quotes, b];
  const pb = planInvoiceNumber(b, quotes, {}, new Date(2027, 0, 12));
  assert.equal(pb.number, '20270112-1002-1');
  assert.equal(nextClientNumber(save(b, quotes, pb)), 1003);
});

test('the same job keeps its number: advance, Paid in full, new versions, renamed, trashed, made again', () => {
  const v1 = quote('v1id');
  let quotes = [v1];
  const first = planInvoiceNumber(v1, quotes, {}, JAN10);
  quotes = save(v1, quotes, first);
  // Made again later the same job (Word after PDF, a week later)
  assert.equal(planInvoiceNumber(v1, quotes, {}, AUG15).number, '20270110-1001-1');
  // New version after Save Sheet to Quote / Edit (built fresh, no invoiceNo, same lineage)
  const v2 = quote('v2id', { lineageId: 'v1id', version: 'v2', location: '12 Oak, Flower Mound' });
  quotes = [...quotes, v2];
  const p2 = planInvoiceNumber(v2, quotes, {}, AUG15);
  assert.equal(p2.number, '20270110-1001-1');
  assert.equal(p2.saved, true);
  // Save All Changes copies the open quote (with invoiceNo) - still the same
  const v3 = { ...quotes.find(q => q.id === 'v1id'), id: 'v3id', lineageId: 'v1id', version: 'v3' };
  assert.equal(planInvoiceNumber(v3, [...quotes, v3], {}, AUG15).number, '20270110-1001-1');
  // Client name corrected on a later version
  const v4 = quote('v4id', { lineageId: 'v1id', clientName: 'Venkatesh', version: 'v4' });
  assert.equal(planInvoiceNumber(v4, [...quotes, v4], {}, AUG15).number, '20270110-1001-1');
  // The version that holds it is trashed / archived: still found
  const trashed = quotes.map(q => ({ ...q, trashedAt: '2027-02-01', archived: true }));
  assert.equal(planInvoiceNumber(v4, [...trashed, v4], {}, AUG15).number, '20270110-1001-1');
  // Only the one version that has it was deleted forever - saving on ALL versions protects this
  const saved = save(v1, [v1, v2], first);
  assert.ok(saved.every(q => cleanRecord(q.invoiceNo)));
  const afterDelete = saved.filter(q => q.id !== 'v1id');
  assert.equal(planInvoiceNumber(afterDelete[0], afterDelete, {}, AUG15).number, '20270110-1001-1');
});

test('old quotes with no lineageId (v1 is the lineage) still link', () => {
  const v1 = quote('old1');
  delete v1.lineageId;
  let quotes = [v1, quote('old2', { lineageId: 'old1', version: 'v2' })];
  const p = planInvoiceNumber(quotes[1], quotes, {}, JAN10);
  quotes = save(quotes[1], quotes, p);
  assert.equal(quotes[0].invoiceNo.number, p.number);
  assert.equal(planInvoiceNumber(quotes[0], quotes, {}, AUG15).number, p.number);
});

test('same client, second job: asks first, then DATE-1001-2; "new client" gives 1002-1', () => {
  const job1 = quote('j1');
  let quotes = save(job1, [job1], planInvoiceNumber(job1, [job1], {}, JAN10));
  // Second order: different job (own lineage), name typed differently
  const job2 = quote('j2', { clientName: '  venkat ', location: 'Flower mound TX' });
  quotes = [...quotes, job2];
  const ask = planInvoiceNumber(job2, quotes, {}, AUG15);
  assert.equal(ask.needsClientChoice, true);
  assert.equal(ask.number, '');
  assert.ok(ask.problem);
  assert.equal(ask.candidates.length, 1);
  assert.equal(ask.candidates[0].client, 1001);
  assert.equal(ask.candidates[0].name, 'Venkat');
  assert.equal(planInvoiceNumber(job2, quotes, { sameClient: 1001 }, AUG15).number, '20270815-1001-2');
  assert.equal(planInvoiceNumber(job2, quotes, { sameClient: 'new' }, AUG15).number, '20270815-1002-1');
  // A stale pick (a client number that isn't a candidate) still asks
  assert.equal(planInvoiceNumber(job2, quotes, { sameClient: 4242 }, AUG15).needsClientChoice, true);
  // Third job, same client: -3
  quotes = save(job2, quotes, planInvoiceNumber(job2, quotes, { sameClient: 1001 }, AUG15));
  const job3 = quote('j3');
  quotes = [...quotes, job3];
  assert.equal(planInvoiceNumber(job3, quotes, { sameClient: 1001 }, new Date(2027, 9, 1)).number, '20271001-1001-3');
  assert.equal(nextJobNumber(1001, quotes), 3);
});

test('same-client check: phone match, unrelated names, own job, legacy/typed records ignored', () => {
  const job1 = quote('p1');
  let quotes = save(job1, [job1], planInvoiceNumber(job1, [job1], {}, JAN10));
  // Different name spelling but same phone (formatted differently) -> asked
  const byPhone = quote('p2', { clientName: 'V. Reddy', clientPhone: '(214) 555 0101' });
  assert.deepEqual(sameClientCandidates(byPhone, [...quotes, byPhone]).map(c => c.client), [1001]);
  // Nothing in common -> not asked, new client number
  const other = quote('p3', { clientName: 'Ann', clientPhone: '972-111-2222' });
  const po = planInvoiceNumber(other, [...quotes, other], {}, JAN10);
  assert.equal(po.needsClientChoice, false);
  assert.equal(po.number, '20270110-1002-1');
  // Blank name and phone never match anything
  assert.deepEqual(sameClientCandidates(quote('p4', { clientName: '', clientPhone: '' }), quotes), []);
  // Short phone fragments don't count as a match
  assert.deepEqual(sameClientCandidates(quote('p5', { clientName: 'Zed', clientPhone: '0101' }), quotes), []);
  // Own job never offered as "same client"
  assert.deepEqual(sameClientCandidates(job1, quotes), []);
  // Jobs with an old-style or typed number have no client number to offer
  const legacyJob = quote('L1', { invoiceNo: { number: 'INV-20261210-AB12C', date: '2026-12-10', legacy: true } });
  const typedJob = quote('T1', { invoiceNo: { number: 'ZS-17', date: '2027-01-02', typed: true } });
  const fresh = quote('F1');
  assert.deepEqual(sameClientCandidates(fresh, [legacyJob, typedJob, fresh]), []);
  assert.equal(planInvoiceNumber(fresh, [legacyJob, typedJob, fresh], {}, JAN10).number, '20270110-1001-1');
});

test('two candidate clients with the same name: both offered, newest first', () => {
  const a = quote('c1', { clientPhone: '' });
  let quotes = save(a, [a], planInvoiceNumber(a, [a], {}, JAN10));
  const b = quote('c2', { clientPhone: '', location: 'Dallas' });
  quotes = [...quotes, b];
  quotes = save(b, quotes, planInvoiceNumber(b, quotes, { sameClient: 'new' }, AUG15));
  const c = quote('c3', { clientPhone: '' });
  const cands = sameClientCandidates(c, [...quotes, c]);
  assert.deepEqual(cands.map(x => x.client), [1002, 1001]);
  assert.equal(cands[0].location, 'Dallas');
});

test('jobs invoiced before 2027 keep the old-style number, even after New Year', () => {
  const q = quote('ABCDE12345');
  const p = planInvoiceNumber(q, [q], {}, DEC20);
  assert.equal(p.number, 'INV-20261220-12345');
  assert.equal(p.record.legacy, true);
  const quotes = save(q, [q], p);
  // Paid in full in January, from a newer version
  const v2 = quote('NEWVER0001', { lineageId: 'ABCDE12345', version: 'v2' });
  assert.equal(planInvoiceNumber(v2, [...quotes, v2], {}, JAN10).number, 'INV-20261220-12345');
  // The new-format count isn't moved by old-style numbers
  assert.equal(nextClientNumber(quotes), 1001);
  // Old-style number is exactly the shape the app has always printed
  assert.equal(legacyNumber({ id: 'q-1700000000000-x9y8z' }, '2026-12-15'), 'INV-20261215-X9Y8Z');
  assert.equal(legacyNumber({}, '2026-12-15'), 'INV-20261215-00000');
});

test('typed earlier number: checked, trimmed, saved, then reused', () => {
  const q = quote('t1');
  assert.ok(planInvoiceNumber(q, [q], { typed: '' }, JAN10).problem);
  assert.ok(planInvoiceNumber(q, [q], { typed: '   ' }, JAN10).problem);
  assert.ok(planInvoiceNumber(q, [q], { typed: 'x'.repeat(41) }, JAN10).problem);
  assert.ok(typedNumberProblem('ab\u0007c'));
  const p = planInvoiceNumber(q, [q], { typed: '  INV-20261210-AB12C ' }, JAN10);
  assert.equal(p.problem, '');
  assert.equal(p.number, 'INV-20261210-AB12C');
  assert.deepEqual(p.record, { number: 'INV-20261210-AB12C', date: '2027-01-10', typed: true });
  const quotes = save(q, [q], p);
  assert.equal(planInvoiceNumber(q, quotes, {}, AUG15).number, 'INV-20261210-AB12C');
  // Typing is only offered before a number is saved; once saved the saved one wins
  assert.equal(planInvoiceNumber(q, quotes, { typed: 'OTHER-1' }, AUG15).number, 'INV-20261210-AB12C');
});

test('two phones saved different numbers for one job: the earliest always wins', () => {
  const v1 = quote('d1', { invoiceNo: { number: '20270112-1003-1', date: '2027-01-12', client: 1003, job: 1 } });
  const v2 = quote('d2', { lineageId: 'd1', invoiceNo: { number: '20270110-1001-1', date: '2027-01-10', client: 1001, job: 1 } });
  assert.equal(savedJobInvoiceNumber(v1, [v1, v2]).number, '20270110-1001-1');
  assert.equal(savedJobInvoiceNumber(v2, [v2, v1]).number, '20270110-1001-1');
  // Broken records are ignored, never printed
  assert.equal(cleanRecord({ number: '  ' }), null);
  assert.equal(cleanRecord('20270110-1001-1'), null);
  assert.equal(savedJobInvoiceNumber(quote('e1', { invoiceNo: { number: '' } }), []), null);
});

test('saving touches only this job, and never overwrites a saved number', () => {
  const mine = quote('m1');
  const mineV2 = quote('m2', { lineageId: 'm1', invoiceNo: { number: 'KEEP-1', date: '2027-01-01', typed: true } });
  const other = quote('o1', { clientName: 'Other' });
  const out = quotesWithInvoiceNumber(mine, [mine, mineV2, other], { number: '20270110-1001-1', date: '2027-01-10', client: 1001, job: 1 });
  assert.equal(out[0].invoiceNo.number, '20270110-1001-1');
  assert.equal(out[1].invoiceNo.number, 'KEEP-1');
  assert.equal(out[2], other);
  assert.equal(out[2].invoiceNo, undefined);
  // Nothing usable to save -> list unchanged
  const same = [mine, other];
  assert.equal(quotesWithInvoiceNumber(mine, same, null), same);
});

test('Duplicate = a new job (own lineage): gets its own number, not the original\'s', () => {
  const orig = quote('g1', { clientPhone: '' });
  let quotes = save(orig, [orig], planInvoiceNumber(orig, [orig], {}, JAN10));
  const dup = quote('g2', { clientName: 'Somebody Else', clientPhone: '' });
  assert.equal(planInvoiceNumber(dup, [...quotes, dup], {}, AUG15).number, '20270815-1002-1');
});

test('invoice file prints the job number (PDF and Word, paid or not, final price); prices unchanged', async () => {
  const q = quote('price1', { hub: { included: true, quantity: 1, price: 70 } });
  const opts = [
    { advanceAmount: 100 },
    { advanceAmount: 100, paid: { date: '2027-01-20' } },
    { advanceAmount: 0, finalPrice: 900 },
    { advanceAmount: 0, finalPrice: 900, paid: { date: '2027-01-20' }, columns: ['itemNo', 'location'] },
    { discountAmount: 50, advanceAmount: 10 }
  ];
  for (const o of opts) {
    const before = buildInvoiceModel(q, o);
    const after = buildInvoiceModel(q, { ...o, invoiceNumber: ' 20270110-1001-1 ' });
    assert.equal(after.invoiceNumber, '20270110-1001-1');
    assert.deepEqual({ ...after, invoiceNumber: 'x', dateText: 'x' }, { ...before, invoiceNumber: 'x', dateText: 'x' });
    // No number given (or blank): exactly the old made-today number
    assert.equal(buildInvoiceModel(q, { ...o, invoiceNumber: '' }).invoiceNumber, before.invoiceNumber);
    assert.match(before.invoiceNumber, /^INV-\d{8}-[A-Z0-9]{5}$/);
  }
  // The quote document is not an invoice: keeps its QT- number
  const qd = buildInvoiceModel(q, { docType: 'quote', invoiceNumber: '20270110-1001-1' });
  assert.match(qd.invoiceNumber, /^QT-\d{8}-/);
  // PDF and Word both print it
  const o = { advanceAmount: 100, paid: { date: '2027-01-20' }, invoiceNumber: '20270110-1001-1' };
  const pdfText = buildInvoicePdf(q, o, logo).internal.pages.flat().filter(Boolean).join(' ');
  assert.ok(pdfText.includes('Invoice #: 20270110-1001-1'));
  const xml = await (await JSZip.loadAsync(await Packer.toBuffer(buildInvoiceDocument(q, o, logo)))).file('word/document.xml').async('string');
  assert.ok(xml.includes('Invoice #: 20270110-1001-1'));
});
