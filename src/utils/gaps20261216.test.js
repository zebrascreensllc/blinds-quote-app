/** @jest-environment node */
// Gaps from the 2026-12-16 test pass (owner: "go ahead and fix those gaps").
// See CLAUDE.md case study #39. Several of these fail on the code before it.
import assert from 'assert';
import { PRICING_DATA } from '../data/pricingData';
import { getPricingSnapshot } from './constants';
import { calculateGroupQuote, computeQuoteFinancials } from './pricing';
import { buildInvoiceModel, buildInvoiceLineItems, computeInvoiceTotals, perWindowExtraLine } from './invoiceExport';
import { formatMoneyText, formatPriceText, formatMoney } from './formatters';
import { clientControlLabel } from './smallMotor';
import { buildQuoteData } from './quoteSave';

const NEW = getPricingSnapshot();
const { ROUND_WINDOW_PRICE_CENTS, ...BEFORE } = NEW; // a quote saved before today
const zebra = PRICING_DATA.Zebra.map(f => f.fabric || f.number || f.id).filter(Boolean);
const roller = PRICING_DATA.Roller.map(f => f.fabric || f.number || f.id).filter(Boolean);
let seed = 99;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const pick = a => a[Math.floor(rnd() * a.length)];
const sizes = ['35', '35 1/2', '72', '48 3/8', '36', '41', '56', '71', '89', '95', '24', '60 1/4', '100'];

const randomQuote = (pricing) => {
  const rooms = [];
  for (let r = 1; r <= 1 + Math.floor(rnd() * 3); r++) {
    const groups = [];
    for (let g = 0; g < 1 + Math.floor(rnd() * 3); g++) {
      const ctl = pick(['Manual', 'Cordless', 'Motor']);
      groups.push({ id: g + 1, quantity: String(1 + Math.floor(rnd() * 4)), width: pick(sizes), height: pick(sizes), controlType: ctl, motorSize: ctl === 'Motor' && rnd() < 0.3 ? 'Small' : '', solar: ctl === 'Motor' && rnd() < 0.4 ? 'AOK' : false, mount: 'Inside', surchargeOverride: null, cassette: '' });
    }
    rooms.push({ id: r, name: pick(['Living Room', 'Bedroom']), blindTypes: pick([['Roller'], ['Zebra']]), fabricInput: rnd() < 0.7 ? pick([pick(zebra), pick(roller)]) : '', windowGroups: groups });
  }
  return { id: 'q', clientName: 'C', clientPhone: '1', location: 'A', rooms, pricing, editedPrices: {}, hub: rnd() < 0.3 ? { included: true, quantity: 1, price: 65 } : undefined };
};

// The invoice prints each row to the cent; the Total line is what the client checks them against.
const rowsVsTotal = (q) => {
  const { items } = buildInvoiceLineItems(q);
  const t = computeInvoiceTotals(q, items);
  const rowsCents = items.reduce((s, it) => s + Math.round(it.unitPrice * 100), 0);
  const extrasCents = Math.round((t.motorGrandTotal + t.smallMotorGrandTotal + t.solarGrandTotal + t.hubTotal) * 100);
  return { rows: rowsCents + extrasCents, total: Math.round(t.total * 100) };
};

test('new quotes: invoice rows always add up to the Total (1,000 random quotes)', () => {
  for (let i = 0; i < 1000; i++) {
    const { rows, total } = rowsVsTotal(randomQuote(NEW));
    assert.equal(rows, total, `quote ${i}`);
  }
});

test('quotes saved before today keep their exact old prices (the 1-2 cent gap can still show there)', () => {
  let mismatched = 0;
  for (let i = 0; i < 500; i++) {
    const q = randomQuote(BEFORE);
    const { rows, total } = rowsVsTotal(q);
    if (rows !== total) mismatched++;
    // Unchanged numbers: the same quote priced with the flag explicitly off.
    const off = computeQuoteFinancials({ ...q, pricing: { ...BEFORE, ROUND_WINDOW_PRICE_CENTS: false } });
    assert.deepEqual(computeQuoteFinancials(q), off);
  }
  assert.ok(mismatched > 0, 'the old behaviour is still there for old quotes');
});

test('cent rounding moves a window by less than half a cent, both ends of a range', () => {
  const g = { quantity: '3', width: '35', height: '70', controlType: 'Motor', solar: 'AOK', surchargeOverride: null };
  for (const fab of [[pick(zebra)], []]) {
    const a = calculateGroupQuote(g, fab, 'Zebra', 3, BEFORE);
    const b = calculateGroupQuote(g, fab, 'Zebra', 3, NEW);
    for (const k of ['baseMinQuote', 'baseMaxQuote', 'minQuote', 'maxQuote']) {
      assert.ok(Math.abs(a[k] - b[k]) <= 0.005 * 3 + 1e-9, k);
    }
    assert.ok(Math.abs(b.baseMinQuote / 3 * 100 - Math.round(b.baseMinQuote / 3 * 100)) < 1e-6);
    assert.ok(Math.abs(b.baseMaxQuote / 3 * 100 - Math.round(b.baseMaxQuote / 3 * 100)) < 1e-6);
    // The motor/solar part of the price is untouched by rounding.
    assert.ok(Math.abs((b.minQuote - b.baseMinQuote) - (a.minQuote - a.baseMinQuote)) < 1e-9);
  }
});

test('editing an older quote keeps it without cent rounding; a brand-new quote gets it', () => {
  const prepared = { rooms: [{ id: 1, name: 'R', blindTypes: ['Zebra'], fabricInput: '', windowGroups: [{ id: 1, quantity: '1', width: '35', height: '35', controlType: 'Manual' }] }], motorOnlyItems: [], savedPricesRemapped: {} };
  const form = { clientName: 'A', clientPhone: '1', location: 'X', rooms: prepared.rooms };
  const old = { id: 'o', lineageId: 'o', version: 'v1', clientName: 'A', location: 'X', pricing: BEFORE, editedPrices: {} };
  const edited = buildQuoteData(form, old, [old], prepared).quoteData;
  assert.equal(edited.pricing.ROUND_WINDOW_PRICE_CENTS, false);
  const fresh = buildQuoteData(form, null, [], prepared).quoteData;
  assert.equal(fresh.pricing.ROUND_WINDOW_PRICE_CENTS, true);
  const editedNew = buildQuoteData(form, { ...old, pricing: NEW }, [old], prepared).quoteData;
  assert.equal(editedNew.pricing.ROUND_WINDOW_PRICE_CENTS, true);
});

test('client amounts get thousands commas; the plain formatter (used in text boxes) does not', () => {
  assert.equal(formatMoneyText(1603.06), '1,603.06');
  assert.equal(formatMoneyText(1000), '1,000');
  assert.equal(formatMoneyText(999.5), '999.50');
  assert.equal(formatMoneyText(-1250.5), '-1,250.50');
  assert.equal(formatMoneyText(1234567.891), '1,234,567.89');
  assert.equal(formatMoneyText('abc'), '0');
  assert.equal(formatPriceText(1500, 1650.4), '$1,500-$1,650');
  assert.equal(formatPriceText(999.6, 999.6), '$1,000');
  assert.equal(formatPriceText(NaN, 1), '$0');
  assert.equal(formatMoney(1603.06), '1603.06');
});

test('a motor/solar given free reads "Included", not "3*$0 = $0"', () => {
  assert.deepEqual(perWindowExtraLine('Motor windows', 3, 0, 0), { label: 'Motor windows 3', value: 'Included' });
  assert.deepEqual(perWindowExtraLine('Motor windows', 3, 80, 240), { label: 'Motor windows 3*$80', value: '$240' });
  assert.deepEqual(perWindowExtraLine('Motor windows', 20, 80, 1600), { label: 'Motor windows 20*$80', value: '$1,600' });
  const q = { ...randomQuote(NEW), rooms: [{ id: 1, name: 'R', blindTypes: ['Zebra'], fabricInput: zebra[0], windowGroups: [{ id: 1, quantity: '2', width: '35', height: '35', controlType: 'Motor', solar: 'AOK' }] }], editedPrices: { motorCost: 0, solarCost: 0 } };
  for (const docType of ['invoice', 'quote']) {
    const m = buildInvoiceModel(q, { docType });
    const line = (l) => m.summary.find(s => s.label === l);
    assert.equal(line('Motor windows 2').value, 'Included', docType);
    assert.equal(line('Solar windows 2').value, 'Included', docType);
    assert.ok(Math.abs(m.grandTotal - (buildInvoiceModel({ ...q, editedPrices: {} }, { docType }).grandTotal - 2 * 120 * (1 + NEW.SALES_TAX_RATE))) < 1e-6, docType);
  }
});

test('Copy text uses the invoice words for each window type', () => {
  assert.equal(clientControlLabel({ controlType: 'Motor', motorSize: 'Small' }), 'Motor with remote');
  assert.equal(clientControlLabel({ controlType: 'Motor' }), 'Smart motor');
  assert.equal(clientControlLabel({ controlType: 'Cordless' }), 'Cordless');
  assert.equal(clientControlLabel({ controlType: 'Manual', motorSize: 'Small' }), 'Manual');
  assert.equal(clientControlLabel({}), 'Manual');
});
