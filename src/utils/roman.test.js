/** @jest-environment node */
// Roman blinds from roller fabrics (2026-12-29): price, cassettes, and every
// path a window takes (quote, edit, duplicate, sheet, invoice, export).
import ExcelJS from 'exceljs';
import { PRICING_DATA } from '../data/pricingData';
import { ROMAN, ROMAN_SERIES, canBeRoman, fabricRoomPatch, isRomanFabricRoom, isRomanRoom } from './roman';
import { CASSETTE_OPTIONS, CASSETTE_S1, CASSETTE_S3, ROMAN_CASSETTE_OPTIONS, cassetteForBlind, rowCassetteForBlind, quoteCassetteLabel, cassetteUpgradePerSqm } from './cassette';
import { autoDetectBlindTypes, calculateGroupQuote, estimateBlindTypes, estimateOptionTotals, getQuoteNamePrefix, computeQuoteFinancials } from './pricing';
import { getPricingSnapshot } from './constants';
import { parseUnits } from './formatters';
import { buildInvoiceLineItems, computeInvoiceTotals } from './invoiceExport';
import { expandQuoteIntoRows, createBlankMeasurementRow, buildRowExportFields, getIncompleteFields, sheetToCSV } from './measurementUtils';
import { sheetToExcelBuffer } from './xlsxExport';
import { buildRoomsFromSheet } from './sheetToQuote';
import { planSheetInvoice } from './sheetInvoice';
import { sheetCompareRows } from './sheetCompare';
import { prepareQuoteSave, buildQuoteData } from './quoteSave';
import { buildEffectiveRooms, pruneRooms, stepMotor } from './quoteGroups';
import { duplicateFormData, sanitizeQuoteRooms } from './duplicateQuote';
import { describeFabrics } from './fabricInfo';

const group = (over = {}) => ({ id: 1, quantity: '1', width: '40', height: '60', controlType: 'Manual', solar: false, mount: 'Inside', surchargeOverride: null, cassette: '', cassetteCustomText: '', ...over });
const roller = (over = {}) => ({ id: 1, name: 'Bedroom', fabricInput: '82072C', blindTypes: ['Roller'], windowGroups: [group()], ...over });
const roman = (over = {}) => roller({ blindTypes: [ROMAN], romanFabric: true, ...over });
const quote = (rooms, over = {}) => ({ id: 'q1', lineageId: 'q1', clientName: 'Anita', clientPhone: '1', location: 'Frisco', version: 'v1', quoteName: 'Anita-Frisco-Roman-quote-v1', rooms, hub: { included: false, quantity: 1, price: 65 }, motorOnlyItems: [], editedPrices: { perWindowPrices: {} }, pricing: getPricingSnapshot(), ...over });
const detect = f => autoDetectBlindTypes(f, PRICING_DATA);
const deps = { detect, parse: parseUnits };
const area = g => Math.max(1.5, (parseUnits(g.width) * parseUnits(g.height)) / 1550);
const priceOf = (room, pricing = getPricingSnapshot()) => {
  const f = room.fabricInput.split(',').map(x => x.trim()).filter(Boolean);
  const type = f.length ? (detect(f[0])[0]) : room.blindTypes[0];
  return calculateGroupQuote(room.windowGroups[0], f, estimateBlindTypes(room, f, type), 1, pricing);
};
const { ROMAN_EXTRA_PER_SQM, ROMAN_ESTIMATE_FROM_ROLLER, ...OLD_PRICING } = getPricingSnapshot();
const sheetOf = (q, edit = r => r) => ({ id: 's', clientNames: [q.clientName], address: q.location, rows: expandQuoteIntoRows(q, { prefillMeasurements: true }).map(edit) });

describe('which fabrics', () => {
  test('all eight series are in the roller list and can be Roman; others cannot', () => {
    ROMAN_SERIES.forEach(s => expect(PRICING_DATA.Roller.filter(f => f.number.startsWith(s)).length).toBeGreaterThan(0));
    expect(ROMAN_SERIES).toEqual(['82072', '82161', '82182', '82146', '82144', '82136', '82179', '82180']);
    expect([canBeRoman('82072c'), canBeRoman(' 82180A, 82179B ')]).toEqual([true, true]);
    ['', '82086K', '82072C, 82086K', '93020A', '83003L', '820720', '82005L'].forEach(f => expect(canBeRoman(f)).toBe(false));
    expect(describeFabrics('82161A')[0].text).toBe('Roller or Roman');
    expect(describeFabrics('82086K')[0].text).toBe('Roller');
  });
  test('Roman is never set on a fabric that does not come in it', () => {
    expect(fabricRoomPatch('82086K', ['Roller'], ROMAN)).toEqual({ fabricInput: '82086K', blindTypes: ['Roller'], romanFabric: false });
    expect(isRomanFabricRoom(roman({ fabricInput: '82086K' }))).toBe(false);
  });
});

describe('price', () => {
  const numbers = PRICING_DATA.Roller.filter(f => canBeRoman(f.number)).map(f => f.number);
  test('every number, every control type and size: roller + $4 per sq m', () => {
    expect(numbers.length).toBeGreaterThanOrEqual(35);
    numbers.forEach(n => ['Manual', 'Cordless', 'Motor'].forEach(controlType => [['20', '30'], ['40', '60'], ['72', '88']].forEach(([width, height]) => {
      const g = group({ width, height, controlType });
      const a = priceOf(roller({ fabricInput: n, windowGroups: [g] })), b = priceOf(roman({ fabricInput: n, windowGroups: [g] }));
      expect(b.baseMinQuote - a.baseMinQuote).toBeCloseTo(4 * area(g), 6);
      expect(b.isRange).toBe(false);
      expect(b.profit).toBeCloseTo(a.profit, 6); // passed on at cost, like the cassette
    })));
  });
  test('Standard costs nothing extra at any height; the other four add $6 per sq m', () => {
    const tall = c => group({ height: '96', cassette: c });
    const p = c => priceOf(roman({ windowGroups: [tall(c)] })).baseMinQuote;
    const plain = priceOf(roller({ windowGroups: [tall(CASSETTE_S1)] })).baseMinQuote;
    expect(p('') - plain).toBeCloseTo(4 * area(tall('')), 6);
    ROMAN_CASSETTE_OPTIONS.forEach(c => expect(p(c) - p('')).toBeCloseTo(6 * area(tall('')), 6));
  });
  test('no-fabric Roman estimate matches the real Roman prices on new quotes, unchanged on old ones', () => {
    const est = roller({ fabricInput: '', blindTypes: [ROMAN] });
    const all = numbers.map(n => priceOf(roman({ fabricInput: n })).baseMinQuote);
    const q = priceOf(est);
    expect(q.baseMinQuote).toBeCloseTo(Math.min(...all), 6);
    expect(q.baseMaxQuote).toBeCloseTo(Math.max(...all), 6);
    const old = priceOf(est, OLD_PRICING);
    const base = 40 * 60 / 1550;
    expect(old.baseMinQuote).toBeCloseTo(base * (Math.min(...PRICING_DATA.Roman.map(f => f.manual)) + 2) + 46.5 + 60 + 10, 6);
  });
  test('an old quote with "Roman" ticked next to the fabric keeps its Roller price, also after Edit', () => {
    const old = roller({ blindTypes: [ROMAN] });
    expect(priceOf(old).baseMinQuote).toBe(priceOf(roller()).baseMinQuote);
    const q = quote([old], { pricing: OLD_PRICING });
    expect(buildInvoiceLineItems(q).items[0].blindType).toBe('Roller');
    const v2 = buildQuoteData({ ...q, rooms: sanitizeQuoteRooms(q.rooms) }, q, [q], prepareQuoteSave({ ...q, rooms: sanitizeQuoteRooms(q.rooms) }, q)).quoteData;
    expect(computeQuoteFinancials(v2).revenueSubtotal).toBeCloseTo(computeQuoteFinancials(q).revenueSubtotal, 6);
    expect(planSheetInvoice(sheetOf(q), [q], deps).status).toBe('unchanged');
  });
  test('Edit of an old no-fabric Roman quote keeps its estimate', () => {
    const q = quote([roller({ fabricInput: '', blindTypes: [ROMAN] })], { pricing: OLD_PRICING });
    const v2 = buildQuoteData(q, q, [q], prepareQuoteSave(q, q)).quoteData;
    expect(v2.pricing.ROMAN_ESTIMATE_FROM_ROLLER).toBe(false);
    expect(computeQuoteFinancials(v2).revenueSubtotal).toBeCloseTo(computeQuoteFinancials(q).revenueSubtotal, 6);
  });
  test('Roller vs Roman options: the option total equals the total after choosing, tall and with a cassette', () => {
    [group(), group({ height: '96' }), group({ height: '96', cassette: CASSETTE_S3 }), group({ cassette: CASSETTE_OPTIONS[1] })].forEach(g => ['Roller', ROMAN].forEach(type => {
      const r = roller({ fabricInput: '', blindTypes: ['Roller', ROMAN], windowGroups: [g] });
      const o = estimateOptionTotals([r], null, getPricingSnapshot());
      const chosen = buildEffectiveRooms([r], { fabricEdits: { 1: { fabricInput: '', blindTypes: [type] } } });
      const q = priceOf(chosen[0]);
      expect(o.byType[type].windowMin).toBeCloseTo(q.baseMinQuote, 6);
      expect(o.byType[type].windowMax).toBeCloseTo(q.baseMaxQuote, 6);
    }));
  });
});

describe('cassettes', () => {
  test('switching to Roman and back', () => {
    const to = (c, r) => cassetteForBlind({ cassette: c, cassetteCustomText: c === 'Custom' ? 'x' : '' }, r).cassette;
    expect(CASSETTE_OPTIONS.map(c => to(c, true))).toEqual([
      'V3 with fabric wrap', 'V3 with fabric wrap', 'V3 with fabric wrap', 'V3 with fabric wrap',
      'V3 without fabric wrap', 'V3 without fabric wrap', 'V3 without fabric wrap', '', 'S3 with fabric wrap', '']);
    expect(ROMAN_CASSETTE_OPTIONS.map(c => to(c, false))).toEqual([CASSETTE_OPTIONS[0], '', CASSETTE_S3, '']);
    ROMAN_CASSETTE_OPTIONS.forEach(c => { expect(to(c, true)).toBe(c); expect(cassetteUpgradePerSqm({ cassette: c }, {})).toBe(6); });
    expect(rowCassetteForBlind({ cassette: CASSETTE_S3, height: '', quotedHeight: '96' }, true).cassette).toBe('Standard');
    expect(rowCassetteForBlind({ cassette: CASSETTE_S3, height: '60', quotedHeight: '60' }, true).cassette).toBe('S3 with fabric wrap');
    expect(rowCassetteForBlind({ cassette: 'Standard', height: '', quotedHeight: '96' }, false).cassette).toBe(CASSETTE_S3);
  });
  test('labels: Roman Standard is just "Standard"', () => {
    expect(quoteCassetteLabel(group({ height: '96' }), true)).toBe('Standard');
    expect(quoteCassetteLabel(group({ height: '96' }))).toBe('Standard (S3 PLUS)');
    expect(isRomanRoom(roller({ fabricInput: '', blindTypes: ['Roller', ROMAN] }))).toBe(false);
  });
});

describe('every path keeps Roman', () => {
  test('invoice, name and totals', () => {
    const q = quote([roman(), roller({ id: 2, name: 'Office' })]);
    const { items } = buildInvoiceLineItems(q);
    expect(items.map(i => [i.blindType, i.fabric, i.cassette])).toEqual([['Roman', '82072C', 'Standard'], ['Roller', '82072C', 'Standard (S1)']]);
    expect(computeInvoiceTotals(q, items).total).toBeCloseTo(computeQuoteFinancials(q).revenueSubtotal, 6);
    expect(getQuoteNamePrefix([roman()])).toBe('Roman');
    expect(getQuoteNamePrefix(q.rooms)).toBe('multiple-fabric');
  });
  test('Edit and Duplicate', () => {
    const q = quote([roman({ windowGroups: [group({ cassette: 'S3 without fabric wrap' })] })]);
    [sanitizeQuoteRooms(q.rooms), duplicateFormData(q, { clientName: 'Meena' }).rooms].forEach(rooms => {
      expect(isRomanFabricRoom(rooms[0])).toBe(true);
      expect(rooms[0].windowGroups[0].cassette).toBe('S3 without fabric wrap');
    });
  });
  test('quote screen: Roller -> Roman -> Roller, and the motor stepper', () => {
    const r = roller({ windowGroups: [group({ quantity: '3', cassette: CASSETTE_OPTIONS[1] })] });
    const go = (room, make) => pruneRooms(buildEffectiveRooms([room], { fabricEdits: { 1: fabricRoomPatch('82072C', ['Roller'], make) } }), () => false).rooms[0];
    const asRoman = go(r, ROMAN);
    expect([isRomanFabricRoom(asRoman), asRoman.windowGroups[0].cassette]).toEqual([true, 'V3 with fabric wrap']);
    expect(isRomanFabricRoom(go(asRoman, 'Roller'))).toBe(false);
    const pending = { fabricEdits: { 1: fabricRoomPatch('82072C', ['Roller'], ROMAN) } };
    const eff = buildEffectiveRooms([r], pending);
    const stepped = buildEffectiveRooms([r], { ...pending, ...stepMotor(eff[0], eff[0].windowGroups[0], 'add', pending, () => null, 'k') });
    expect(stepped[0].windowGroups.map(g => [g.controlType, g.cassette]).sort()).toEqual([['Manual', 'V3 with fabric wrap'], ['Motor', 'V3 with fabric wrap']]);
  });
  test('quote -> sheet -> supplier file', async () => {
    const q = quote([roman({ windowGroups: [group({ quantity: '2', height: '96' }), group({ cassette: 'V3 without fabric wrap' })] })]);
    const sheet = sheetOf(q);
    expect(sheet.rows.map(r => [r.blindType, r.cassette])).toEqual([['Roman', 'Standard'], ['Roman', 'Standard'], ['Roman', 'V3 without fabric wrap']]);
    sheet.rows.forEach(r => expect(getIncompleteFields(r)).toEqual([]));
    expect(buildRowExportFields(sheet.rows[2], 0, {})).toMatchObject({ blindType: 'Roman', cassette: 'V3 without fabric wrap', fabricNumber: '82072C' });
    expect(sheetToCSV(sheet, sheet.rows).split('\n')[3]).toContain('V3 without fabric wrap,Inside,82072C,40,60,Roman');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await sheetToExcelBuffer(sheet, sheet.rows, 'x'));
    expect(wb.worksheets[0].getRow(2).values.slice(-1)).toEqual(['Roman']);
  });
  test('sheet -> quote: unchanged sheet changes nothing; switching on the sheet re-prices', () => {
    const q = quote([roman({ windowGroups: [group({ height: '96' })] })]);
    expect(planSheetInvoice(sheetOf(q), [q], deps).status).toBe('unchanged');
    [[q, 'Roller', false], [quote([roller({ windowGroups: [group({ height: '96' })] })]), ROMAN, true]].forEach(([src, type, isRoman]) => {
      const plan = planSheetInvoice(sheetOf(src, r => ({ ...r, blindType: type, ...rowCassetteForBlind(r, isRoman) })), [src], deps);
      expect(plan.status).toBe('newVersion');
      expect(plan.repriced.length).toBe(1);
      expect(sheetCompareRows(plan.quoteData.fromSheet, plan.quoteData.rooms)[0].fabricChanged).toBe(true);
      expect(isRomanFabricRoom(plan.quoteData.rooms[0])).toBe(isRoman);
      expect(computeQuoteFinancials(plan.quoteData).revenueSubtotal).toBeCloseTo(priceOf(plan.quoteData.rooms[0]).baseMinQuote, 6);
    });
  });
  test('sheet: Roman fabric picked for a window quoted without a fabric, and one room split into both', () => {
    const est = quote([roller({ fabricInput: '', blindTypes: ['Roller', ROMAN], windowGroups: [group({ quantity: '2' })] })]);
    const { rooms } = buildRoomsFromSheet(sheetOf(est, (r, i) => ({ ...r, fabricNumber: '82180A', blindType: i === 0 ? ROMAN : 'Roller', ...rowCassetteForBlind(r, i === 0) })), est, detect);
    expect(rooms.map(isRomanFabricRoom)).toEqual([true, false]);
    expect(rooms.map(r => r.blindTypes)).toEqual([[ROMAN], ['Roller']]);
  });
  test('Start blank sheet: new quote, and matched to the Roman window of the same name', () => {
    const row = { ...createBlankMeasurementRow({ clientName: 'Anita', locationBase: 'Bedroom' }), width: '40', height: '60', fabricNumber: '82136A', blindType: ROMAN, cassette: 'S3 with fabric wrap' };
    const { rooms } = buildRoomsFromSheet({ rows: [row] }, null, detect);
    expect(isRomanFabricRoom(rooms[0])).toBe(true);
    expect(rooms[0].windowGroups[0].cassette).toBe('S3 with fabric wrap');
    const q = quote([roller({ fabricInput: '82136A' }), roman({ id: 2, fabricInput: '82136A' })]);
    const plan = planSheetInvoice({ id: 's', clientNames: ['Anita'], address: 'Frisco', rows: [{ ...row, cassette: 'Standard' }] }, [q], deps);
    expect(plan.quoteData.rooms.length).toBe(1);
    expect([plan.quoteData.rooms[0].id, plan.kept]).toEqual([2, 1]);
  });
  test('a window added on the sheet never joins a room of the other make', () => {
    const q = quote([roller()]);
    const sheet = sheetOf(q);
    sheet.rows.push({ ...createBlankMeasurementRow({ clientName: 'Anita', locationBase: 'Bedroom' }), width: '40', height: '60', fabricNumber: '82072C', blindType: ROMAN, cassette: 'Standard' });
    const { rooms } = buildRoomsFromSheet(sheet, q, detect);
    expect(rooms.map(isRomanFabricRoom)).toEqual([false, true]);
  });
});
